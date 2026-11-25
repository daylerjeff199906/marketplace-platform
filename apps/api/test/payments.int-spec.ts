import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expireDueCheckouts, paymentInProgressGuard } from '@marketplace/database';
import { commissionReversalMinor } from '@marketplace/contracts';
import { FakePaymentProvider } from '../src/modules/payments/providers/fake-payment.provider.js';
import {
  TestClient,
  activeListing,
  addToCart,
  adminClient,
  approvedProduct,
  approvedSeller,
  makeAddress,
  makeCategory,
  payOrder,
  placeCheckout,
  postWebhook,
  quickBuyer,
  resolveFake,
  setShippingRate,
  startPayment,
  startTestApp,
  testConfig,
  uniqueSlug,
  type Buyer,
  type Seller,
  type TestContext,
} from './helpers.js';
import { randomUUID } from 'node:crypto';

let ctx: TestContext;
let ops: TestClient;
let finance: TestClient;
let categoryId: string;
let sellerA: Seller;
let sellerB: Seller;
let fake: FakePaymentProvider;

beforeAll(async () => {
  ctx = await startTestApp();
  const cfg = testConfig();
  fake = new FakePaymentProvider(ctx.prisma, cfg.TOKEN_ENCRYPTION_KEY, cfg.STOREFRONT_URL);
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  finance = await adminClient(ctx, 'FINANCE_ADMIN');
  categoryId = await makeCategory(ops, 'Pagos');
  sellerA = await approvedSeller(ctx, ops, 'pay-a');
  sellerB = await approvedSeller(ctx, ops, 'pay-b');
  await setShippingRate(sellerA, '15', '1500');
  await setShippingRate(sellerB, '15', '1000');
  // Regla global ficticia del 10 %.
  const rule = await finance.post('/admin/commissions/rules', {
    rateBps: 1000,
    validFrom: '2026-01-01T00:00:00Z',
  });
  if (rule.status !== 201)
    throw new Error(`regla falló: ${rule.status} ${JSON.stringify(rule.body)}`);
});
afterAll(async () => {
  await ctx.close();
});

async function freshItem(seller: Seller, priceMinor: string, stock: number) {
  const item = await approvedProduct(ops, seller, categoryId, `Item ${uniqueSlug('p')}`);
  const { listingId, warehouseId } = await activeListing(ops, seller, item, { priceMinor, stock });
  return { listingId, warehouseId };
}
const balanceOf = (listingId: string, warehouseId: string) =>
  ctx.prisma.inventoryBalance.findUniqueOrThrow({
    where: { listingId_warehouseId: { listingId, warehouseId } },
  });

/** Pedido de UN comercio: 2 × S/ 100 + envío S/ 15 (A) => total 21 500; comisión 10 % = 2 000. */
async function singleOrder(seller: Seller = sellerA, qty = 2) {
  const buyer = await quickBuyer(ctx, 'pay');
  const item = await freshItem(seller, '10000', 10);
  await addToCart(buyer, item.listingId, qty);
  const addressId = await makeAddress(buyer);
  const co = (await placeCheckout(buyer, addressId)).body;
  return { buyer, item, co, checkoutId: co.id as string, orderId: co.orders[0].id as string };
}

const orderOf = (merchantId: string, co: { orders: { id: string; merchant: { id: string } }[] }) =>
  co.orders.find((o) => o.merchant.id === merchantId)!;

describe('pago aprobado: confirmación, stock, comisión y libro', () => {
  it('flujo completo: iniciar → pasarela de prueba → webhook firmado → pedido PAID', async () => {
    const { buyer, item, checkoutId, orderId } = await singleOrder();

    const start = await startPayment(buyer, orderId);
    expect(start.status).toBe(200);
    expect(start.body).toMatchObject({
      status: 'PENDING',
      provider: 'fake',
      simulated: true,
      amountMinor: '21500',
    });
    expect(start.body.redirectUrl).toContain(`/pagar/${start.body.id}`);
    // Antes de pagar nada cambió: sigue pendiente y con la reserva activa.
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderId } })).status,
    ).toBe('PENDING_PAYMENT');
    expect(await balanceOf(item.listingId, item.warehouseId)).toMatchObject({
      onHand: 10,
      reserved: 2,
    });

    const charge = await buyer.client.get(`/payments/${start.body.id}/fake`);
    expect(charge.body).toMatchObject({
      amountMinor: '21500',
      state: 'PENDING',
      orderNumber: expect.any(Number),
    });

    const paid = await resolveFake(buyer, start.body.id, 'approve');
    expect(paid.status).toBe(200);
    expect(paid.body.result).toBe('processed');
    expect(paid.body.intent.status).toBe('APPROVED');

    const order = await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('PAID');
    expect(
      (await ctx.prisma.checkout.findUniqueOrThrow({ where: { id: checkoutId } })).status,
    ).toBe('PAID');
    expect(
      await ctx.prisma.orderStatusHistory.count({
        where: { sellerOrderId: orderId, toStatus: 'PAID' },
      }),
    ).toBe(1);
    // Stock definitivo: la reserva se consume y el saldo físico baja.
    expect(await balanceOf(item.listingId, item.warehouseId)).toMatchObject({
      onHand: 8,
      reserved: 0,
    });
    expect(
      await ctx.prisma.inventoryReservation.count({ where: { checkoutId, status: 'CONSUMED' } }),
    ).toBe(1);

    // Comisión congelada y devengada.
    const commission = await ctx.prisma.commission.findUniqueOrThrow({
      where: { sellerOrderId: orderId },
    });
    expect(commission).toMatchObject({ feeMinor: 2000n, baseMinor: 20000n, status: 'ACCRUED' });

    // Libro de doble partida, cuadrado.
    const journal = await ctx.prisma.ledgerJournal.findUniqueOrThrow({
      where: { sourceType_sourceId: { sourceType: 'PAYMENT_APPROVED', sourceId: start.body.id } },
      include: { entries: { include: { account: true } } },
    });
    const sum = (side: string) =>
      journal.entries.filter((e) => e.side === side).reduce((s, e) => s + e.amountMinor, 0n);
    expect(sum('DEBIT')).toBe(21500n);
    expect(sum('CREDIT')).toBe(21500n);
    const by = (kind: string) => journal.entries.find((e) => e.account.kind === kind)!;
    expect(by('PROVIDER_RECEIVABLE')).toMatchObject({ side: 'DEBIT', amountMinor: 21500n });
    expect(by('MERCHANT_EXPECTED')).toMatchObject({ side: 'CREDIT', amountMinor: 19500n });
    expect(by('PLATFORM_FEE_REVENUE')).toMatchObject({ side: 'CREDIT', amountMinor: 2000n });

    // El correo sale por el outbox, una sola vez.
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'OrderPaid', aggregateId: orderId },
      }),
    ).toBe(1);

    // Ya pagado: no se puede volver a cobrar.
    expect((await startPayment(buyer, orderId)).status).toBe(409);
  });

  it('un pedido solo se paga si pertenece al comprador autenticado (IDOR → 404)', async () => {
    const { buyer, orderId } = await singleOrder();
    const intruder = await quickBuyer(ctx, 'intruso');
    expect((await startPayment(intruder, orderId)).status).toBe(404);
    const start = await startPayment(buyer, orderId);
    expect((await intruder.client.get(`/payments/${start.body.id}`)).status).toBe(404);
    expect((await intruder.client.get(`/payments/${start.body.id}/fake`)).status).toBe(404);
    expect((await resolveFake(intruder, start.body.id, 'approve')).status).toBe(404);
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderId } })).status,
    ).toBe('PENDING_PAYMENT');
  });

  it('un comprador anónimo no puede iniciar pagos', async () => {
    const anon = new TestClient(ctx.app, 'storefront');
    expect((await anon.post(`/orders/${randomUUID()}/pay`)).status).toBe(401);
  });
});

describe('webhooks: firma, duplicados y concurrencia', () => {
  async function pendingCharge() {
    const o = await singleOrder();
    const start = await startPayment(o.buyer, o.orderId);
    const externalChargeId = (
      await ctx.prisma.paymentIntent.findUniqueOrThrow({ where: { id: start.body.id } })
    ).externalChargeId!;
    const accountId = `fake_acct_${sellerA.merchantId}`;
    return { ...o, intentId: start.body.id as string, externalChargeId, accountId };
  }

  it('firma falsa o ausente: 401 y no se guarda ni se aprueba nada', async () => {
    const p = await pendingCharge();
    await fake.setOutcome(p.externalChargeId, 'approve');
    const hook = fake.buildWebhook(p.externalChargeId, p.accountId);
    const before = await ctx.prisma.webhookInbox.count();
    const forged = await postWebhook(ctx, 'fake', hook.raw.toString(), {
      'x-fake-signature': 'f'.repeat(64),
    });
    const missing = await postWebhook(ctx, 'fake', hook.raw.toString(), {});
    const tampered = await postWebhook(
      ctx,
      'fake',
      hook.raw.toString().replace(p.externalChargeId, 'otro'),
      {
        'x-fake-signature': hook.signature,
      },
    );
    expect([forged.status, missing.status, tampered.status]).toEqual([401, 401, 401]);
    expect(await ctx.prisma.webhookInbox.count()).toBe(before);
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: p.orderId } })).status,
    ).toBe('PENDING_PAYMENT');
    // Proveedor que no es el configurado.
    expect(
      (
        await postWebhook(ctx, 'mercadopago', hook.raw.toString(), {
          'x-fake-signature': hook.signature,
        })
      ).status,
    ).toBe(404);
  });

  it('el mismo evento entregado dos veces se procesa una sola vez', async () => {
    const p = await pendingCharge();
    await fake.setOutcome(p.externalChargeId, 'approve');
    const hook = fake.buildWebhook(p.externalChargeId, p.accountId);
    const send = () =>
      postWebhook(ctx, 'fake', hook.raw.toString(), { 'x-fake-signature': hook.signature });
    const first = await send();
    const second = await send();
    expect(first.status).toBe(200);
    expect(first.body.status).toBe('processed');
    expect(second.body.status).toBe('duplicate');
    expect(await ctx.prisma.paymentTransaction.count({ where: { intentId: p.intentId } })).toBe(1);
    expect(await ctx.prisma.ledgerJournal.count({ where: { sourceId: p.intentId } })).toBe(1);
    expect(await ctx.prisma.commission.count({ where: { sellerOrderId: p.orderId } })).toBe(1);
    expect((await balanceOf(p.item.listingId, p.item.warehouseId)).onHand).toBe(8); // descontado una sola vez
  });

  it('entregas simultáneas con eventos distintos del mismo cobro aprueban UNA vez', async () => {
    const p = await pendingCharge();
    await fake.setOutcome(p.externalChargeId, 'approve');
    const hooks = Array.from({ length: 6 }, () =>
      fake.buildWebhook(p.externalChargeId, p.accountId),
    );
    const results = await Promise.all(
      hooks.map((h) =>
        postWebhook(ctx, 'fake', h.raw.toString(), { 'x-fake-signature': h.signature }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(6).fill(200));
    expect(await ctx.prisma.paymentTransaction.count({ where: { intentId: p.intentId } })).toBe(1);
    expect(await ctx.prisma.ledgerJournal.count({ where: { sourceId: p.intentId } })).toBe(1);
    expect(
      await ctx.prisma.orderStatusHistory.count({
        where: { sellerOrderId: p.orderId, toStatus: 'PAID' },
      }),
    ).toBe(1);
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'OrderPaid', aggregateId: p.orderId },
      }),
    ).toBe(1);
    expect((await balanceOf(p.item.listingId, p.item.warehouseId)).onHand).toBe(8);
  });

  it('doble clic en «Pagar»: un solo intento y un solo cobro en el proveedor', async () => {
    const { buyer, orderId } = await singleOrder();
    const [a, b, c] = await Promise.all([
      startPayment(buyer, orderId),
      startPayment(buyer, orderId),
      startPayment(buyer, orderId),
    ]);
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(new Set([a.body.id, b.body.id, c.body.id]).size).toBe(1);
    expect(await ctx.prisma.paymentIntent.count({ where: { sellerOrderId: orderId } })).toBe(1);
    const intent = await ctx.prisma.paymentIntent.findUniqueOrThrow({ where: { id: a.body.id } });
    expect(
      await ctx.prisma.fakeProviderCharge.count({
        where: { externalChargeId: intent.externalChargeId! },
      }),
    ).toBe(1);
  });

  it('un webhook que informa una cuenta distinta a la del comercio va a cuarentena', async () => {
    const p = await pendingCharge();
    await fake.setOutcome(p.externalChargeId, 'approve');
    const otherAccount = `fake_acct_${sellerB.merchantId}`;
    const hook = fake.buildWebhook(p.externalChargeId, otherAccount);
    const res = await postWebhook(ctx, 'fake', hook.raw.toString(), {
      'x-fake-signature': hook.signature,
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('quarantined');
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: p.orderId } })).status,
    ).toBe('PENDING_PAYMENT');
    expect(await ctx.prisma.paymentTransaction.count({ where: { intentId: p.intentId } })).toBe(0);
    expect(
      await ctx.prisma.reconciliationCase.count({
        where: { intentId: p.intentId, type: 'MERCHANT_MISMATCH', status: 'OPEN' },
      }),
    ).toBe(1);
  });

  it('una cuenta desconocida abre un caso UNKNOWN_CHARGE y no aprueba nada', async () => {
    const p = await pendingCharge();
    await fake.setOutcome(p.externalChargeId, 'approve');
    const hook = fake.buildWebhook(p.externalChargeId, 'fake_acct_desconocida');
    const res = await postWebhook(ctx, 'fake', hook.raw.toString(), {
      'x-fake-signature': hook.signature,
    });
    expect(res.body.status).toBe('quarantined');
    expect(
      await ctx.prisma.reconciliationCase.count({
        where: { type: 'UNKNOWN_CHARGE', status: 'OPEN' },
      }),
    ).toBeGreaterThanOrEqual(1);
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: p.orderId } })).status,
    ).toBe('PENDING_PAYMENT');
  });

  it('un importe distinto al esperado va a cuarentena (AMOUNT_MISMATCH)', async () => {
    const p = await pendingCharge();
    await ctx.prisma.fakeProviderCharge.update({
      where: { externalChargeId: p.externalChargeId },
      data: { amountMinor: 100n },
    });
    const res = await resolveFake(p.buyer, p.intentId, 'approve');
    expect(res.status).toBe(200);
    expect(res.body.result).toBe('quarantined');
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: p.orderId } })).status,
    ).toBe('PENDING_PAYMENT');
    expect(
      (await ctx.prisma.paymentIntent.findUniqueOrThrow({ where: { id: p.intentId } })).status,
    ).not.toBe('APPROVED');
    expect((await balanceOf(p.item.listingId, p.item.warehouseId)).reserved).toBe(2); // la reserva sigue
    expect(
      await ctx.prisma.reconciliationCase.count({
        where: { intentId: p.intentId, type: 'AMOUNT_MISMATCH' },
      }),
    ).toBe(1);
  });
});

describe('rechazo, pendiente, reintento y pagos tardíos', () => {
  it('rechazado: el pedido sigue pendiente con su reserva y se puede reintentar', async () => {
    const { buyer, item, orderId } = await singleOrder();
    const first = await startPayment(buyer, orderId);
    const rejected = await resolveFake(buyer, first.body.id, 'reject');
    expect(rejected.body.intent.status).toBe('FAILED');
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderId } })).status,
    ).toBe('PENDING_PAYMENT');
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(2);
    expect(await ctx.prisma.paymentTransaction.count()).toBeGreaterThanOrEqual(0);

    // FAILED es terminal: un nuevo intento reemplaza al anterior.
    const second = await startPayment(buyer, orderId);
    expect(second.body.id).not.toBe(first.body.id);
    const ok = await resolveFake(buyer, second.body.id, 'approve');
    expect(ok.body.intent.status).toBe('APPROVED');
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderId } })).status,
    ).toBe('PAID');
    // El intento rechazado jamás pasa a aprobado, ni aunque llegue un evento viejo.
    expect(
      (await ctx.prisma.paymentIntent.findUniqueOrThrow({ where: { id: first.body.id } })).status,
    ).toBe('FAILED');
    expect(
      await ctx.prisma.ledgerJournal.count({
        where: { sourceType: 'PAYMENT_APPROVED', sourceId: first.body.id },
      }),
    ).toBe(0);
  });

  it('pendiente: reiniciar el pago reutiliza el intento y el guard evita liberar la reserva en curso', async () => {
    const { buyer, item, checkoutId, orderId } = await singleOrder();
    const first = await startPayment(buyer, orderId);
    const pending = await resolveFake(buyer, first.body.id, 'pending');
    expect(pending.body.intent.status).toBe('PENDING');
    const again = await startPayment(buyer, orderId);
    expect(again.body.id).toBe(first.body.id);

    await ctx.prisma.checkout.update({
      where: { id: checkoutId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expireDueCheckouts(ctx.prisma, new Date(), {
      shouldExpire: paymentInProgressGuard(ctx.prisma, 900),
    });
    expect(
      (await ctx.prisma.checkout.findUniqueOrThrow({ where: { id: checkoutId } })).status,
    ).toBe('PAYMENT_PENDING');
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(2);

    // Vencido el plazo de gracia sin respuesta del proveedor, ya no hay pago "en curso".
    await ctx.prisma.paymentIntent.update({
      where: { id: first.body.id },
      data: { updatedAt: new Date(Date.now() - 3600_000) },
    });
    await expireDueCheckouts(ctx.prisma, new Date(), {
      shouldExpire: paymentInProgressGuard(ctx.prisma, 900),
    });
    expect(
      (await ctx.prisma.checkout.findUniqueOrThrow({ where: { id: checkoutId } })).status,
    ).toBe('EXPIRED');
  });

  it('pago aprobado DESPUÉS de expirar: no se vende ni descuenta stock; queda un caso y se puede reembolsar', async () => {
    const { buyer, item, checkoutId, orderId } = await singleOrder();
    const start = await startPayment(buyer, orderId);
    await resolveFake(buyer, start.body.id, 'pending');
    await ctx.prisma.checkout.update({
      where: { id: checkoutId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expireDueCheckouts(ctx.prisma);
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderId } })).status,
    ).toBe('EXPIRED');
    expect(await balanceOf(item.listingId, item.warehouseId)).toMatchObject({
      onHand: 10,
      reserved: 0,
    });

    const late = await resolveFake(buyer, start.body.id, 'approve');
    expect(late.status).toBe(200);
    expect(late.body.result).toBe('quarantined');
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderId } })).status,
    ).toBe('EXPIRED');
    expect(await balanceOf(item.listingId, item.warehouseId)).toMatchObject({
      onHand: 10,
      reserved: 0,
    }); // sin sobreventa
    expect(
      await ctx.prisma.ledgerJournal.count({
        where: { sourceType: 'PAYMENT_APPROVED', sourceId: start.body.id },
      }),
    ).toBe(0);
    const caseRow = await ctx.prisma.reconciliationCase.findFirstOrThrow({
      where: { intentId: start.body.id, type: 'LATE_PAYMENT' },
    });
    expect(caseRow.status).toBe('OPEN');

    // El dinero SÍ se cobró: el operador lo devuelve y resuelve el caso.
    const refund = await finance.post(
      `/admin/payments/${start.body.id}/refunds`,
      { reason: 'Pago tardío: pedido vencido' },
      { 'idempotency-key': randomUUID() },
    );
    expect(refund.status).toBe(200);
    expect(refund.body.status).toBe('REFUNDED');
    const resolved = await finance.post(`/admin/payments/reconciliation/${caseRow.id}/resolve`, {
      resolution: 'Reembolsado al comprador',
    });
    expect(resolved.status).toBe(200);
    expect(resolved.body.status).toBe('RESOLVED');
    expect(
      (
        await finance.post(`/admin/payments/reconciliation/${caseRow.id}/resolve`, {
          resolution: 'Otra vez más',
        })
      ).status,
    ).toBe(409);
  });
});

describe('pagos parciales de un checkout multivendedor (invariante 12)', () => {
  it('A paga y B rechaza → PARTIALLY_PAID; al pagar B → PAID', async () => {
    const buyer = await quickBuyer(ctx, 'multi');
    const a = await freshItem(sellerA, '10000', 5);
    const b = await freshItem(sellerB, '5000', 5);
    await addToCart(buyer, a.listingId, 1);
    await addToCart(buyer, b.listingId, 1);
    const co = (await placeCheckout(buyer, await makeAddress(buyer))).body;
    const orderA = orderOf(sellerA.merchantId, co);
    const orderB = orderOf(sellerB.merchantId, co);

    await payOrder(buyer, orderA.id);
    expect((await ctx.prisma.checkout.findUniqueOrThrow({ where: { id: co.id } })).status).toBe(
      'PARTIALLY_PAID',
    );

    const startB = await startPayment(buyer, orderB.id);
    await resolveFake(buyer, startB.body.id, 'reject');
    expect((await ctx.prisma.checkout.findUniqueOrThrow({ where: { id: co.id } })).status).toBe(
      'PARTIALLY_PAID',
    );
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderB.id } })).status,
    ).toBe('PENDING_PAYMENT');
    expect((await balanceOf(b.listingId, b.warehouseId)).reserved).toBe(1);

    await payOrder(buyer, orderB.id);
    expect((await ctx.prisma.checkout.findUniqueOrThrow({ where: { id: co.id } })).status).toBe(
      'PAID',
    );
    // Cada pedido tiene su propio cobro, comisión y asiento contable.
    expect(
      await ctx.prisma.commission.count({ where: { sellerOrder: { checkoutId: co.id } } }),
    ).toBe(2);
    expect(
      await ctx.prisma.paymentTransaction.count({
        where: { intent: { sellerOrder: { checkoutId: co.id } } },
      }),
    ).toBe(2);
  });
});

describe('comercio sin cuenta de cobro', () => {
  it('no se le puede comprar hasta que conecte; desconectar bloquea cobros nuevos', async () => {
    const seller = await approvedSeller(ctx, ops, 'pay-c');
    await setShippingRate(seller, '15', '1000');
    const item = await freshItem(seller, '8000', 5);
    const buyer = await quickBuyer(ctx, 'nocon');
    await addToCart(buyer, item.listingId, 1);
    const addressId = await makeAddress(buyer);

    expect((await seller.client.get('/seller/payments/connection')).body).toMatchObject({
      status: 'CONNECTED',
      simulated: true,
    });
    expect(
      (await seller.client.get('/seller/merchants/current/capabilities')).body.canReceivePayments,
    ).toBe(true);

    const off = await seller.client.delete('/seller/payments/connection');
    expect(off.body.status).toBe('REVOKED'); // la conexión revocada ya no cuenta
    const quote = await buyer.client.post('/checkouts/quote', { addressId });
    expect(
      quote.body.problems.some((p: { message: string }) =>
        /no puede recibir pagos/.test(p.message),
      ),
    ).toBe(true);
    expect((await placeCheckout(buyer, addressId)).status).toBe(409);
    expect(
      (await seller.client.get('/seller/merchants/current/capabilities')).body.canReceivePayments,
    ).toBe(false);

    expect((await seller.client.post('/seller/payments/connect')).status).toBe(200);
    expect((await placeCheckout(buyer, addressId)).status).toBe(201);
  });
});

describe('reembolsos y reversión de comisión', () => {
  it('parcial y total, idempotentes, sin exceder lo cobrado y con asientos cuadrados', async () => {
    const { buyer, orderId } = await singleOrder();
    const intentId = await payOrder(buyer, orderId);
    const refundUrl = `/admin/payments/${intentId}/refunds`;

    // Permisos: ni el vendedor, ni operaciones (solo lectura de pagos), ni el comprador pueden reembolsar.
    for (const c of [sellerA.client, ops, buyer.client]) {
      expect(
        (
          await c.post(
            refundUrl,
            { reason: 'Intento no autorizado' },
            { 'idempotency-key': randomUUID() },
          )
        ).status,
      ).toBeGreaterThanOrEqual(401);
    }
    // Sin Idempotency-Key → 400.
    expect((await finance.post(refundUrl, { reason: 'Falta la clave' })).status).toBe(400);

    const key1 = randomUUID();
    const r1 = await finance.post(
      refundUrl,
      { amountMinor: '5000', reason: 'Producto con defecto' },
      { 'idempotency-key': key1 },
    );
    expect(r1.status).toBe(200);
    expect(r1.body.status).toBe('PARTIALLY_REFUNDED');
    expect(r1.body.refundableMinor).toBe('16500');
    // Reintento con la misma clave: no devuelve dinero dos veces.
    const again = await finance.post(
      refundUrl,
      { amountMinor: '5000', reason: 'Producto con defecto' },
      { 'idempotency-key': key1 },
    );
    expect(again.status).toBe(200);
    expect(
      await ctx.prisma.refund.count({ where: { sellerOrderId: orderId, status: 'COMPLETED' } }),
    ).toBe(1);

    const reversal1 = commissionReversalMinor({
      feeMinor: 2000n,
      grossMinor: 21500n,
      refundMinor: 5000n,
      alreadyRefundedMinor: 0n,
      alreadyReversedMinor: 0n,
    });
    const c1 = await ctx.prisma.commission.findUniqueOrThrow({ where: { sellerOrderId: orderId } });
    expect(c1).toMatchObject({ reversedMinor: reversal1, status: 'PARTIALLY_REVERSED' });

    // No se puede devolver más de lo cobrado.
    const over = await finance.post(
      refundUrl,
      { amountMinor: '16501', reason: 'Excede lo cobrado' },
      { 'idempotency-key': randomUUID() },
    );
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('REFUND_EXCEEDS');

    // Reembolso del saldo restante (sin monto) → total.
    const r2 = await finance.post(
      refundUrl,
      { reason: 'Devolución del saldo restante' },
      { 'idempotency-key': randomUUID() },
    );
    expect(r2.status).toBe(200);
    expect(r2.body.status).toBe('REFUNDED');
    expect(r2.body.refundableMinor).toBe('0');
    expect(
      await ctx.prisma.commission.findUniqueOrThrow({ where: { sellerOrderId: orderId } }),
    ).toMatchObject({
      reversedMinor: 2000n, // la comisión se revirtió exacta, sin deriva
      status: 'REVERSED',
    });
    expect(
      (await ctx.prisma.paymentTransaction.findUniqueOrThrow({ where: { intentId } }))
        .refundedMinor,
    ).toBe(21500n);
    // Ya no hay nada que devolver.
    expect(
      (
        await finance.post(
          refundUrl,
          { reason: 'Ya no queda saldo' },
          { 'idempotency-key': randomUUID() },
        )
      ).status,
    ).toBe(409);

    // El historial financiero se conserva: pago + 2 reembolsos, y el neto de este pedido es cero.
    const entries = await ctx.prisma.ledgerEntry.findMany({
      where: {
        journal: {
          OR: [
            { sourceId: intentId },
            {
              sourceType: 'REFUND',
              sourceId: {
                in: (await ctx.prisma.refund.findMany({ where: { sellerOrderId: orderId } })).map(
                  (r) => r.id,
                ),
              },
            },
          ],
        },
      },
      include: { account: true },
    });
    const net = (kind: string) =>
      entries
        .filter((e) => e.account.kind === kind)
        .reduce((s, e) => s + (e.side === 'DEBIT' ? e.amountMinor : -e.amountMinor), 0n);
    expect(net('PROVIDER_RECEIVABLE')).toBe(0n);
    expect(net('MERCHANT_EXPECTED')).toBe(0n);
    expect(net('PLATFORM_FEE_REVENUE')).toBe(0n);
    expect(
      await ctx.prisma.outboxEvent.count({ where: { eventType: 'RefundProcessed' } }),
    ).toBeGreaterThanOrEqual(2);
  });

  it('solo se reembolsa un pago aprobado', async () => {
    const { buyer, orderId } = await singleOrder();
    const start = await startPayment(buyer, orderId);
    const res = await finance.post(
      `/admin/payments/${start.body.id}/refunds`,
      { reason: 'Aún no se cobró' },
      { 'idempotency-key': randomUUID() },
    );
    expect(res.status).toBe(409);
  });
});

describe('comisiones versionadas', () => {
  it('cambiar la tasa NO altera comisiones ya calculadas; las nuevas usan la regla vigente', async () => {
    const first = await singleOrder(sellerB);
    await payOrder(first.buyer, first.orderId);
    expect(
      (await ctx.prisma.commission.findUniqueOrThrow({ where: { sellerOrderId: first.orderId } }))
        .feeMinor,
    ).toBe(2000n);

    const rule = await finance.post('/admin/commissions/rules', {
      merchantId: sellerB.merchantId,
      rateBps: 2500,
      priority: 10,
      validFrom: '2026-01-01T00:00:00Z',
    });
    expect(rule.status).toBe(201);
    // Dos reglas activas con el mismo alcance y vigencia solapada se rechazan.
    const dup = await finance.post('/admin/commissions/rules', {
      merchantId: sellerB.merchantId,
      rateBps: 3000,
      priority: 10,
      validFrom: '2026-02-01T00:00:00Z',
    });
    expect(dup.status).toBe(409);

    const sim = await finance.post('/admin/commissions/simulate', {
      merchantId: sellerB.merchantId,
      baseMinor: '10000',
    });
    expect(sim.body).toMatchObject({
      rateBps: 2500,
      feeMinor: '2500',
      ruleScope: expect.stringMatching(/MERCHANT|COMERCIO/i),
    });

    const second = await singleOrder(sellerB);
    await payOrder(second.buyer, second.orderId);
    expect(
      (await ctx.prisma.commission.findUniqueOrThrow({ where: { sellerOrderId: second.orderId } }))
        .feeMinor,
    ).toBe(5000n); // 25 % de S/ 200
    expect(
      (await ctx.prisma.commission.findUniqueOrThrow({ where: { sellerOrderId: first.orderId } }))
        .feeMinor,
    ).toBe(2000n); // intacta

    // El vendedor ve su comisión; el otro comercio no ve la ajena.
    const mine = await sellerB.client.get('/seller/commissions');
    expect(mine.status).toBe(200);
    expect(mine.body.data.map((c: { sellerOrderId: string }) => c.sellerOrderId)).toEqual(
      expect.arrayContaining([first.orderId, second.orderId]),
    );
    const theirs = await sellerA.client.get('/seller/commissions');
    expect(
      theirs.body.data.some((c: { sellerOrderId: string }) => c.sellerOrderId === first.orderId),
    ).toBe(false);
  });

  it('la tasa máxima es 50 % y solo finanzas administra reglas', async () => {
    const bad = await finance.post('/admin/commissions/rules', {
      rateBps: 6000,
      validFrom: '2026-01-01T00:00:00Z',
    });
    expect(bad.status).toBe(400);
    const denied = await ops.post('/admin/commissions/rules', {
      merchantId: sellerA.merchantId,
      rateBps: 500,
      validFrom: '2026-01-01T00:00:00Z',
    });
    expect(denied.status).toBe(403);
    expect((await ops.get('/admin/commissions/rules')).status).toBe(200); // lectura sí
    expect((await sellerA.client.get('/admin/commissions/rules')).status).toBeGreaterThanOrEqual(
      401,
    );
  });
});

describe('aislamiento y backoffice', () => {
  it('cada vendedor ve solo sus cobros', async () => {
    const a = await singleOrder(sellerA);
    const b = await singleOrder(sellerB);
    const intentA = await payOrder(a.buyer, a.orderId);
    await payOrder(b.buyer, b.orderId);
    const listA = await sellerA.client.get('/seller/payments');
    const listB = await sellerB.client.get('/seller/payments');
    expect(listA.body.data.some((p: { intentId: string }) => p.intentId === intentA)).toBe(true);
    expect(listB.body.data.some((p: { intentId: string }) => p.intentId === intentA)).toBe(false);
    const row = listA.body.data.find((p: { intentId: string }) => p.intentId === intentA);
    expect(row).toMatchObject({
      amountMinor: '21500',
      marketplaceFeeMinor: '2000',
      expectedNetMinor: '19500',
      status: 'APPROVED',
    });
    // El comprador no entra al backoffice ni a rutas del vendedor.
    expect((await a.buyer.client.get('/admin/payments')).status).toBeGreaterThanOrEqual(401);
    expect((await a.buyer.client.get('/seller/payments')).status).toBeGreaterThanOrEqual(401);
  });

  it('el admin lista, filtra, ve el detalle y la ruta de conciliación no se confunde con un id', async () => {
    const o = await singleOrder();
    const intentId = await payOrder(o.buyer, o.orderId);
    const list = await ops.get('/admin/payments?status=APPROVED');
    expect(list.status).toBe(200);
    expect(list.body.data.some((p: { intentId: string }) => p.intentId === intentId)).toBe(true);
    const detail = await ops.get(`/admin/payments/${intentId}`);
    expect(detail.body).toMatchObject({
      status: 'APPROVED',
      amountMinor: '21500',
      refundableMinor: '21500',
      commission: { feeMinor: '2000', status: 'ACCRUED' },
    });
    expect(detail.body.webhookEvents.length).toBeGreaterThanOrEqual(1);
    const cases = await ops.get('/admin/payments/reconciliation');
    expect(cases.status).toBe(200);
    expect(Array.isArray(cases.body.data)).toBe(true);
    // Reconsultar es idempotente: no duplica el cobro.
    const refresh = await finance.post(`/admin/payments/${intentId}/refresh`);
    expect(refresh.status).toBe(200);
    expect(await ctx.prisma.paymentTransaction.count({ where: { intentId } })).toBe(1);
    // Libro: solo lectura.
    expect((await ops.get('/admin/ledger')).status).toBe(200);
    expect((await ops.get('/admin/ledger/totals')).status).toBe(200);
  });

  it('la pasarela de prueba no resuelve pagos que no están abiertos', async () => {
    const o = await singleOrder();
    const intentId = await payOrder(o.buyer, o.orderId);
    expect((await resolveFake(o.buyer, intentId, 'reject')).status).toBe(409); // ya aprobado: no retrocede
    expect(
      (await ctx.prisma.paymentIntent.findUniqueOrThrow({ where: { id: intentId } })).status,
    ).toBe('APPROVED');
  });
});

describe('integridad del libro contable en la base de datos', () => {
  it('un asiento descuadrado se rechaza al confirmar la transacción', async () => {
    const account = await ctx.prisma.ledgerAccount.findFirstOrThrow();
    await expect(
      ctx.prisma.ledgerJournal.create({
        data: {
          sourceType: 'TEST_UNBALANCED',
          sourceId: randomUUID(),
          description: 'Descuadrado a propósito',
          entries: { create: [{ accountId: account.id, side: 'DEBIT', amountMinor: 100n }] },
        },
      }),
    ).rejects.toThrow();
  });

  it('el libro es append-only: no se actualiza ni se borra', async () => {
    const entry = await ctx.prisma.ledgerEntry.findFirstOrThrow();
    await expect(
      ctx.prisma.ledgerEntry.update({ where: { id: entry.id }, data: { amountMinor: 1n } }),
    ).rejects.toThrow();
    await expect(ctx.prisma.ledgerEntry.delete({ where: { id: entry.id } })).rejects.toThrow();
    const journal = await ctx.prisma.ledgerJournal.findFirstOrThrow();
    await expect(ctx.prisma.ledgerJournal.delete({ where: { id: journal.id } })).rejects.toThrow();
  });

  it('invariante global: todos los asientos cuadran', async () => {
    const bad = await ctx.prisma.$queryRaw<{ journalId: string }[]>`
      SELECT "journalId" FROM "LedgerEntry" GROUP BY "journalId"
      HAVING SUM(CASE WHEN side = 'DEBIT' THEN "amountMinor" ELSE -"amountMinor" END) <> 0`;
    expect(bad).toHaveLength(0);
  });
});

describe('concurrencia sobre la última unidad', () => {
  it('20 compradores, 1 unidad: solo uno logra reservar y pagar; el stock nunca queda negativo', async () => {
    const item = await freshItem(sellerA, '9000', 1);
    const buyers: Buyer[] = await Promise.all(
      Array.from({ length: 20 }, (_, i) => quickBuyer(ctx, `race${i}`)),
    );
    const addressIds = await Promise.all(buyers.map((b) => makeAddress(b)));
    await Promise.all(buyers.map((b) => addToCart(b, item.listingId, 1)));
    const results = await Promise.all(buyers.map((b, i) => placeCheckout(b, addressIds[i]!)));
    const winners = results
      .map((r, i) => ({ r, buyer: buyers[i]! }))
      .filter((x) => x.r.status === 201);
    expect(winners).toHaveLength(1);
    await payOrder(winners[0]!.buyer, winners[0]!.r.body.orders[0].id);
    expect(await balanceOf(item.listingId, item.warehouseId)).toMatchObject({
      onHand: 0,
      reserved: 0,
    });
  }, 60_000);
});
