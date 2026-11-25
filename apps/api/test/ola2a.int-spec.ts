import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  type Seller,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let finance: TestClient;
let categoryId: string;
let seller: Seller;
let other: Seller;
let unconnected: { merchantId: string };

/** Pedido pagado de 2 × S/ 100 (envío S/ 15 en Lima). */
async function paidOrder(s: Seller, opts: { ship?: 'none' | 'tracked' | 'untracked' } = {}) {
  const buyer = await quickBuyer(ctx, 'o2');
  const item = await approvedProduct(ops, s, categoryId, `Item ${uniqueSlug('p')}`);
  const { listingId, warehouseId } = await activeListing(ops, s, item, {
    priceMinor: '10000',
    stock: 10,
  });
  await addToCart(buyer, listingId, 2);
  const co = await placeCheckout(buyer, await makeAddress(buyer));
  const orderId = co.body.orders[0].id as string;
  const intentId = await payOrder(buyer, orderId);
  if (opts.ship && opts.ship !== 'none') {
    await s.client.post(`/seller/orders/${orderId}/prepare`);
    await s.client.post(`/seller/orders/${orderId}/ship`, {
      carrier: 'Shalom Test',
      trackingCode: opts.ship === 'tracked' ? 'TRK-1' : null,
    });
  }
  return { buyer, orderId, intentId, listingId, warehouseId };
}

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  finance = await adminClient(ctx, 'FINANCE_ADMIN');
  categoryId = await makeCategory(ops, 'Ola2a');
  seller = await approvedSeller(ctx, ops, uniqueSlug('o2a'));
  other = await approvedSeller(ctx, ops, uniqueSlug('o2b'));
  await setShippingRate(seller, '15', '1500');
  await setShippingRate(other, '15', '1500');
  // Comercio aprobado SIN cuenta de cobro conectada.
  const noPay = await approvedSeller(ctx, ops, uniqueSlug('o2n'));
  await ctx.prisma.providerConnection.deleteMany({ where: { merchantId: noPay.merchantId } });
  unconnected = noPay;
});
afterAll(async () => {
  await ctx.close();
});

describe('filtros del admin (A7, A17, A18)', () => {
  it('pedidos: por importe, fecha, reembolso, retraso y pago parcial', async () => {
    const o = await paidOrder(seller);
    const find = async (qs: string) =>
      (
        await ops.get(`/admin/orders?pageSize=100&merchantId=${seller.merchantId}&${qs}`)
      ).body.data.map((r: { id: string }) => r.id);
    // Total: 2 × 100 + 15 = S/ 215.
    expect(await find('minTotal=215&maxTotal=215')).toContain(o.orderId);
    expect(await find('minTotal=216')).not.toContain(o.orderId);
    expect(await find('maxTotal=214.99')).not.toContain(o.orderId);
    expect(await find('from=2000-01-01&to=2100-01-01')).toContain(o.orderId);
    expect(await find('from=2100-01-01')).not.toContain(o.orderId);
    expect(await find('refunded=true')).not.toContain(o.orderId);
    expect(await find('delayed=true')).not.toContain(o.orderId);
    expect(await find('partial=true')).not.toContain(o.orderId);
    // Reembolso parcial => aparece en «con reembolso».
    const refund = await finance.call(
      'post',
      `/admin/payments/${o.intentId}/refunds`,
      { amountMinor: '1000', reason: 'Prueba de filtro' },
      { 'idempotency-key': uniqueSlug('rf-key-12345') },
    );
    expect(refund.status).toBe(200);
    expect(await find('refunded=true')).toContain(o.orderId);
    // Valores inválidos => 400 (no se ignoran en silencio).
    expect((await ops.get('/admin/orders?minTotal=abc')).status).toBe(400);
    expect((await ops.get('/admin/orders?from=hoy')).status).toBe(400);
    // Pago parcial: checkout multivendedor con un pedido pagado y otro no.
    const buyer = await quickBuyer(ctx, 'o2p');
    const i1 = await approvedProduct(ops, seller, categoryId, `P1 ${uniqueSlug('p')}`);
    const i2 = await approvedProduct(ops, other, categoryId, `P2 ${uniqueSlug('p')}`);
    const l1 = await activeListing(ops, seller, i1, { priceMinor: '5000', stock: 5 });
    const l2 = await activeListing(ops, other, i2, { priceMinor: '5000', stock: 5 });
    await addToCart(buyer, l1.listingId, 1);
    await addToCart(buyer, l2.listingId, 1);
    const co = await placeCheckout(buyer, await makeAddress(buyer));
    expect(co.status).toBe(201);
    const first = co.body.orders[0].id as string;
    await payOrder(buyer, first);
    expect(await find('partial=true')).toEqual(
      expect.arrayContaining(
        co.body.orders
          .filter((x: { merchant: { id: string } }) => x.merchant.id === seller.merchantId)
          .map((x: { id: string }) => x.id),
      ),
    );
  });

  it('despachos: excepción «sin tracking» y filtro por transportista', async () => {
    const tracked = await paidOrder(seller, { ship: 'tracked' });
    const untracked = await paidOrder(seller, { ship: 'untracked' });
    const ids = async (qs: string) =>
      (await ops.get(`/admin/shipments?pageSize=100&${qs}`)).body.data.map(
        (r: { sellerOrderId: string }) => r.sellerOrderId,
      );
    const noTracking = await ids('noTracking=true');
    expect(noTracking).toContain(untracked.orderId);
    expect(noTracking).not.toContain(tracked.orderId);
    const byCarrier = await ids('carrier=shalom');
    expect(byCarrier).toEqual(expect.arrayContaining([tracked.orderId, untracked.orderId]));
    expect(await ids('carrier=zzz-no-existe')).toEqual([]);
    // Combinados: ambos filtros a la vez.
    expect(await ids('noTracking=true&carrier=shalom')).toContain(untracked.orderId);
    expect(await ids('noTracking=true&carrier=shalom')).not.toContain(tracked.orderId);
  });

  it('comercios: con/sin cuenta de cobro y rango de alta', async () => {
    const ids = async (qs: string) =>
      (await ops.get(`/admin/merchants?pageSize=100&${qs}`)).body.data.map(
        (m: { id: string }) => m.id,
      );
    expect(await ids('payments=yes')).toContain(seller.merchantId);
    expect(await ids('payments=yes')).not.toContain(unconnected.merchantId);
    expect(await ids('payments=no')).toContain(unconnected.merchantId);
    expect(await ids('payments=no')).not.toContain(seller.merchantId);
    expect(await ids('from=2000-01-01&to=2100-01-01')).toContain(seller.merchantId);
    expect(await ids('from=2100-01-01')).not.toContain(seller.merchantId);
    expect((await ops.get('/admin/merchants?payments=maybe')).status).toBe(400);
  });
});

describe('reportes CSV del vendedor (V17)', () => {
  it('ventas: UTF-8 con BOM, solo pedidos propios, sin datos del comprador y auditado', async () => {
    const mine = await paidOrder(seller);
    const theirs = await paidOrder(other);
    const res = await seller.client.get('/seller/reports/sales.csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('ventas-');
    const text: string = res.text;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.trim().split('\r\n');
    expect(lines[0]).toContain('Pedido;Fecha (Lima);Fecha de pago (Lima);Estado');
    const number = (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: mine.orderId } }))
      .number;
    const theirNumber = (
      await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: theirs.orderId } })
    ).number;
    const row = lines.find((l) => l.startsWith(`${number};`))!;
    expect(row).toBeDefined();
    // 2 unidades, subtotal 200.00, envío 15.00, total 215.00, comisión 10 % de 215.00 = 21.50.
    expect(row).toContain(';PAID;2;200.00;15.00;215.00;');
    expect(lines.some((l) => l.startsWith(`${theirNumber};`))).toBe(false);
    expect(text).not.toMatch(/@example\.test/);
    expect(
      await ctx.prisma.auditLog.count({
        where: { merchantId: seller.merchantId, action: 'report.export' },
      }),
    ).toBeGreaterThanOrEqual(1);
    // Rango sin datos: solo encabezado. Rango inválido: 400.
    const empty = await seller.client.get('/seller/reports/sales.csv?from=2100-01-01');
    expect(empty.text.trim().split('\r\n')).toHaveLength(1);
    expect((await seller.client.get('/seller/reports/sales.csv?from=ayer')).status).toBe(400);
  });

  it('comisiones y devoluciones: formato y aislamiento; sin sesión no hay acceso', async () => {
    const c = await seller.client.get('/seller/reports/commissions.csv');
    expect(c.status).toBe(200);
    expect(c.text.split('\r\n')[0]).toContain('Comisión neta (S/)');
    const r = await seller.client.get('/seller/reports/returns.csv');
    expect(r.status).toBe(200);
    expect(r.text.split('\r\n')[0]).toContain('Devolución;Pedido');
    const anon = new TestClient(ctx.app, 'seller');
    expect((await anon.get('/seller/reports/sales.csv')).status).toBe(401);
    const buyer = await quickBuyer(ctx, 'o2rep');
    expect((await buyer.client.get('/seller/reports/sales.csv')).status).toBeGreaterThanOrEqual(
      401,
    );
  });
});

describe('carga masiva de precio y stock (V6)', () => {
  async function listingWithStock(s: Seller, price = '10000', stock = 10) {
    const item = await approvedProduct(ops, s, categoryId, `Bulk ${uniqueSlug('p')}`);
    const l = await activeListing(ops, s, item, { priceMinor: price, stock });
    const sku = (await ctx.prisma.listing.findUniqueOrThrow({ where: { id: l.listingId } }))
      .sellerSku;
    return { ...l, sku };
  }
  const post = (s: Seller, body: Record<string, unknown>) =>
    s.client.post('/seller/listings/bulk-import', body);

  it('exporta las ofertas del comercio con el formato que luego se puede reimportar', async () => {
    const l = await listingWithStock(seller);
    const res = await seller.client.get('/seller/reports/listings.csv');
    expect(res.status).toBe(200);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toMatch(/^sku;Producto;Variante;precio;stock;/);
    const row = lines.find((x) => x.startsWith(`${l.sku};`))!;
    expect(row).toContain(';100.00;10;0;ACTIVE');
    // No exporta ofertas de otro comercio.
    const o = await listingWithStock(other);
    expect(lines.some((x) => x.startsWith(`${o.sku};`))).toBe(false);
  });

  it('simula primero (sin cambiar nada) y luego aplica fila por fila con resultados parciales', async () => {
    const a = await listingWithStock(seller, '10000', 10);
    const b = await listingWithStock(seller, '5000', 4);
    const foreign = await listingWithStock(other, '7000', 3);
    const csv = [
      'sku;precio;stock',
      `${a.sku};120,50;25`,
      `${b.sku};abc;4`,
      `${foreign.sku};1.00;1`,
      'NO-EXISTE;10;1',
      `${a.sku};1;1`,
    ].join('\n');
    const dry = await post(seller, { csv, warehouseId: a.warehouseId, dryRun: true });
    expect(dry.status).toBe(200);
    expect(dry.body).toMatchObject({ dryRun: true, total: 5, ok: 1, errors: 4 });
    expect(dry.body.rows[0]).toMatchObject({
      status: 'OK',
      price: { from: '100.00', to: '120.50' },
      stock: { from: 10, to: 25 },
    });
    expect(dry.body.rows[1].error).toMatch(/Precio no válido/);
    expect(dry.body.rows[2].error).toMatch(/No existe una oferta/); // SKU ajeno: no se revela
    expect(dry.body.rows[4].error).toMatch(/repetido/);
    // Nada cambió.
    expect(
      (await ctx.prisma.listing.findUniqueOrThrow({ where: { id: a.listingId } })).priceMinor,
    ).toBe(10000n);

    const real = await post(seller, { csv, warehouseId: a.warehouseId, dryRun: false });
    expect(real.body).toMatchObject({ dryRun: false, ok: 1, errors: 4 });
    expect(
      (await ctx.prisma.listing.findUniqueOrThrow({ where: { id: a.listingId } })).priceMinor,
    ).toBe(12050n);
    const bal = await ctx.prisma.inventoryBalance.findFirstOrThrow({
      where: { listingId: a.listingId, warehouseId: a.warehouseId },
    });
    expect(bal.onHand).toBe(25);
    const mv = await ctx.prisma.inventoryMovement.findFirstOrThrow({
      where: { listingId: a.listingId, reason: 'Importación CSV' },
    });
    expect(mv).toMatchObject({ quantity: 15, onHandAfter: 25, type: 'ADJUSTMENT' });
    // El SKU ajeno y el inválido quedaron intactos.
    expect(
      (await ctx.prisma.listing.findUniqueOrThrow({ where: { id: foreign.listingId } })).priceMinor,
    ).toBe(7000n);
    expect(
      (await ctx.prisma.listing.findUniqueOrThrow({ where: { id: b.listingId } })).priceMinor,
    ).toBe(5000n);
    expect(
      await ctx.prisma.auditLog.count({
        where: { merchantId: seller.merchantId, action: 'listing.bulk_import' },
      }),
    ).toBe(1);
    // Reimportar lo mismo no cambia nada.
    const again = await post(seller, {
      csv: `sku;precio;stock\n${a.sku};120.50;25`,
      warehouseId: a.warehouseId,
      dryRun: false,
    });
    expect(again.body).toMatchObject({ ok: 0, unchanged: 1, errors: 0 });
  });

  it('no deja el stock por debajo de lo reservado y respeta la validación del archivo', async () => {
    const l = await listingWithStock(seller, '9000', 10);
    const buyer = await quickBuyer(ctx, 'o2bulk');
    await addToCart(buyer, l.listingId, 3);
    const co = await placeCheckout(buyer, await makeAddress(buyer));
    expect(co.status).toBe(201); // reserva 3 unidades
    const low = await post(seller, {
      csv: `sku;stock\n${l.sku};2`,
      warehouseId: l.warehouseId,
      dryRun: false,
    });
    expect(low.body.rows[0].error).toMatch(/menor que lo reservado \(3\)/);
    // Archivos inválidos.
    expect((await post(seller, { csv: 'producto;color\nx;y', dryRun: true })).status).toBe(400);
    expect((await post(seller, { csv: 'sku;precio', dryRun: true })).status).toBe(400);
    const big = ['sku;precio', ...Array.from({ length: 501 }, (_, i) => `S${i};1`)].join('\n');
    expect((await post(seller, { csv: big, dryRun: true })).status).toBe(400);
    // Almacén de otro comercio: 404.
    const foreignWh = await ctx.prisma.warehouse.findFirstOrThrow({
      where: { merchantId: other.merchantId },
    });
    expect(
      (
        await post(seller, {
          csv: `sku;stock\n${l.sku};5`,
          warehouseId: foreignWh.id,
          dryRun: true,
        })
      ).status,
    ).toBe(404);
    // Sin sesión de vendedor: 401.
    expect(
      (
        await new TestClient(ctx.app, 'seller').post('/seller/listings/bulk-import', {
          csv: 'a',
          dryRun: true,
        })
      ).status,
    ).toBe(401);
  });

  it('solo precio: no exige almacén; la inyección de fórmulas se neutraliza al exportar', async () => {
    const l = await listingWithStock(seller, '3000', 2);
    const res = await post(seller, { csv: `SKU,Precio\n${l.sku},45.5`, dryRun: false });
    expect(res.body).toMatchObject({ ok: 1, errors: 0 });
    expect(
      (await ctx.prisma.listing.findUniqueOrThrow({ where: { id: l.listingId } })).priceMinor,
    ).toBe(4550n);
    // El nombre del producto lo controla el vendedor: una celda «=...» se exporta como texto.
    await ctx.prisma.product.updateMany({
      where: { variants: { some: { listings: { some: { id: l.listingId } } } } },
      data: { name: '=HYPERLINK("http://evil.test","x")' },
    });
    const exp = await seller.client.get('/seller/reports/listings.csv');
    expect(exp.text).toContain(`'=HYPERLINK`);
    expect(exp.text).not.toMatch(/;=HYPERLINK/);
  });
});
