import type { PaymentProviderName } from '@marketplace/contracts';

/** Puerto INTERNO del proveedor de pagos (docs/08). Cada adaptador traduce al SDK/API vigente del proveedor. */

export interface ConnectionContext {
  /** Cuenta del comercio en el proveedor (collector/seller id). */
  accountId: string;
  /** Token OAuth del vendedor, ya descifrado. Nunca se registra. */
  accessToken?: string | undefined;
}

export interface CreateChargeInput {
  intentId: string;
  sellerOrderId: string;
  orderNumber: number;
  merchantId: string;
  amountMinor: bigint;
  marketplaceFeeMinor: bigint;
  currency: 'PEN';
  idempotencyKey: string;
  successUrl: string;
  failureUrl: string;
  pendingUrl: string;
  notificationUrl: string;
  description: string;
}

export type ChargeState =
  'CREATED' | 'PENDING' | 'APPROVED' | 'FAILED' | 'REFUNDED' | 'CHARGED_BACK';

export interface ChargeResult {
  provider: PaymentProviderName;
  /** Identificador del cobro/preferencia en el proveedor (clave para correlacionar webhooks). */
  externalChargeId: string;
  /** Identificador del pago aprobado (puede diferir del cobro, p. ej. preferencia vs. payment en Mercado Pago). */
  externalPaymentId: string | null;
  state: ChargeState;
  redirectUrl?: string | undefined;
  /** Cuenta que cobró, tal como la informa el proveedor (se compara con la del comercio). */
  accountId: string;
  amountMinor: bigint | null;
  currency: string | null;
  /** Referencia propia devuelta por el proveedor (nuestro intentId), si la soporta. */
  intentRef: string | null;
  providerFeeMinor: bigint | null;
  refundedMinor: bigint;
}

export interface RefundResult {
  providerRefundId: string;
  amountMinor: bigint;
}

export interface WebhookInput {
  rawBody: Buffer;
  headers: Record<string, string | undefined>;
  query: Record<string, string | undefined>;
}

export interface WebhookValidation {
  valid: boolean;
  /** Identificador único del evento (deduplicación). */
  eventId?: string;
  /** Identificador del recurso al que se refiere (cobro o pago). */
  externalId?: string;
  accountId?: string;
  reason?: string;
}

export interface PaymentProvider {
  readonly name: PaymentProviderName;
  /** true = adaptador simulado: la UI debe mostrar «MODO PRUEBA». */
  readonly simulated: boolean;
  createCharge(input: CreateChargeInput, ctx: ConnectionContext): Promise<ChargeResult>;
  getCharge(externalId: string, ctx: ConnectionContext): Promise<ChargeResult>;
  refund(
    charge: { externalChargeId: string; externalPaymentId: string | null },
    amountMinor: bigint,
    idempotencyKey: string,
    ctx: ConnectionContext,
  ): Promise<RefundResult>;
  validateWebhook(input: WebhookInput): Promise<WebhookValidation>;
}

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

/** Capacidad OAuth (Mercado Pago): el adaptador simulado conecta sin OAuth. */
export interface OAuthCapableProvider {
  authorizationUrl(state: string, redirectUri: string): string;
  exchangeCode(
    code: string,
    redirectUri: string,
  ): Promise<{
    accountId: string;
    accessToken: string;
    refreshToken: string | null;
    expiresInSec: number | null;
  }>;
  refreshToken(
    refreshToken: string,
  ): Promise<{ accessToken: string; refreshToken: string | null; expiresInSec: number | null }>;
}

export const isOAuthCapable = (p: PaymentProvider): p is PaymentProvider & OAuthCapableProvider =>
  typeof (p as Partial<OAuthCapableProvider>).authorizationUrl === 'function';
