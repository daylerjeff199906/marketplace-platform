import { createHmac, timingSafeEqual } from 'node:crypto';
import { ErrorCode, decimalStringToMinor, minorToDecimalString } from '@marketplace/contracts';
import { AppError } from '../../../shared/http/app-error.js';
import type {
  ChargeResult,
  ChargeState,
  ConnectionContext,
  CreateChargeInput,
  OAuthCapableProvider,
  PaymentProvider,
  RefundResult,
  WebhookInput,
  WebhookValidation,
} from './payment-provider.js';

export interface MercadoPagoConfig {
  clientId: string;
  clientSecret: string;
  webhookSecret: string;
  apiBase: string;
  authBase: string;
}

type FetchLike = typeof fetch;

const TIMEOUT_MS = 10_000;

/**
 * Adaptador de Mercado Pago (Split 1:1: se cobra con el token OAuth del VENDEDOR y la comisión viaja como
 * `marketplace_fee`; docs/08). ⚠ ESTADO: implementado contra la documentación pública pero **NO verificado
 * contra el sandbox real** (no hay credenciales en este entorno). Solo se ejercita con un `fetch` simulado en
 * pruebas de contrato. Antes de activarlo: probar en sandbox, confirmar los nombres de campos y la regla de
 * firma vigente, y validar la habilitación comercial (docs/08 y docs/12).
 */
export class MercadoPagoPaymentProvider implements PaymentProvider, OAuthCapableProvider {
  readonly name = 'mercadopago' as const;
  readonly simulated = false;

  constructor(
    private readonly cfg: MercadoPagoConfig,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  /* ---------------- OAuth del vendedor ---------------- */

  authorizationUrl(state: string, redirectUri: string): string {
    const url = new URL('/authorization', this.cfg.authBase);
    url.searchParams.set('client_id', this.cfg.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('platform_id', 'mp');
    url.searchParams.set('state', state);
    url.searchParams.set('redirect_uri', redirectUri);
    return url.toString();
  }

  async exchangeCode(code: string, redirectUri: string) {
    const json = await this.request<{
      access_token: string;
      refresh_token?: string;
      user_id: number | string;
      expires_in?: number;
    }>('POST', '/oauth/token', undefined, {
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    });
    return {
      accountId: String(json.user_id),
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? null,
      expiresInSec: json.expires_in ?? null,
    };
  }

  async refreshToken(refreshToken: string) {
    const json = await this.request<{
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    }>('POST', '/oauth/token', undefined, {
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? null,
      expiresInSec: json.expires_in ?? null,
    };
  }

  /* ---------------- Cobros ---------------- */

  /** Crea una preferencia (Checkout Pro) con el token del vendedor y la comisión del marketplace. */
  async createCharge(input: CreateChargeInput, ctx: ConnectionContext): Promise<ChargeResult> {
    const token = this.requireToken(ctx);
    const json = await this.request<{
      id: string;
      init_point?: string;
      sandbox_init_point?: string;
    }>(
      'POST',
      '/checkout/preferences',
      token,
      {
        items: [
          {
            id: input.sellerOrderId,
            title: input.description,
            quantity: 1,
            currency_id: input.currency,
            // MP exige decimales en JSON number; los importes salen de BigInt (2 decimales exactos).
            unit_price: Number(minorToDecimalString(input.amountMinor)),
          },
        ],
        marketplace_fee: Number(minorToDecimalString(input.marketplaceFeeMinor)),
        external_reference: input.intentId,
        back_urls: {
          success: input.successUrl,
          failure: input.failureUrl,
          pending: input.pendingUrl,
        },
        auto_return: 'approved',
        notification_url: input.notificationUrl,
      },
      { 'X-Idempotency-Key': input.idempotencyKey },
    );
    return {
      provider: 'mercadopago',
      externalChargeId: json.id,
      externalPaymentId: null,
      state: 'PENDING',
      redirectUrl: json.init_point ?? json.sandbox_init_point,
      accountId: ctx.accountId,
      amountMinor: input.amountMinor,
      currency: input.currency,
      intentRef: input.intentId,
      providerFeeMinor: null,
      refundedMinor: 0n,
    };
  }

  /** Consulta AUTENTICADA del pago (nunca se confía en el contenido del webhook). */
  async getCharge(externalPaymentId: string, ctx: ConnectionContext): Promise<ChargeResult> {
    const token = this.requireToken(ctx);
    const p = await this.request<{
      id: number | string;
      status: string;
      transaction_amount: number | string;
      currency_id: string;
      external_reference?: string | null;
      collector_id?: number | string;
      fee_details?: { type?: string; amount?: number | string }[];
      transaction_amount_refunded?: number | string;
      order?: { id?: number | string };
    }>('GET', `/v1/payments/${encodeURIComponent(externalPaymentId)}`, token);

    const feeMinor = (p.fee_details ?? [])
      .filter((f) => f.type !== 'application_fee') // la comisión del marketplace no es costo del proveedor
      .reduce<bigint | null>((sum, f) => {
        const minor = decimalStringToMinor(f.amount ?? 0);
        return minor === null ? sum : (sum ?? 0n) + BigInt(minor);
      }, null);
    return {
      provider: 'mercadopago',
      externalChargeId: String(p.order?.id ?? p.id),
      externalPaymentId: String(p.id),
      state: mapStatus(p.status),
      accountId: String(p.collector_id ?? ctx.accountId),
      amountMinor: toMinor(p.transaction_amount),
      currency: p.currency_id,
      intentRef: p.external_reference ?? null,
      providerFeeMinor: feeMinor,
      refundedMinor: toMinor(p.transaction_amount_refunded ?? 0) ?? 0n,
    };
  }

  async refund(
    charge: { externalPaymentId: string | null },
    amountMinor: bigint,
    idempotencyKey: string,
    ctx: ConnectionContext,
  ): Promise<RefundResult> {
    if (!charge.externalPaymentId) {
      throw new AppError(ErrorCode.PROVIDER_ERROR, 'No hay un pago aprobado para reembolsar', 502);
    }
    const json = await this.request<{ id: number | string }>(
      'POST',
      `/v1/payments/${encodeURIComponent(charge.externalPaymentId)}/refunds`,
      this.requireToken(ctx),
      { amount: Number(minorToDecimalString(amountMinor)) },
      { 'X-Idempotency-Key': idempotencyKey },
    );
    return { providerRefundId: String(json.id), amountMinor };
  }

  /**
   * Firma `x-signature: ts=<epoch>,v1=<hmac>`: HMAC-SHA256 con el secreto del webhook sobre el manifiesto
   * `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`. Se rechazan firmas viejas (anti-replay, 5 min).
   */
  async validateWebhook({ rawBody, headers, query }: WebhookInput): Promise<WebhookValidation> {
    const signature = headers['x-signature'];
    const requestId = headers['x-request-id'];
    if (!signature || !requestId) return { valid: false, reason: 'Faltan cabeceras de firma' };
    const parts = Object.fromEntries(
      signature.split(',').map((p) => {
        const [k, ...v] = p.trim().split('=');
        return [k, v.join('=')];
      }),
    ) as Record<string, string | undefined>;
    const ts = parts.ts;
    const v1 = parts.v1;
    if (!ts || !v1 || !/^\d{10,13}$/.test(ts)) return { valid: false, reason: 'Firma mal formada' };

    let body: {
      data?: { id?: string | number };
      user_id?: string | number;
      type?: string;
      action?: string;
    } = {};
    try {
      body = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return { valid: false, reason: 'Cuerpo no es JSON' };
    }
    const rawId =
      query['data.id'] ?? (body.data?.id !== undefined ? String(body.data.id) : undefined);
    if (!rawId) return { valid: false, reason: 'Falta data.id' };
    const dataId = /^[a-z0-9]+$/i.test(rawId) ? rawId.toLowerCase() : rawId;

    const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const expected = Buffer.from(
      createHmac('sha256', this.cfg.webhookSecret).update(manifest).digest('hex'),
      'hex',
    );
    let given: Buffer;
    try {
      given = Buffer.from(v1, 'hex');
    } catch {
      return { valid: false, reason: 'Firma ilegible' };
    }
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return { valid: false, reason: 'Firma inválida' };
    }
    const tsMs = ts.length === 13 ? Number(ts) : Number(ts) * 1000;
    if (Math.abs(Date.now() - tsMs) > 5 * 60_000) return { valid: false, reason: 'Firma vencida' };

    return {
      valid: true,
      // x-request-id es único por entrega; el par (data.id, tipo de acción) deduplica reentregas del mismo hecho.
      eventId: `${dataId}:${body.action ?? body.type ?? 'payment'}:${ts}`,
      externalId: dataId,
      ...(body.user_id !== undefined ? { accountId: String(body.user_id) } : {}),
    };
  }

  /* ---------------- HTTP ---------------- */

  private requireToken(ctx: ConnectionContext): string {
    if (!ctx.accessToken) {
      throw new AppError(
        ErrorCode.MERCHANT_NOT_CONNECTED,
        'El comercio no tiene una cuenta de cobro conectada',
        409,
      );
    }
    return ctx.accessToken;
  }

  private async request<T>(
    method: string,
    path: string,
    token: string | undefined,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(new URL(path, this.cfg.apiBase), {
        method,
        headers: {
          accept: 'application/json',
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...extraHeaders,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // Timeout o red: el llamador reintenta con la MISMA clave de idempotencia.
      throw new AppError(
        ErrorCode.PROVIDER_ERROR,
        'El proveedor de pagos no respondió a tiempo. Intenta de nuevo.',
        502,
      );
    }
    if (!res.ok) {
      // El cuerpo de error del proveedor puede traer datos sensibles: no se propaga ni se registra.
      throw new AppError(
        ErrorCode.PROVIDER_ERROR,
        `El proveedor de pagos rechazó la solicitud (HTTP ${res.status})`,
        502,
      );
    }
    return (await res.json()) as T;
  }
}

function mapStatus(status: string): ChargeState {
  switch (status) {
    case 'approved':
    case 'authorized':
      return 'APPROVED';
    case 'rejected':
    case 'cancelled':
      return 'FAILED';
    case 'refunded':
      return 'REFUNDED';
    case 'charged_back':
      return 'CHARGED_BACK';
    default:
      return 'PENDING'; // pending, in_process, in_mediation…
  }
}

function toMinor(value: number | string | undefined): bigint | null {
  if (value === undefined) return null;
  const minor = decimalStringToMinor(typeof value === 'number' ? value.toFixed(2) : value);
  return minor === null ? null : BigInt(minor);
}
