import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import { SecretBox } from '@marketplace/core';
import { ErrorCode, type PaymentConnectionDto } from '@marketplace/contracts';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import { PRISMA, type DbClient } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, conflict } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import {
  PAYMENT_PROVIDER,
  isOAuthCapable,
  type ConnectionContext,
  type PaymentProvider,
} from './providers/payment-provider.js';

const OAUTH_STATE_TTL_MS = 10 * 60_000;
const REFRESH_MARGIN_MS = 5 * 60_000;
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

/**
 * Cuenta de cobro de cada comercio en el proveedor. Los tokens OAuth del vendedor se guardan CIFRADOS y jamás se
 * registran ni se devuelven por la API. Todo comercio (incluida la tienda del operador) necesita una conexión
 * vigente para recibir pagos.
 */
@Injectable()
export class ConnectionsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly secretBox: SecretBox,
    private readonly audit: AuditService,
  ) {}

  private redirectUri(): string {
    return `${this.config.SELLER_URL}/api/v1/seller/payments/mercadopago/callback`;
  }

  async status(merchantId: string): Promise<PaymentConnectionDto> {
    const conn = await this.prisma.providerConnection.findFirst({
      where: { merchantId, provider: this.provider.name },
      orderBy: { connectedAt: 'desc' },
    });
    return {
      provider: this.provider.name,
      required: true,
      status: conn?.status ?? 'NOT_CONNECTED',
      externalAccountId: conn ? conn.externalAccountId : null,
      connectedAt: conn?.connectedAt.toISOString() ?? null,
      simulated: this.provider.simulated,
    };
  }

  /** ¿Puede este comercio recibir un cobro ahora? (conexión CONNECTED del proveedor activo). */
  async isConnected(merchantId: string, db: DbClient = this.prisma): Promise<boolean> {
    return (
      (await db.providerConnection.count({
        where: { merchantId, provider: this.provider.name, status: 'CONNECTED' },
      })) > 0
    );
  }

  /** Contexto para llamar al proveedor en nombre del comercio (token descifrado; se refresca si está por vencer). */
  async requireConnected(merchantId: string): Promise<ConnectionContext> {
    const conn = await this.prisma.providerConnection.findFirst({
      where: { merchantId, provider: this.provider.name, status: 'CONNECTED' },
      orderBy: { connectedAt: 'desc' },
    });
    if (!conn) {
      throw new AppError(
        ErrorCode.MERCHANT_NOT_CONNECTED,
        'Este vendedor aún no habilitó la cuenta de cobro: no puede recibir pagos.',
        409,
      );
    }
    if (!conn.accessTokenEnc) return { accountId: conn.externalAccountId };

    let token = this.secretBox.decrypt(conn.accessTokenEnc);
    const expiring =
      conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() - Date.now() < REFRESH_MARGIN_MS;
    if (expiring && conn.refreshTokenEnc && isOAuthCapable(this.provider)) {
      try {
        const fresh = await this.provider.refreshToken(
          this.secretBox.decrypt(conn.refreshTokenEnc),
        );
        token = fresh.accessToken;
        await this.prisma.providerConnection.update({
          where: { id: conn.id },
          data: {
            accessTokenEnc: this.secretBox.encrypt(fresh.accessToken),
            ...(fresh.refreshToken
              ? { refreshTokenEnc: this.secretBox.encrypt(fresh.refreshToken) }
              : {}),
            tokenExpiresAt: fresh.expiresInSec
              ? new Date(Date.now() + fresh.expiresInSec * 1000)
              : null,
          },
        });
      } catch {
        // Token revocado o refresh inválido: la conexión deja de servir hasta reconectar (no se reintenta a ciegas).
        await this.prisma.providerConnection.update({
          where: { id: conn.id },
          data: { status: 'EXPIRED' },
        });
        throw new AppError(
          ErrorCode.MERCHANT_NOT_CONNECTED,
          'La conexión de cobro del vendedor expiró. Debe reconectarla.',
          409,
        );
      }
    }
    return { accountId: conn.externalAccountId, accessToken: token };
  }

  /** Cuenta de un comercio sin descifrar nada (para cotejar la cuenta que informa un webhook). */
  async accountIdOf(merchantId: string, db: DbClient = this.prisma): Promise<string | null> {
    const conn = await db.providerConnection.findFirst({
      where: { merchantId, provider: this.provider.name },
      orderBy: { connectedAt: 'desc' },
      select: { externalAccountId: true },
    });
    return conn?.externalAccountId ?? null;
  }

  /** Crea o reactiva la conexión. Una cuenta del proveedor solo puede estar conectada a un comercio (índice único parcial). */
  private async upsertConnection(
    merchantId: string,
    accountId: string,
    fields: {
      simulated?: boolean;
      accessTokenEnc?: string;
      refreshTokenEnc?: string | null;
      tokenExpiresAt?: Date | null;
      status?: 'CONNECTED';
    },
  ): Promise<void> {
    try {
      await this.prisma.providerConnection.upsert({
        where: {
          merchantId_provider_externalAccountId: {
            merchantId,
            provider: this.provider.name,
            externalAccountId: accountId,
          },
        },
        create: {
          merchantId,
          provider: this.provider.name,
          externalAccountId: accountId,
          ...fields,
        },
        update: { ...fields, status: 'CONNECTED' },
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw conflict(
          'Esa cuenta de cobro ya está conectada a otro comercio.',
          ErrorCode.PAYMENT_NOT_ALLOWED,
        );
      }
      throw e;
    }
  }

  async connect(
    auth: AuthContext,
    ctx: MerchantContext,
    meta: RequestMeta,
  ): Promise<PaymentConnectionDto> {
    if (ctx.merchantStatus !== 'APPROVED') {
      throw conflict(
        'Tu comercio debe estar aprobado para conectar una cuenta de cobro.',
        ErrorCode.MERCHANT_NOT_APPROVED,
      );
    }
    if (!isOAuthCapable(this.provider)) {
      // Proveedor SIMULADO: conexión instantánea y claramente marcada como de prueba.
      const accountId = `fake_acct_${ctx.merchantId}`;
      await this.upsertConnection(ctx.merchantId, accountId, { simulated: true });
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'payments.connect',
        resourceType: 'ProviderConnection',
        resourceId: accountId,
        metadata: { provider: this.provider.name, simulated: true },
        meta,
      });
      return this.status(ctx.merchantId);
    }

    // OAuth real: state aleatorio de un solo uso, asociado a sesión + comercio.
    const state = randomBytes(24).toString('base64url');
    await this.prisma.oAuthState.create({
      data: {
        stateHash: sha256(state),
        merchantId: ctx.merchantId,
        userId: auth.user.id,
        provider: this.provider.name,
        expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
      },
    });
    return {
      ...(await this.status(ctx.merchantId)),
      authorizationUrl: this.provider.authorizationUrl(state, this.redirectUri()),
    };
  }

  /** Callback del OAuth: valida `state` (sesión+comercio, un solo uso, vigente) y guarda tokens cifrados. */
  async callback(
    auth: AuthContext,
    ctx: MerchantContext,
    code: string,
    state: string,
    meta: RequestMeta,
  ): Promise<PaymentConnectionDto> {
    if (!isOAuthCapable(this.provider)) {
      throw conflict('El proveedor activo no usa OAuth.', ErrorCode.PAYMENT_NOT_ALLOWED);
    }
    const consumed = await this.prisma.oAuthState.updateMany({
      where: {
        stateHash: sha256(state),
        merchantId: ctx.merchantId,
        userId: auth.user.id,
        provider: this.provider.name,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { usedAt: new Date() },
    });
    if (consumed.count !== 1) {
      throw new AppError(
        ErrorCode.INVALID_TOKEN,
        'La autorización no es válida o venció. Inicia la conexión de nuevo.',
        400,
      );
    }
    const tokens = await this.provider.exchangeCode(code, this.redirectUri());
    const data = {
      accessTokenEnc: this.secretBox.encrypt(tokens.accessToken),
      refreshTokenEnc: tokens.refreshToken ? this.secretBox.encrypt(tokens.refreshToken) : null,
      tokenExpiresAt: tokens.expiresInSec
        ? new Date(Date.now() + tokens.expiresInSec * 1000)
        : null,
      status: 'CONNECTED' as const,
    };
    await this.upsertConnection(ctx.merchantId, tokens.accountId, data);
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'payments.connect',
      resourceType: 'ProviderConnection',
      resourceId: tokens.accountId,
      // Nunca se registran tokens.
      metadata: { provider: this.provider.name },
      meta,
    });
    return this.status(ctx.merchantId);
  }

  /** Revoca la conexión: los pedidos anteriores se conservan; no se aceptan cobros nuevos hasta reconectar. */
  async disconnect(
    auth: AuthContext,
    ctx: MerchantContext,
    meta: RequestMeta,
  ): Promise<PaymentConnectionDto> {
    await this.prisma.providerConnection.updateMany({
      where: { merchantId: ctx.merchantId, provider: this.provider.name, status: 'CONNECTED' },
      data: { status: 'REVOKED', accessTokenEnc: null, refreshTokenEnc: null },
    });
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'payments.disconnect',
      resourceType: 'ProviderConnection',
      resourceId: ctx.merchantId,
      meta,
    });
    return this.status(ctx.merchantId);
  }
}
