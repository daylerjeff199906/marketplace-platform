import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  Prisma as P,
  enqueueInvoiceForOrder,
  recomputeCheckoutStatus,
} from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  PAYMENT_CAPTURED_STATUSES,
  type ReconciliationType,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { AppError, notFound } from '../../shared/http/app-error.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import { ReservationsService } from '../inventory/reservations.service.js';
import { CommissionsService } from './commissions.service.js';
import { ConnectionsService } from './connections.service.js';
import { LedgerService } from './ledger.service.js';
import {
  PAYMENT_PROVIDER,
  type ChargeResult,
  type PaymentProvider,
  type WebhookInput,
} from './providers/payment-provider.js';

export interface ApplyOutcome {
  quarantined: boolean;
  note: string;
}

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/**
 * Procesa la confirmación de pagos (docs/08 «Confirmación por webhook»):
 *  1. valida la FIRMA del webhook con el cuerpo en crudo;
 *  2. lo deduplica en la bandeja (proveedor, cuenta, evento);
 *  3. CONSULTA el pago al proveedor con credenciales (nunca se aprueba por lo que diga el webhook);
 *  4. cotejo de cuenta, importe y moneda; cualquier diferencia → cuarentena + caso de conciliación;
 *  5. en UNA transacción: transacción de pago, pedido PAID, consumo de reserva, comisión, asiento contable y outbox.
 * Las transiciones son monótonas: un estado viejo o repetido nunca retrocede un pago ya aprobado.
 */
@Injectable()
export class PaymentProcessorService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    private readonly connections: ConnectionsService,
    private readonly commissions: CommissionsService,
    private readonly ledger: LedgerService,
    private readonly reservations: ReservationsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async receiveWebhook(
    providerName: string,
    input: WebhookInput,
  ): Promise<{ status: 'processed' | 'duplicate' | 'quarantined' }> {
    if (providerName !== this.provider.name) throw notFound('Proveedor no configurado');
    const v = await this.provider.validateWebhook(input);
    if (!v.valid || !v.eventId || !v.externalId) {
      // Sin firma válida no se almacena nada ni se revela el motivo exacto.
      throw new AppError(ErrorCode.WEBHOOK_INVALID, 'Webhook no válido', 401);
    }
    const accountId = v.accountId ?? 'unknown';
    let inbox;
    try {
      inbox = await this.prisma.webhookInbox.create({
        data: {
          provider: this.provider.name,
          accountId,
          eventId: v.eventId,
          payloadHash: sha256(input.rawBody),
        },
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      inbox = await this.prisma.webhookInbox.findUniqueOrThrow({
        where: {
          provider_accountId_eventId: {
            provider: this.provider.name,
            accountId,
            eventId: v.eventId,
          },
        },
      });
      // Ya resuelto: reentrega ignorada. Si quedó a medias (RECEIVED/FAILED) se reprocesa (es idempotente).
      if (inbox.status === 'PROCESSED' || inbox.status === 'QUARANTINED')
        return { status: 'duplicate' };
    }
    try {
      const outcome = await this.process(inbox.id, v.externalId, accountId);
      await this.prisma.webhookInbox.update({
        where: { id: inbox.id },
        data: {
          status: outcome.quarantined ? 'QUARANTINED' : 'PROCESSED',
          note: outcome.note,
          processedAt: new Date(),
        },
      });
      return { status: outcome.quarantined ? 'quarantined' : 'processed' };
    } catch (e) {
      await this.prisma.webhookInbox.update({
        where: { id: inbox.id },
        data: { status: 'FAILED', note: (e instanceof Error ? e.message : 'error').slice(0, 300) },
      });
      throw e; // 5xx: el proveedor reintentará la entrega
    }
  }

  private async openCase(
    type: ReconciliationType,
    details: Record<string, unknown>,
    ids: { intentId?: string; inboxId?: string },
  ) {
    await this.prisma.reconciliationCase.create({
      data: {
        type,
        details: details as P.InputJsonObject,
        intentId: ids.intentId ?? null,
        webhookInboxId: ids.inboxId ?? null,
      },
    });
  }

  private async process(
    inboxId: string,
    externalId: string,
    accountId: string,
  ): Promise<ApplyOutcome> {
    const conn = await this.prisma.providerConnection.findFirst({
      where: { provider: this.provider.name, externalAccountId: accountId },
      orderBy: [{ status: 'asc' }, { connectedAt: 'desc' }], // CONNECTED primero
    });
    if (!conn) {
      await this.openCase(
        'UNKNOWN_CHARGE',
        { externalId, accountId, reason: 'Cuenta sin comercio asociado' },
        { inboxId },
      );
      return { quarantined: true, note: 'Cuenta del proveedor desconocida' };
    }
    let ctx;
    try {
      ctx = await this.connections.requireConnected(conn.merchantId);
    } catch {
      await this.openCase(
        'UNKNOWN_CHARGE',
        { externalId, accountId, reason: 'Conexión de cobro no vigente' },
        { inboxId },
      );
      return { quarantined: true, note: 'Conexión del comercio no vigente' };
    }
    // Consulta AUTENTICADA: el webhook solo avisa; la verdad la dice el proveedor.
    const charge = await this.provider.getCharge(externalId, ctx);
    const intent = charge.intentRef
      ? await this.prisma.paymentIntent.findUnique({ where: { id: charge.intentRef } })
      : await this.prisma.paymentIntent.findFirst({
          where: { provider: this.provider.name, externalChargeId: charge.externalChargeId },
        });
    if (!intent) {
      await this.openCase(
        'UNKNOWN_CHARGE',
        { externalId, accountId, state: charge.state },
        { inboxId },
      );
      return { quarantined: true, note: 'Cobro sin pedido asociado' };
    }
    return this.applyCharge(intent.id, charge, inboxId);
  }

  /** Re-consulta un intento al proveedor y aplica el estado (acción «Reconsultar» del backoffice). */
  async reconcileIntent(intentId: string): Promise<ApplyOutcome> {
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: intentId },
      include: { transaction: true, sellerOrder: { select: { merchantId: true } } },
    });
    if (!intent) throw notFound('Pago no encontrado');
    const externalId =
      this.provider.name === 'fake'
        ? intent.externalChargeId
        : (intent.transaction?.externalPaymentId ?? null);
    if (!externalId) {
      throw new AppError(
        ErrorCode.PAYMENT_NOT_ALLOWED,
        'Aún no hay un pago del proveedor que consultar.',
        409,
      );
    }
    const ctx = await this.connections.requireConnected(intent.sellerOrder.merchantId);
    const charge = await this.provider.getCharge(externalId, ctx);
    return this.applyCharge(intent.id, charge, undefined);
  }

  /**
   * Aplica el estado consultado al proveedor sobre el intento, de forma atómica e idempotente.
   * Verifica cuenta, importe y moneda ANTES de tocar nada.
   */
  async applyCharge(
    intentId: string,
    charge: ChargeResult,
    inboxId: string | undefined,
  ): Promise<ApplyOutcome> {
    const outcome = await this.prisma.$transaction(
      async (
        tx,
      ): Promise<
        ApplyOutcome & { caseData?: { type: ReconciliationType; details: Record<string, unknown> } }
      > => {
        const head = await tx.paymentIntent.findUnique({
          where: { id: intentId },
          select: { sellerOrder: { select: { checkoutId: true } } },
        });
        if (!head) throw notFound('Pago no encontrado');
        // Mismo orden de bloqueo que el cierre del checkout: checkout -> intento (evita interbloqueos).
        await tx.$queryRaw(
          P.sql`SELECT id FROM "Checkout" WHERE id = ${head.sellerOrder.checkoutId}::uuid FOR UPDATE`,
        );
        await tx.$queryRaw(
          P.sql`SELECT id FROM "PaymentIntent" WHERE id = ${intentId}::uuid FOR UPDATE`,
        );

        const intent = await tx.paymentIntent.findUniqueOrThrow({
          where: { id: intentId },
          include: {
            sellerOrder: {
              include: {
                checkout: { select: { id: true, status: true } },
                items: { select: { listingId: true } },
              },
            },
          },
        });
        const order = intent.sellerOrder;

        // 1) Cotejo de cuenta, importe y moneda: ante cualquier diferencia NO se aprueba nada.
        const expectedAccount = await this.connections.accountIdOf(order.merchantId, tx);
        if (expectedAccount !== null && charge.accountId !== expectedAccount) {
          return {
            quarantined: true,
            note: 'La cuenta que cobró no coincide con la del comercio',
            caseData: {
              type: 'MERCHANT_MISMATCH',
              details: { expectedAccount, reportedAccount: charge.accountId },
            },
          };
        }
        if (charge.amountMinor !== intent.amountMinor || charge.currency !== intent.currency) {
          return {
            quarantined: true,
            note: 'Importe o moneda distintos al esperado',
            caseData: {
              type: 'AMOUNT_MISMATCH',
              details: {
                expectedMinor: intent.amountMinor.toString(),
                reportedMinor: charge.amountMinor?.toString() ?? null,
                expectedCurrency: intent.currency,
                reportedCurrency: charge.currency,
              },
            },
          };
        }

        const captured = (PAYMENT_CAPTURED_STATUSES as readonly string[]).includes(intent.status);

        // 2) Transiciones monótonas.
        if (charge.state === 'PENDING' || charge.state === 'CREATED') {
          if (intent.status === 'CREATED') {
            await tx.paymentIntent.update({ where: { id: intentId }, data: { status: 'PENDING' } });
          }
          return { quarantined: false, note: 'Pago pendiente' };
        }
        if (charge.state === 'FAILED') {
          if (!captured && intent.status !== 'FAILED' && intent.status !== 'CANCELED') {
            await tx.paymentIntent.update({
              where: { id: intentId },
              data: { status: 'FAILED', lastError: 'Pago rechazado por el proveedor' },
            });
            return { quarantined: false, note: 'Pago rechazado' };
          }
          return { quarantined: false, note: 'Rechazo ignorado: el intento ya estaba resuelto' };
        }
        if (charge.state === 'CHARGED_BACK') {
          if (captured && intent.status !== 'CHARGEBACK') {
            await tx.paymentIntent.update({
              where: { id: intentId },
              data: { status: 'CHARGEBACK' },
            });
            return {
              quarantined: true,
              note: 'Contracargo informado por el proveedor',
              caseData: {
                type: 'UNKNOWN_CHARGE',
                details: { reason: 'chargeback', state: charge.state },
              },
            };
          }
          return { quarantined: false, note: 'Sin cambios' };
        }
        if (charge.state === 'REFUNDED') {
          // Reembolsos hechos fuera de la plataforma se concilian a mano (los de la plataforma pasan por PaymentsService).
          return { quarantined: false, note: 'Reembolso externo: sin cambios automáticos' };
        }

        // APPROVED
        if (captured) return { quarantined: false, note: 'Aprobación repetida: sin cambios' };
        return this.approve(tx, intent, charge, order);
      },
      { timeout: 30_000, maxWait: 10_000 },
    );

    if (outcome.caseData) {
      await this.openCase(outcome.caseData.type, outcome.caseData.details, {
        intentId,
        ...(inboxId ? { inboxId } : {}),
      });
    }
    return { quarantined: outcome.quarantined, note: outcome.note };
  }

  private async approve(
    tx: P.TransactionClient,
    intent: P.PaymentIntentGetPayload<{
      include: {
        sellerOrder: {
          include: {
            checkout: { select: { id: true; status: true } };
            items: { select: { listingId: true } };
          };
        };
      };
    }>,
    charge: ChargeResult,
    order: typeof intent.sellerOrder,
  ): Promise<
    ApplyOutcome & { caseData?: { type: ReconciliationType; details: Record<string, unknown> } }
  > {
    const listingIds = order.items.map((i) => i.listingId);
    const sellable =
      order.status === 'PENDING_PAYMENT' &&
      (order.checkout.status === 'PAYMENT_PENDING' || order.checkout.status === 'PARTIALLY_PAID') &&
      (await this.reservations.allActive(tx, order.checkout.id, listingIds));

    // El dinero SÍ se cobró en cualquier caso: queda la transacción y el intento aprobado.
    await tx.paymentTransaction.create({
      data: {
        intentId: intent.id,
        provider: intent.provider,
        externalPaymentId: charge.externalPaymentId ?? charge.externalChargeId,
        providerAccountId: charge.accountId,
        amountMinor: intent.amountMinor,
        providerFeeMinor: charge.providerFeeMinor,
        approvedAt: new Date(),
      },
    });
    await tx.paymentIntent.update({
      where: { id: intent.id },
      data: { status: 'APPROVED', lastError: null },
    });

    if (!sellable) {
      // Pago tardío (reserva vencida, pedido cancelado/expirado): NUNCA se vende ni se descuenta stock automáticamente.
      return {
        quarantined: true,
        note: 'Pago aprobado tras vencer la reserva: requiere conciliación',
        caseData: {
          type: 'LATE_PAYMENT',
          details: {
            orderStatus: order.status,
            checkoutStatus: order.checkout.status,
            externalPaymentId: charge.externalPaymentId,
            amountMinor: intent.amountMinor.toString(),
          },
        },
      };
    }

    const paid = await tx.sellerOrder.updateMany({
      where: { id: order.id, status: 'PENDING_PAYMENT' },
      data: { status: 'PAID' },
    });
    if (paid.count !== 1)
      throw new Error('El pedido cambió de estado durante la confirmación del pago');
    await tx.orderStatusHistory.create({
      data: {
        sellerOrderId: order.id,
        fromStatus: 'PENDING_PAYMENT',
        toStatus: 'PAID',
        reason: 'Pago aprobado y verificado con el proveedor',
      },
    });
    await this.reservations.consumeFor(tx, {
      checkoutId: order.checkout.id,
      listingIds,
      sourceId: order.id,
    });

    const commission = await this.commissions.ensureForOrder(tx, order.id);
    await tx.commission.update({ where: { id: commission.id }, data: { status: 'ACCRUED' } });

    const gross = intent.amountMinor;
    const fee = intent.marketplaceFeeMinor;
    await this.ledger.post(tx, {
      sourceType: 'PAYMENT_APPROVED',
      sourceId: intent.id,
      description: `Pago aprobado del pedido #${order.number}`,
      lines: [
        {
          kind: 'PROVIDER_RECEIVABLE',
          ownerKey: intent.provider,
          side: 'DEBIT',
          amountMinor: gross,
        },
        {
          kind: 'MERCHANT_EXPECTED',
          ownerKey: order.merchantId,
          side: 'CREDIT',
          amountMinor: gross - fee,
        },
        { kind: 'PLATFORM_FEE_REVENUE', ownerKey: 'platform', side: 'CREDIT', amountMinor: fee },
      ],
    });
    await recomputeCheckoutStatus(tx, order.checkout.id);
    // Solicitud fiscal del pedido (emisor = comercio del pedido). La emisión real la hace el worker, fuera de la petición.
    await enqueueInvoiceForOrder(tx, order.id);

    await this.audit.record(
      {
        action: 'payment.approved',
        merchantId: order.merchantId,
        resourceType: 'PaymentIntent',
        resourceId: intent.id,
        metadata: {
          sellerOrderId: order.id,
          amountMinor: gross.toString(),
          feeMinor: fee.toString(),
        },
      },
      tx,
    );
    await this.outbox.enqueue(
      {
        eventType: 'OrderPaid',
        aggregateType: 'SellerOrder',
        aggregateId: order.id,
        payload: {
          sellerOrderId: order.id,
          orderNumber: order.number,
          merchantId: order.merchantId,
          totalMinor: gross.toString(),
        },
        dedupeKey: `order-paid:${order.id}`,
      },
      tx,
    );
    return { quarantined: false, note: 'Pago aprobado y pedido confirmado' };
  }
}
