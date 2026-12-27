import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '@marketplace/contracts';
import type { PrismaClient } from '@marketplace/database';
import { DisabledPaymentProvider } from './disabled-payment.provider.js';
import { FakePaymentProvider } from './fake-payment.provider.js';
import { MercadoPagoPaymentProvider } from './mercadopago-payment.provider.js';
import type { CreateChargeInput } from './payment-provider.js';

const CFG = {
  clientId: 'cid',
  clientSecret: 'csecret',
  webhookSecret: 'whsec_test',
  apiBase: 'https://api.mp.test',
  authBase: 'https://auth.mp.test',
};
const CHARGE: CreateChargeInput = {
  intentId: 'intent-1',
  sellerOrderId: 'order-1',
  orderNumber: 7,
  merchantId: 'm-1',
  amountMinor: 12_350n,
  marketplaceFeeMinor: 1_235n,
  currency: 'PEN',
  idempotencyKey: 'so:order-1:1',
  successUrl: 'https://tienda.test/ok',
  failureUrl: 'https://tienda.test/fail',
  pendingUrl: 'https://tienda.test/pending',
  notificationUrl: 'https://api.test/api/v1/webhooks/payments/mercadopago',
  description: 'Pedido #7',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function sign(dataId: string, requestId: string, ts: string, secret = CFG.webhookSecret) {
  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  return createHmac('sha256', secret).update(manifest).digest('hex');
}

describe('Mercado Pago (contrato con fetch simulado; NO verificado contra sandbox real)', () => {
  it('arma la URL de autorización OAuth con state y redirect_uri', () => {
    const mp = new MercadoPagoPaymentProvider(CFG, vi.fn());
    const url = new URL(mp.authorizationUrl('st4te', 'https://vendedor.test/cb'));
    expect(url.origin).toBe('https://auth.mp.test');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('state')).toBe('st4te');
    expect(url.searchParams.get('redirect_uri')).toBe('https://vendedor.test/cb');
  });

  it('crea la preferencia con el token del VENDEDOR, la comisión del marketplace y clave de idempotencia', async () => {
    const fetchMock = vi.fn(async () => json({ id: 'pref-1', init_point: 'https://mp.test/pay' }));
    const mp = new MercadoPagoPaymentProvider(CFG, fetchMock as unknown as typeof fetch);
    const res = await mp.createCharge(CHARGE, { accountId: '555', accessToken: 'seller-token' });
    expect(res).toMatchObject({
      externalChargeId: 'pref-1',
      state: 'PENDING',
      redirectUrl: 'https://mp.test/pay',
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe('https://api.mp.test/checkout/preferences');
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer seller-token');
    expect(headers['X-Idempotency-Key']).toBe('so:order-1:1');
    const body = JSON.parse(init.body as string);
    expect(body.marketplace_fee).toBe(12.35);
    expect(body.items[0].unit_price).toBe(123.5);
    expect(body.external_reference).toBe('intent-1');
    expect(body.notification_url).toBe(CHARGE.notificationUrl);
  });

  it('sin token del vendedor no llama al proveedor', async () => {
    const fetchMock = vi.fn();
    const mp = new MercadoPagoPaymentProvider(CFG, fetchMock as unknown as typeof fetch);
    await expect(mp.createCharge(CHARGE, { accountId: '555' })).rejects.toMatchObject({
      code: ErrorCode.MERCHANT_NOT_CONNECTED,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('consulta el pago y normaliza estado, importe en céntimos y comisión del proveedor', async () => {
    const fetchMock = vi.fn(async () =>
      json({
        id: 99,
        status: 'approved',
        transaction_amount: 123.5,
        currency_id: 'PEN',
        external_reference: 'intent-1',
        collector_id: 555,
        fee_details: [
          { type: 'mercadopago_fee', amount: 4.5 },
          { type: 'application_fee', amount: 12.35 },
        ],
      }),
    );
    const mp = new MercadoPagoPaymentProvider(CFG, fetchMock as unknown as typeof fetch);
    const charge = await mp.getCharge('99', { accountId: '555', accessToken: 't' });
    expect(charge).toMatchObject({
      state: 'APPROVED',
      amountMinor: 12_350n,
      currency: 'PEN',
      accountId: '555',
      intentRef: 'intent-1',
      providerFeeMinor: 450n, // la comisión del marketplace NO es costo del proveedor
    });
  });

  it.each([
    ['rejected', 'FAILED'],
    ['cancelled', 'FAILED'],
    ['in_process', 'PENDING'],
    ['pending', 'PENDING'],
    ['refunded', 'REFUNDED'],
    ['charged_back', 'CHARGED_BACK'],
  ])('mapea el estado "%s" a %s', async (status, expected) => {
    const mp = new MercadoPagoPaymentProvider(CFG, (async () =>
      json({
        id: 1,
        status,
        transaction_amount: 10,
        currency_id: 'PEN',
      })) as unknown as typeof fetch);
    expect((await mp.getCharge('1', { accountId: '1', accessToken: 't' })).state).toBe(expected);
  });

  it('error HTTP o timeout → PROVIDER_ERROR sin filtrar el cuerpo del proveedor', async () => {
    const failing = new MercadoPagoPaymentProvider(CFG, (async () =>
      json({ secret: 'dato-sensible' }, 500)) as unknown as typeof fetch);
    const err = await failing
      .getCharge('1', { accountId: '1', accessToken: 't' })
      .catch((e: Error) => e);
    expect(err).toMatchObject({ code: ErrorCode.PROVIDER_ERROR });
    expect(String((err as Error).message)).not.toContain('dato-sensible');

    const timeout = new MercadoPagoPaymentProvider(CFG, (async () => {
      throw new DOMException('timeout', 'TimeoutError');
    }) as unknown as typeof fetch);
    await expect(
      timeout.getCharge('1', { accountId: '1', accessToken: 't' }),
    ).rejects.toMatchObject({
      code: ErrorCode.PROVIDER_ERROR,
    });
  });

  it('reembolso: monto decimal exacto y clave de idempotencia', async () => {
    const fetchMock = vi.fn(async () => json({ id: 'rf-1' }));
    const mp = new MercadoPagoPaymentProvider(CFG, fetchMock as unknown as typeof fetch);
    const r = await mp.refund({ externalPaymentId: '99' }, 5_005n, 'idem-1', {
      accountId: '1',
      accessToken: 't',
    });
    expect(r).toEqual({ providerRefundId: 'rf-1', amountMinor: 5_005n });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe('https://api.mp.test/v1/payments/99/refunds');
    expect(JSON.parse(init.body as string)).toEqual({ amount: 50.05 });
    expect((init.headers as Record<string, string>)['X-Idempotency-Key']).toBe('idem-1');
  });

  describe('firma del webhook', () => {
    const mp = new MercadoPagoPaymentProvider(CFG, vi.fn());
    const body = Buffer.from(
      JSON.stringify({ action: 'payment.updated', data: { id: '99' }, user_id: 555 }),
    );
    const now = () => String(Date.now());

    it('acepta una firma válida y deduplica por (data.id, acción, ts)', async () => {
      const ts = now();
      const res = await mp.validateWebhook({
        rawBody: body,
        headers: {
          'x-signature': `ts=${ts},v1=${sign('99', 'req-1', ts)}`,
          'x-request-id': 'req-1',
        },
        query: {},
      });
      expect(res).toMatchObject({
        valid: true,
        externalId: '99',
        accountId: '555',
        eventId: `99:payment.updated:${ts}`,
      });
    });

    it('rechaza firma falsa, secreto distinto, cabeceras ausentes y firma vencida (anti-replay)', async () => {
      const ts = now();
      const base = { rawBody: body, query: {} };
      const forged = await mp.validateWebhook({
        ...base,
        headers: { 'x-signature': `ts=${ts},v1=${'0'.repeat(64)}`, 'x-request-id': 'req-1' },
      });
      const wrongSecret = await mp.validateWebhook({
        ...base,
        headers: {
          'x-signature': `ts=${ts},v1=${sign('99', 'req-1', ts, 'otro')}`,
          'x-request-id': 'req-1',
        },
      });
      const missing = await mp.validateWebhook({ ...base, headers: {} });
      const oldTs = String(Date.now() - 10 * 60_000);
      const stale = await mp.validateWebhook({
        ...base,
        headers: {
          'x-signature': `ts=${oldTs},v1=${sign('99', 'req-1', oldTs)}`,
          'x-request-id': 'req-1',
        },
      });
      for (const r of [forged, wrongSecret, missing, stale]) expect(r.valid).toBe(false);
    });

    it('la firma ata el data.id: no sirve para otro pago', async () => {
      const ts = now();
      const other = Buffer.from(JSON.stringify({ action: 'payment.updated', data: { id: '100' } }));
      const res = await mp.validateWebhook({
        rawBody: other,
        headers: {
          'x-signature': `ts=${ts},v1=${sign('99', 'req-1', ts)}`,
          'x-request-id': 'req-1',
        },
        query: {},
      });
      expect(res.valid).toBe(false);
    });
  });
});

describe('proveedor simulado: firma del webhook', () => {
  const fake = new FakePaymentProvider({} as PrismaClient, 'k'.repeat(32), 'https://tienda.test');

  it('acepta el webhook que él mismo firma y rechaza manipulaciones del cuerpo', async () => {
    const hook = fake.buildWebhook('fake_ch_1', 'fake_acct_1', 'evt-1');
    const ok = await fake.validateWebhook({
      rawBody: hook.raw,
      headers: { 'x-fake-signature': hook.signature },
      query: {},
    });
    expect(ok).toMatchObject({
      valid: true,
      eventId: 'evt-1',
      externalId: 'fake_ch_1',
      accountId: 'fake_acct_1',
    });

    const tampered = Buffer.from(hook.raw.toString().replace('fake_ch_1', 'fake_ch_2'));
    const bad = await fake.validateWebhook({
      rawBody: tampered,
      headers: { 'x-fake-signature': hook.signature },
      query: {},
    });
    expect(bad.valid).toBe(false);
    expect((await fake.validateWebhook({ rawBody: hook.raw, headers: {}, query: {} })).valid).toBe(
      false,
    );
  });

  it('otra clave de aplicación produce otro secreto: no valida webhooks ajenos', async () => {
    const other = new FakePaymentProvider(
      {} as PrismaClient,
      'z'.repeat(32),
      'https://tienda.test',
    );
    const hook = other.buildWebhook('fake_ch_1', 'fake_acct_1');
    expect(
      (
        await fake.validateWebhook({
          rawBody: hook.raw,
          headers: { 'x-fake-signature': hook.signature },
          query: {},
        })
      ).valid,
    ).toBe(false);
  });
});

describe('Sin cobros (modo vitrina)', () => {
  it('se puede resolver de forma asíncrona (no es «thenable») y la API arranca', async () => {
    const provider = new DisabledPaymentProvider();
    await expect(Promise.resolve(provider)).resolves.toBe(provider);
  });

  it('cualquier intento de cobrar falla con SALES_DISABLED', () => {
    const provider = new DisabledPaymentProvider();
    expect(() => provider.createCharge()).toThrow(
      expect.objectContaining({ code: ErrorCode.SALES_DISABLED }),
    );
  });
});
