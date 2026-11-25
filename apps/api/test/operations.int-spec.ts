import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { processPendingInvoices, FakeFiscalProvider } from '@marketplace/database';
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
  quickBuyer,
  setShippingRate,
  startTestApp,
  uniqueSlug,
  type Buyer,
  type Seller,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let finance: TestClient;
let readOnly: TestClient;
let categoryId: string;
let sellerA: Seller;
let sellerB: Seller;

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  finance = await adminClient(ctx, 'FINANCE_ADMIN');
  readOnly = await adminClient(ctx, 'READ_ONLY');
  categoryId = await makeCategory(ops, 'Operaciones');
  sellerA = await approvedSeller(ctx, ops, 'op-a');
  sellerB = await approvedSeller(ctx, ops, 'op-b');
  await setShippingRate(sellerA, '15', '1500');
  await setShippingRate(sellerB, '15', '1000');
});
afterAll(async () => {
  await ctx.close();
});

interface Scenario {
  buyer: Buyer;
  orderId: string;
  intentId: string;
  listingId: string;
  warehouseId: string;
  itemId: string;
}

/** Pedido pagado (2 unidades × S/ 100). Con `deliver` pasa por preparar → despachar → entregar con el vendedor. */
async function order(
  seller: Seller,
  opts: { deliver?: boolean; ship?: boolean } = {},
): Promise<Scenario> {
  const buyer = await quickBuyer(ctx, 'op');
  const item = await approvedProduct(ops, seller, categoryId, `Item ${uniqueSlug('p')}`);
  const { listingId, warehouseId } = await activeListing(ops, seller, item, {
    priceMinor: '10000',
    stock: 10,
  });
  await addToCart(buyer, listingId, 2);
  const co = await placeCheckout(buyer, await makeAddress(buyer));
  const orderId = co.body.orders[0].id as string;
  const intentId = await payOrder(buyer, orderId);
  if (opts.deliver || opts.ship) {
    expect((await seller.client.post(`/seller/orders/${orderId}/prepare`)).status).toBe(200);
    expect(
      (
        await seller.client.post(`/seller/orders/${orderId}/ship`, {
          carrier: 'Olva',
          trackingCode: 'T-1',
        })
      ).status,
    ).toBe(200);
  }
  if (opts.deliver)
    expect((await seller.client.post(`/seller/orders/${orderId}/deliver`)).status).toBe(200);
  const itemRow = await ctx.prisma.orderItem.findFirstOrThrow({
    where: { sellerOrderId: orderId },
  });
  return { buyer, orderId, intentId, listingId, warehouseId, itemId: itemRow.id };
}

const ret = (o: Scenario, quantity = 1, extra: Record<string, unknown> = {}) =>
  o.buyer.client.post(`/orders/${o.orderId}/returns`, {
    reason: 'DEFECTIVE',
    note: 'No enciende',
    items: [{ orderItemId: o.itemId, quantity }],
    ...extra,
  });

describe('seguimiento del despacho', () => {
  it('el vendedor registra eventos solo con el pedido despachado y el comprador ve la línea de tiempo', async () => {
    const paid = await order(sellerA);
    expect(
      (
        await sellerA.client.post(`/seller/orders/${paid.orderId}/tracking-events`, {
          status: 'IN_TRANSIT',
        })
      ).status,
    ).toBe(409); // aún no despachado
    const o = await order(sellerA, { ship: true });
    expect(
      (await sellerA.client.post(`/seller/orders/${o.orderId}/tracking-events`, { status: 'NOTE' }))
        .status,
    ).toBe(409); // la nota exige texto
    expect(
      (
        await sellerA.client.post(`/seller/orders/${o.orderId}/tracking-events`, {
          status: 'DELIVERED',
        })
      ).status,
    ).toBe(400); // la entrega es otra acción
    const add = await sellerA.client.post(`/seller/orders/${o.orderId}/tracking-events`, {
      status: 'IN_TRANSIT',
      message: 'Salió de Lima',
    });
    expect(add.status).toBe(201);
    await sellerA.client.post(`/seller/orders/${o.orderId}/tracking-events`, {
      status: 'OUT_FOR_DELIVERY',
    });
    await sellerA.client.post(`/seller/orders/${o.orderId}/deliver`);

    const timeline = await o.buyer.client.get(`/orders/${o.orderId}/tracking`);
    expect(timeline.body.map((e: { status: string }) => e.status)).toEqual([
      'SHIPPED',
      'IN_TRANSIT',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);
    expect(timeline.body[0].message).toMatch(/Olva/);
    // Aislamiento.
    const other = await quickBuyer(ctx, 'otro');
    expect((await other.client.get(`/orders/${o.orderId}/tracking`)).status).toBe(404);
    expect((await sellerB.client.get(`/seller/orders/${o.orderId}/tracking`)).status).toBe(404);
    expect(
      (
        await sellerB.client.post(`/seller/orders/${o.orderId}/tracking-events`, {
          status: 'NOTE',
          message: 'x',
        })
      ).status,
    ).toBe(404);
    // El historial es append-only.
    const ev = await ctx.prisma.shipmentEvent.findFirstOrThrow();
    await expect(ctx.prisma.shipmentEvent.delete({ where: { id: ev.id } })).rejects.toThrow();
  });

  it('el backoffice marca los pedidos pagados sin despachar fuera de plazo y el dashboard los cuenta', async () => {
    const late = await order(sellerA);
    const fresh = await order(sellerA);
    // El historial es inmutable: para simular el paso del tiempo se suspenden los triggers SOLO en esta prueba.
    await ctx.prisma.$executeRawUnsafe('ALTER TABLE "OrderStatusHistory" DISABLE TRIGGER USER');
    try {
      await ctx.prisma.$executeRawUnsafe(
        `UPDATE "OrderStatusHistory" SET "createdAt" = now() - interval '5 days' WHERE "sellerOrderId" = '${late.orderId}' AND "toStatus" = 'PAID'`,
      );
    } finally {
      await ctx.prisma.$executeRawUnsafe('ALTER TABLE "OrderStatusHistory" ENABLE TRIGGER USER');
    }
    const all = await ops.get('/admin/shipments');
    expect(all.status).toBe(200);
    const row = (id: string) =>
      all.body.data.find((r: { sellerOrderId: string }) => r.sellerOrderId === id);
    expect(row(late.orderId).delayed).toBe(true);
    expect(row(fresh.orderId).delayed).toBe(false);
    const delayed = await ops.get('/admin/shipments?delayed=true');
    expect(delayed.body.data.map((r: { sellerOrderId: string }) => r.sellerOrderId)).toContain(
      late.orderId,
    );
    expect(delayed.body.data.map((r: { sellerOrderId: string }) => r.sellerOrderId)).not.toContain(
      fresh.orderId,
    );
    const dash = await ops.get('/admin/dashboard');
    expect(
      dash.body.alerts.find((a: { key: string }) => a.key === 'shipments_delayed').count,
    ).toBeGreaterThanOrEqual(1);
    expect((await new TestClient(ctx.app, 'admin').get('/admin/shipments')).status).toBe(401);
    expect((await sellerA.client.get('/admin/shipments')).status).toBeGreaterThanOrEqual(401);
  });
});

describe('solicitud de devolución', () => {
  it('solo pedidos entregados y dentro del plazo; sin artículos ajenos ni más de lo comprado', async () => {
    const notDelivered = await order(sellerA, { ship: true });
    expect((await ret(notDelivered)).status).toBe(409);

    const o = await order(sellerA, { deliver: true });
    const foreign = await order(sellerA, { deliver: true });
    expect((await ret({ ...o, itemId: foreign.itemId })).status).toBe(404); // artículo de otro pedido
    expect((await ret(o, 3)).status).toBe(409); // compró 2
    const intruder = await quickBuyer(ctx, 'intruso');
    expect(
      (
        await intruder.client.post(`/orders/${o.orderId}/returns`, {
          reason: 'DEFECTIVE',
          items: [{ orderItemId: o.itemId, quantity: 1 }],
        })
      ).status,
    ).toBe(404);

    const first = await ret(o, 1);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      status: 'REQUESTED',
      itemsTotalMinor: '10000',
      reason: 'Producto defectuoso',
    });
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'ReturnRequested', aggregateId: first.body.id },
      }),
    ).toBe(1);
    // Queda 1 unidad: pedir 2 falla, pedir 1 funciona y luego no queda nada.
    expect((await ret(o, 2)).status).toBe(409);
    expect((await ret(o, 1)).status).toBe(201);
    expect((await ret(o, 1)).status).toBe(409);

    // Plazo vencido.
    const old = await order(sellerA, { deliver: true });
    await ctx.prisma.shipment.update({
      where: { sellerOrderId: old.orderId },
      data: { deliveredAt: new Date(Date.now() - 8 * 86_400_000) },
    });
    const expired = await ret(old);
    expect(expired.status).toBe(409);
    expect(expired.body.error.message).toMatch(/plazo/);
    // El pedido histórico no cambió.
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: o.orderId } })).status,
    ).toBe('DELIVERED');
  });

  it('solicitudes simultáneas por la misma unidad: solo una prospera', async () => {
    const o = await order(sellerA, { deliver: true });
    const [a, b, c] = await Promise.all([ret(o, 2), ret(o, 2), ret(o, 2)]);
    expect([a.status, b.status, c.status].filter((s) => s === 201)).toHaveLength(1);
    expect(
      await ctx.prisma.returnItem.count({ where: { return: { sellerOrderId: o.orderId } } }),
    ).toBe(1);
  });
});

describe('flujo de la devolución, stock y reembolso', () => {
  it('rechazar exige motivo; aprobar → recibir con reposición opcional; aislamiento entre comercios', async () => {
    const o = await order(sellerA, { deliver: true });
    const r = (await ret(o, 1)).body;
    expect(
      (
        await sellerA.client.post(`/seller/returns/${r.id}/receive`, {
          items: [{ orderItemId: o.itemId, restock: true }],
        })
      ).status,
    ).toBe(409); // aún no aprobada
    expect((await sellerA.client.post(`/seller/returns/${r.id}/reject`, {})).status).toBe(400); // sin motivo
    // Otro comercio y otro comprador no la ven ni la gestionan.
    expect((await sellerB.client.get(`/seller/returns/${r.id}`)).status).toBe(404);
    expect((await sellerB.client.post(`/seller/returns/${r.id}/approve`, {})).status).toBe(404);
    expect((await (await quickBuyer(ctx, 'x')).client.get(`/returns/${r.id}`)).status).toBe(404);
    expect((await readOnly.post(`/admin/returns/${r.id}/approve`, {})).status).toBe(403);

    const approved = await sellerA.client.post(`/seller/returns/${r.id}/approve`, {
      note: 'Envíalo a mi almacén',
    });
    expect(approved.body.status).toBe('APPROVED');
    expect((await sellerA.client.post(`/seller/returns/${r.id}/approve`, {})).status).toBe(409); // doble clic
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'ReturnDecided', aggregateId: r.id },
      }),
    ).toBe(1);

    const before = await ctx.prisma.inventoryBalance.findUniqueOrThrow({
      where: { listingId_warehouseId: { listingId: o.listingId, warehouseId: o.warehouseId } },
    });
    const received = await sellerA.client.post(`/seller/returns/${r.id}/receive`, {
      note: 'En buen estado',
      items: [{ orderItemId: o.itemId, restock: true }],
    });
    expect(received.status).toBe(200);
    expect(received.body).toMatchObject({ status: 'RECEIVED', refundableMinor: '10000' });
    expect(received.body.items[0].restock).toBe(true);
    const after = await ctx.prisma.inventoryBalance.findUniqueOrThrow({
      where: { listingId_warehouseId: { listingId: o.listingId, warehouseId: o.warehouseId } },
    });
    expect(after.onHand).toBe(before.onHand + 1); // reposición explícita
    const mv = await ctx.prisma.inventoryMovement.findFirstOrThrow({
      where: { type: 'RETURN', sourceId: r.id },
    });
    expect(mv).toMatchObject({
      quantity: 1,
      onHandAfter: after.onHand,
      warehouseId: o.warehouseId,
    });
    // Recibir dos veces no repone dos veces.
    expect(
      (
        await sellerA.client.post(`/seller/returns/${r.id}/receive`, {
          items: [{ orderItemId: o.itemId, restock: true }],
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await ctx.prisma.inventoryBalance.findUniqueOrThrow({
          where: { listingId_warehouseId: { listingId: o.listingId, warehouseId: o.warehouseId } },
        })
      ).onHand,
    ).toBe(after.onHand);
    // Una vez recibida, el comprador ya no puede cancelarla.
    expect((await o.buyer.client.post(`/returns/${r.id}/cancel`)).status).toBe(409);
    // Eventos auditables y con actor.
    const detail = await o.buyer.client.get(`/returns/${r.id}`);
    expect(
      detail.body.events.map(
        (e: { toStatus: string; actor: string }) => `${e.actor}:${e.toStatus}`,
      ),
    ).toEqual(['BUYER:REQUESTED', 'SELLER:APPROVED', 'SELLER:RECEIVED']);
  });

  it('si el producto no vuelve vendible, no se repone stock; rechazo, cancelación y decisión del operador', async () => {
    const o = await order(sellerA, { deliver: true });
    const r1 = (await ret(o, 1)).body;
    await sellerA.client.post(`/seller/returns/${r1.id}/approve`, {});
    const stockBefore = (
      await ctx.prisma.inventoryBalance.findUniqueOrThrow({
        where: { listingId_warehouseId: { listingId: o.listingId, warehouseId: o.warehouseId } },
      })
    ).onHand;
    await sellerA.client.post(`/seller/returns/${r1.id}/receive`, {
      items: [{ orderItemId: o.itemId, restock: false }],
    });
    expect(
      (
        await ctx.prisma.inventoryBalance.findUniqueOrThrow({
          where: { listingId_warehouseId: { listingId: o.listingId, warehouseId: o.warehouseId } },
        })
      ).onHand,
    ).toBe(stockBefore);
    expect(
      await ctx.prisma.inventoryMovement.count({ where: { type: 'RETURN', sourceId: r1.id } }),
    ).toBe(0);

    const r2 = (await ret(o, 1)).body;
    const rejected = await sellerA.client.post(`/seller/returns/${r2.id}/reject`, {
      note: 'Pasó el uso razonable',
    });
    expect(rejected.body).toMatchObject({
      status: 'REJECTED',
      decisionNote: 'Pasó el uso razonable',
    });
    expect((await sellerA.client.post(`/seller/returns/${r2.id}/approve`, {})).status).toBe(409); // estado final

    const o2 = await order(sellerA, { deliver: true });
    const r3 = (await ret(o2, 1)).body;
    const canceled = await o2.buyer.client.post(`/returns/${r3.id}/cancel`);
    expect(canceled.body.status).toBe('CANCELED');
    // Lo cancelado libera las unidades para pedirlas de nuevo.
    expect((await ret(o2, 2)).status).toBe(201);

    // El operador puede decidir una solicitud (disputa) con su permiso.
    const o3 = await order(sellerA, { deliver: true });
    const r4 = (await ret(o3, 1)).body;
    const byOps = await ops.post(`/admin/returns/${r4.id}/approve`, {
      note: 'Aprobada por soporte',
    });
    expect(byOps.body.status).toBe('APPROVED');
    expect((await ops.get(`/admin/returns/${r4.id}`)).body.events.at(-1).actor).toBe('PLATFORM');
    const list = await ops.get('/admin/returns?status=APPROVED');
    expect(list.body.data.some((x: { id: string }) => x.id === r4.id)).toBe(true);
    const dash = await ops.get('/admin/dashboard');
    expect(
      dash.body.alerts.find((a: { key: string }) => a.key === 'returns_open').count,
    ).toBeGreaterThanOrEqual(1);
  });

  it('el reembolso ligado a la devolución: solo recibida, hasta lo devuelto, con nota de crédito y estado REFUNDED', async () => {
    const o = await order(sellerA, { deliver: true });
    const issuer = await ctx.prisma.merchantTaxProfile.findFirstOrThrow({
      where: { merchantId: sellerA.merchantId },
    });
    expect((await ops.post(`/admin/billing/issuers/${issuer.id}/verify`)).status).toBe(200);
    await processPendingInvoices(ctx.prisma, new FakeFiscalProvider());

    const r = (await ret(o, 1)).body;
    const refundUrl = `/admin/payments/${o.intentId}/refunds`;
    const key = () => ({ 'idempotency-key': randomUUID() });
    expect(
      (await finance.post(refundUrl, { reason: 'Aún no recibida', returnId: r.id }, key())).status,
    ).toBe(409);
    await sellerA.client.post(`/seller/returns/${r.id}/approve`, {});
    await sellerA.client.post(`/seller/returns/${r.id}/receive`, {
      items: [{ orderItemId: o.itemId, restock: true }],
    });
    // Más que lo devuelto (1 × S/ 100) no se puede reembolsar por esta devolución.
    const over = await finance.post(
      refundUrl,
      { amountMinor: '10001', reason: 'Excede la devolución', returnId: r.id },
      key(),
    );
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('REFUND_EXCEEDS');
    // Sin monto: el valor exacto de lo devuelto.
    const ok = await finance.post(
      refundUrl,
      { reason: 'Devolución recibida en buen estado', returnId: r.id },
      key(),
    );
    expect(ok.status).toBe(200);
    const refund = await ctx.prisma.refund.findFirstOrThrow({
      where: { sellerOrderId: o.orderId, returnId: r.id },
    });
    expect(refund.amountMinor).toBe(10000n);
    const after = await o.buyer.client.get(`/returns/${r.id}`);
    expect(after.body).toMatchObject({
      status: 'REFUNDED',
      refundedMinor: '10000',
      refundableMinor: '0',
    });
    // Se generó la nota de crédito y el comprobante y el pedido siguen intactos.
    const nc = await ctx.prisma.invoice.findFirstOrThrow({ where: { refundId: refund.id } });
    expect(nc).toMatchObject({ type: 'NOTA_CREDITO', totalMinor: 10000n });
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: o.orderId } })).status,
    ).toBe('DELIVERED');
    // Una devolución de otro pedido no se puede usar para este reembolso.
    const other = await order(sellerA, { deliver: true });
    const r2 = (await ret(other, 1)).body;
    expect(
      (await finance.post(refundUrl, { reason: 'Devolución ajena', returnId: r2.id }, key()))
        .status,
    ).toBe(404);
    // Lo ya reembolsado sigue contando: no se puede devolver dos veces la misma unidad.
    expect((await ret(o, 2)).status).toBe(409);
    expect((await ret(o, 1)).status).toBe(201);
  });
});
