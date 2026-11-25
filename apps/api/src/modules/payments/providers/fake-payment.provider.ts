import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '@marketplace/database';
import { AppError, notFound } from '../../../shared/http/app-error.js';
import { ErrorCode } from '@marketplace/contracts';
import { isUniqueViolation } from '../../../shared/prisma/errors.js';
import type {
  ChargeResult,
  ConnectionContext,
  CreateChargeInput,
  PaymentProvider,
  RefundResult,
  WebhookInput,
  WebhookValidation,
} from './payment-provider.js';

/** Secreto del webhook simulado, derivado de la clave de la aplicación (nunca fijo en el repositorio). */
export const fakeWebhookSecret = (tokenEncryptionKey: string): string =>
  createHash('sha256').update(`fake-webhook:${tokenEncryptionKey}`).digest('hex');

export const signFakeWebhook = (secret: string, rawBody: Buffer | string): string =>
  createHmac('sha256', secret).update(rawBody).digest('hex');

type FakeState = 'CREATED' | 'PENDING' | 'APPROVED' | 'REJECTED';

/**
 * Proveedor SIMULADO (solo DEV/TEST). No mueve dinero: su "estado en el proveedor" vive en `FakeProviderCharge`.
 * Se comporta como uno real a propósito: el cobro nace PENDING, el resultado llega por webhook FIRMADO y el
 * estado definitivo se CONSULTA de nuevo antes de aprobar (nunca se confía en el contenido del webhook).
 * El arranque rechaza este adaptador en producción (ver `packages/core/src/env.ts`).
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly name = 'fake' as const;
  readonly simulated = true;
  private readonly secret: string;

  constructor(
    private readonly prisma: PrismaClient,
    tokenEncryptionKey: string,
    private readonly storefrontUrl: string,
  ) {
    this.secret = fakeWebhookSecret(tokenEncryptionKey);
  }

  async createCharge(input: CreateChargeInput, ctx: ConnectionContext): Promise<ChargeResult> {
    // Idempotente por clave: reintentar tras un timeout devuelve el mismo cobro (como un proveedor real).
    const existing = await this.prisma.fakeProviderCharge.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    let row = existing;
    if (!row) {
      try {
        row = await this.prisma.fakeProviderCharge.create({
          data: {
            externalChargeId: `fake_ch_${randomUUID()}`,
            idempotencyKey: input.idempotencyKey,
            merchantId: input.merchantId,
            amountMinor: input.amountMinor,
            marketplaceFeeMinor: input.marketplaceFeeMinor,
            currency: input.currency,
            state: 'PENDING',
          },
        });
      } catch (e) {
        // Dos solicitudes simultáneas con la misma clave: gana la primera y la otra recibe el mismo cobro.
        if (!isUniqueViolation(e)) throw e;
        row = await this.prisma.fakeProviderCharge.findUniqueOrThrow({
          where: { idempotencyKey: input.idempotencyKey },
        });
      }
    }
    return this.toResult(
      row,
      ctx.accountId,
      input.intentId,
      `${this.storefrontUrl}/pagar/${input.intentId}`,
    );
  }

  async getCharge(externalId: string, ctx: ConnectionContext): Promise<ChargeResult> {
    const row = await this.prisma.fakeProviderCharge.findUnique({
      where: { externalChargeId: externalId },
    });
    if (!row) throw notFound('Cobro simulado no encontrado');
    return this.toResult(row, ctx.accountId, null, undefined);
  }

  async refund(
    charge: { externalChargeId: string },
    amountMinor: bigint,
    idempotencyKey: string,
  ): Promise<RefundResult> {
    const row = await this.prisma.fakeProviderCharge.findUnique({
      where: { externalChargeId: charge.externalChargeId },
    });
    if (!row || row.state !== 'APPROVED') {
      throw new AppError(
        ErrorCode.PROVIDER_ERROR,
        'El proveedor simulado no tiene un pago aprobado para reembolsar',
        502,
      );
    }
    if (row.refundedMinor + amountMinor > row.amountMinor) {
      throw new AppError(
        ErrorCode.REFUND_EXCEEDS,
        'El reembolso supera lo cobrado (proveedor simulado)',
        409,
      );
    }
    await this.prisma.fakeProviderCharge.update({
      where: { id: row.id },
      data: { refundedMinor: row.refundedMinor + amountMinor },
    });
    return {
      providerRefundId: `fake_rf_${createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 16)}`,
      amountMinor,
    };
  }

  /** Webhook simulado: cuerpo JSON {eventId, externalChargeId, accountId} firmado con HMAC-SHA256 (cabecera x-fake-signature). */
  async validateWebhook({ rawBody, headers }: WebhookInput): Promise<WebhookValidation> {
    const signature = headers['x-fake-signature'];
    if (!signature) return { valid: false, reason: 'Falta la firma' };
    const expected = Buffer.from(signFakeWebhook(this.secret, rawBody), 'hex');
    let given: Buffer;
    try {
      given = Buffer.from(signature, 'hex');
    } catch {
      return { valid: false, reason: 'Firma ilegible' };
    }
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return { valid: false, reason: 'Firma inválida' };
    }
    try {
      const body = JSON.parse(rawBody.toString('utf8')) as {
        eventId?: string;
        externalChargeId?: string;
        accountId?: string;
      };
      if (!body.eventId || !body.externalChargeId || !body.accountId) {
        return { valid: false, reason: 'Cuerpo incompleto' };
      }
      return {
        valid: true,
        eventId: body.eventId,
        externalId: body.externalChargeId,
        accountId: body.accountId,
      };
    } catch {
      return { valid: false, reason: 'Cuerpo no es JSON' };
    }
  }

  /** Solo para la pasarela de PRUEBA: fija el resultado del cobro simulado (equivale a "el banco respondió"). */
  async setOutcome(
    externalChargeId: string,
    outcome: 'approve' | 'reject' | 'pending',
  ): Promise<void> {
    const state: FakeState =
      outcome === 'approve' ? 'APPROVED' : outcome === 'reject' ? 'REJECTED' : 'PENDING';
    await this.prisma.fakeProviderCharge.update({ where: { externalChargeId }, data: { state } });
  }

  /** Cuerpo y firma de un webhook simulado (lo usa el endpoint de simulación y las pruebas). */
  buildWebhook(externalChargeId: string, accountId: string, eventId: string = randomUUID()) {
    const raw = Buffer.from(JSON.stringify({ eventId, externalChargeId, accountId }));
    return { raw, signature: signFakeWebhook(this.secret, raw), eventId };
  }

  private toResult(
    row: {
      externalChargeId: string;
      amountMinor: bigint;
      currency: string;
      state: string;
      refundedMinor: bigint;
    },
    accountId: string,
    intentRef: string | null,
    redirectUrl: string | undefined,
  ): ChargeResult {
    const state =
      row.state === 'APPROVED'
        ? row.refundedMinor >= row.amountMinor
          ? ('REFUNDED' as const)
          : ('APPROVED' as const)
        : row.state === 'REJECTED'
          ? ('FAILED' as const)
          : ('PENDING' as const);
    return {
      provider: 'fake',
      externalChargeId: row.externalChargeId,
      externalPaymentId:
        row.state === 'APPROVED' ? `fake_pay_${row.externalChargeId.slice(8)}` : null,
      state,
      redirectUrl,
      accountId,
      amountMinor: row.amountMinor,
      currency: row.currency,
      intentRef,
      providerFeeMinor: null, // el proveedor simulado no informa comisión: no se inventa
      refundedMinor: row.refundedMinor,
    };
  }
}
