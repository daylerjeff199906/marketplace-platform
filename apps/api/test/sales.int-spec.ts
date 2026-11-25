import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MERCHANT_ROLE_PERMISSIONS } from '@marketplace/contracts';
import {
  PASSWORD,
  TestClient,
  adminClient,
  makeCategory,
  startTestApp,
  uniqueEmail,
  uniqueSlug,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let category: string;

beforeAll(async () => {
  ctx = await startTestApp({
    SALES_MODE: 'catalog',
    CATALOG_MODERATION: 'off',
    SELLER_SIGNUP: 'invite',
    PLATFORM_WHATSAPP: '51999000111',
  });
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  category = `Cat ${uniqueSlug('v')}`;
  await makeCategory(ops, category);
});
afterAll(async () => {
  await ctx.close();
});

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

/** Negocio con almacén, dos productos y stock cargado por una compra (10 de harina, 6 de azúcar). */
async function business(stock = { harina: 10, azucar: 6 }) {
  const res = await ops.post('/admin/merchants', {
    name: `Negocio ${uniqueSlug('c')}`,
    ownerName: 'Rosa Quispe',
    ownerEmail: uniqueEmail('owner'),
    contactPhone: '+51 999 111 222',
  });
  expect(res.status).toBe(201);
  const client = new TestClient(ctx.app, 'seller');
  expect(
    (
      await client.post('/auth/account/setup', {
        token: tokenOf(res.body.setupUrl),
        password: PASSWORD,
        acceptTerms: true,
      })
    ).status,
  ).toBe(200);
  const merchantId = res.body.merchantId as string;
  const wh = await client.post('/seller/warehouses', {
    name: 'Principal',
    ubigeo: '150101',
    addressLine: 'Av. Siempre Viva 123',
  });
  expect(wh.status).toBe(201);
  const warehouseId = wh.body.id as string;
  const tag = uniqueSlug('t').slice(0, 8).toUpperCase();
  const csv = [
    'nombre;categoria;descripcion;sku;precio;variante;stock',
    `Harina ${tag};${category};Harina de trigo de primera calidad;HAR-${tag};5;;`,
    `Azúcar ${tag};${category};Azúcar rubia de caña seleccionada;AZU-${tag};4;;`,
  ].join('\r\n');
  expect((await client.post('/seller/bulk/products', { csv, dryRun: false })).body.ok).toBe(2);
  const listings = await ctx.prisma.listing.findMany({ where: { merchantId } });
  const l = (sku: string) => listings.find((x) => x.sellerSku === sku)!.id;
  const harina = l(`HAR-${tag}`);
  const azucar = l(`AZU-${tag}`);
  const received = await client.post('/seller/purchases', {
    purchasedOn: '2026-11-20',
    items: [
      { listingId: harina, warehouseId, quantity: stock.harina, unitCostMinor: '300' },
      { listingId: azucar, warehouseId, quantity: stock.azucar, unitCostMinor: '250' },
    ].filter((i) => i.quantity > 0),
  });
  expect(received.status).toBe(201);
  return { client, merchantId, warehouseId, harina, azucar };
}

type Biz = Awaited<ReturnType<typeof business>>;

const sale = (b: Biz, over: Record<string, unknown> = {}, key?: string) =>
  b.client.post(
    '/seller/sales',
    {
      soldOn: '2026-11-21',
      paymentMethod: 'CASH',
      items: [
        { listingId: b.harina, warehouseId: b.warehouseId, quantity: 2, unitPriceMinor: '500' },
      ],
      ...over,
    },
    key ? { 'idempotency-key': key } : undefined,
  );

const onHand = async (listingId: string) =>
  (await ctx.prisma.inventoryBalance.aggregate({ where: { listingId }, _sum: { onHand: true } }))
    ._sum.onHand ?? 0;

describe('ventas directas: registrar descuenta el inventario', () => {
  it('descuenta stock con movimiento, calcula subtotal, descuento y total, y numera las ventas', async () => {
    const b = await business();
    const first = await sale(b, {
      paymentMethod: 'YAPE',
      discountMinor: '150',
      notes: 'Cliente de la feria',
      items: [
        { listingId: b.harina, warehouseId: b.warehouseId, quantity: 3, unitPriceMinor: '500' },
        { listingId: b.azucar, warehouseId: b.warehouseId, quantity: 2, unitPriceMinor: '400' },
      ],
    });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      number: 1,
      status: 'COMPLETED',
      paymentMethod: 'YAPE',
      subtotalMinor: '2300', // 3 × 5,00 + 2 × 4,00
      discountMinor: '150',
      totalMinor: '2150',
      itemCount: 2,
      notes: 'Cliente de la feria',
    });
    expect(first.body.items[0]).toMatchObject({ warehouseName: 'Principal' });
    expect(await onHand(b.harina)).toBe(7);
    expect(await onHand(b.azucar)).toBe(4);
    const mov = await ctx.prisma.inventoryMovement.findMany({
      where: { merchantId: b.merchantId, sourceId: first.body.id },
    });
    expect(mov).toHaveLength(2);
    expect(mov.every((m) => m.type === 'SALE' && m.sourceType === 'SALE' && m.quantity < 0)).toBe(
      true,
    );
    expect((await sale(b)).body.number).toBe(2);
    expect((await b.client.get(`/seller/sales/${first.body.id}`)).body.items).toHaveLength(2);
  });

  it('el precio cobrado puede diferir del de la oferta y el descuento no supera el subtotal', async () => {
    const b = await business();
    const cheap = await sale(b, {
      items: [
        { listingId: b.harina, warehouseId: b.warehouseId, quantity: 1, unitPriceMinor: '0' },
      ],
    });
    expect(cheap.status).toBe(201); // una cortesía
    expect(cheap.body.totalMinor).toBe('0');
    const bad = await sale(b, { discountMinor: '99999' });
    expect(bad.status).toBe(400);
    expect(await onHand(b.harina)).toBe(9);
  });

  it('sin stock suficiente no vende, no descuenta nada y no consume el número', async () => {
    const b = await business({ harina: 2, azucar: 0 });
    const tooMuch = await sale(b, {
      items: [
        { listingId: b.harina, warehouseId: b.warehouseId, quantity: 1, unitPriceMinor: '500' },
        { listingId: b.harina, warehouseId: b.warehouseId, quantity: 5, unitPriceMinor: '500' },
      ],
    });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('STOCK_INSUFFICIENT');
    expect(tooMuch.body.error.message).toContain('Harina');
    expect(await onHand(b.harina)).toBe(2);
    expect(await ctx.prisma.sale.count({ where: { merchantId: b.merchantId } })).toBe(0);
    // Todo se deshizo: la siguiente venta es la N.° 1.
    expect((await sale(b)).body.number).toBe(1);
  });

  it('reenviar la misma venta (misma clave) no descuenta dos veces', async () => {
    const b = await business();
    const key = uniqueSlug('retry');
    const a = await sale(b, {}, key);
    const again = await sale(b, {}, key);
    expect([a.status, again.status]).toEqual([201, 201]);
    expect(again.body.id).toBe(a.body.id);
    expect(await onHand(b.harina)).toBe(8);
    expect(await ctx.prisma.sale.count({ where: { merchantId: b.merchantId } })).toBe(1);
  });

  it('ventas simultáneas: numeración sin huecos ni repetidos y la última unidad se vende una sola vez', async () => {
    const b = await business({ harina: 20, azucar: 1 });
    const many = await Promise.all(Array.from({ length: 6 }, () => sale(b)));
    expect(many.map((r) => r.status)).toEqual(Array(6).fill(201));
    expect(many.map((r) => r.body.number).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await onHand(b.harina)).toBe(8);

    const race = await Promise.all(
      Array.from({ length: 5 }, () =>
        sale(b, {
          items: [
            { listingId: b.azucar, warehouseId: b.warehouseId, quantity: 1, unitPriceMinor: '400' },
          ],
        }),
      ),
    );
    expect(race.filter((r) => r.status === 201)).toHaveLength(1);
    expect(race.filter((r) => r.status === 409)).toHaveLength(4);
    expect(await onHand(b.azucar)).toBe(0);
  });

  it('valida la entrada y no confía en datos de otro comercio', async () => {
    const a = await business();
    const o = await business();
    const line = { warehouseId: a.warehouseId, quantity: 1, unitPriceMinor: '500' };
    const post = (over: Record<string, unknown>) =>
      sale(a, { items: [{ listingId: a.harina, ...line }], ...over });

    expect((await post({ items: [] })).status).toBe(400);
    expect((await post({ soldOn: '2026-02-31' })).status).toBe(400);
    expect((await post({ soldOn: '2999-01-01' })).status).toBe(400);
    expect((await post({ paymentMethod: 'BITCOIN' })).status).toBe(400);
    expect((await post({ items: [{ listingId: a.harina, ...line, quantity: 0 }] })).status).toBe(
      400,
    );
    expect(
      (await post({ items: [{ listingId: a.harina, ...line, unitPriceMinor: '-1' }] })).status,
    ).toBe(400);
    // Oferta, almacén y cliente de otro negocio: 404 (sin revelar que existen).
    expect((await post({ items: [{ listingId: o.harina, ...line }] })).status).toBe(404);
    expect(
      (await post({ items: [{ listingId: a.harina, ...line, warehouseId: o.warehouseId }] }))
        .status,
    ).toBe(404);
    const foreign = (
      await o.client.post('/seller/customers', { name: 'Ajeno', phone: '977000111' })
    ).body;
    expect((await post({ customerId: foreign.id })).status).toBe(404);
    expect(await onHand(a.harina)).toBe(10);
    expect(await ctx.prisma.sale.count({ where: { merchantId: a.merchantId } })).toBe(0);
    expect((await new TestClient(ctx.app, 'seller').post('/seller/sales', {})).status).toBe(401);
  });
});

describe('ventas directas: clientes', () => {
  it('liga la venta a un cliente y lo marca como contactado; un cliente archivado no se puede usar', async () => {
    const b = await business();
    const c = (await b.client.post('/seller/customers', { name: 'Ana Torres', phone: '987654321' }))
      .body;
    const s = await sale(b, { customerId: c.id });
    expect(s.status).toBe(201);
    expect(s.body.customer).toEqual({ id: c.id, name: 'Ana Torres' });
    const after = (await b.client.get(`/seller/customers/${c.id}`)).body;
    expect(after.lastContactAt).not.toBeNull();
    expect((await b.client.get(`/seller/sales?customerId=${c.id}`)).body.data).toHaveLength(1);

    await b.client.patch(`/seller/customers/${c.id}`, { archived: true });
    expect((await sale(b, { customerId: c.id })).status).toBe(404);
  });
});

describe('ventas directas: anular', () => {
  it('repone el stock, deja la huella y no se anula dos veces', async () => {
    const b = await business();
    const s = (await sale(b)).body;
    expect(await onHand(b.harina)).toBe(8);

    expect((await b.client.post(`/seller/sales/${s.id}/cancel`, { reason: 'x' })).status).toBe(400);
    const done = await b.client.post(`/seller/sales/${s.id}/cancel`, {
      reason: 'Devolución del cliente',
    });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'CANCELED', cancelReason: 'Devolución del cliente' });
    expect(await onHand(b.harina)).toBe(10);
    const mov = await ctx.prisma.inventoryMovement.findMany({
      where: { merchantId: b.merchantId, sourceId: s.id, sourceType: 'SALE_CANCEL' },
    });
    expect(mov).toHaveLength(1);
    expect(mov[0]).toMatchObject({ type: 'RETURN', quantity: 2 });

    expect(
      (await b.client.post(`/seller/sales/${s.id}/cancel`, { reason: 'otra vez' })).status,
    ).toBe(409);
    expect(await onHand(b.harina)).toBe(10);
    // La venta anulada sigue en el historial, pero no suma al resumen.
    expect((await b.client.get('/seller/sales?status=CANCELED')).body.data).toHaveLength(1);
    expect((await b.client.get('/seller/sales')).body.summary).toMatchObject({
      count: 0,
      totalMinor: '0',
    });
  });

  it('si el almacén de origen está inactivo, avisa y permite anular al reactivarlo', async () => {
    const b = await business({ harina: 10, azucar: 0 });
    const s = (
      await sale(b, {
        items: [
          { listingId: b.harina, warehouseId: b.warehouseId, quantity: 10, unitPriceMinor: '500' },
        ],
      })
    ).body;
    // Con todo vendido el almacén queda en cero y se puede desactivar.
    expect(
      (await b.client.patch(`/seller/warehouses/${b.warehouseId}`, { isActive: false })).status,
    ).toBe(200);
    const blocked = await b.client.post(`/seller/sales/${s.id}/cancel`, { reason: 'Prueba' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toContain('inactivo');
    expect((await b.client.get(`/seller/sales/${s.id}`)).body.status).toBe('COMPLETED');
    expect(await onHand(b.harina)).toBe(0);

    await b.client.patch(`/seller/warehouses/${b.warehouseId}`, { isActive: true });
    expect((await b.client.post(`/seller/sales/${s.id}/cancel`, { reason: 'Prueba' })).status).toBe(
      200,
    );
    expect(await onHand(b.harina)).toBe(10);
  });

  it('solo propietario y gerente anulan; quien atiende el mostrador registra', () => {
    expect(MERCHANT_ROLE_PERMISSIONS.OWNER).toContain('sales:cancel');
    expect(MERCHANT_ROLE_PERMISSIONS.MANAGER).toContain('sales:cancel');
    expect(MERCHANT_ROLE_PERMISSIONS.STAFF).toContain('sales:write');
    expect(MERCHANT_ROLE_PERMISSIONS.STAFF).not.toContain('sales:cancel');
  });
});

describe('ventas directas: listado, resumen y aislamiento', () => {
  it('filtra por medio de pago, estado y fechas, y resume solo lo vigente', async () => {
    const b = await business();
    await sale(b, { soldOn: '2026-11-10', paymentMethod: 'CASH' }); // 2 × 5,00 = 10,00
    await sale(b, { soldOn: '2026-11-15', paymentMethod: 'YAPE' });
    await sale(b, { soldOn: '2026-11-20', paymentMethod: 'YAPE' });
    const cancelled = (await sale(b, { soldOn: '2026-11-21', paymentMethod: 'CARD' })).body;
    await b.client.post(`/seller/sales/${cancelled.id}/cancel`, { reason: 'Error de digitación' });

    const all = (await b.client.get('/seller/sales')).body;
    expect(all.meta.total).toBe(4);
    expect(all.data[0].number).toBe(4); // más reciente primero
    expect(all.summary).toMatchObject({ count: 3, totalMinor: '3000' });
    expect(all.summary.byMethod[0]).toMatchObject({ method: 'YAPE', count: 2, totalMinor: '2000' });

    const yape = (await b.client.get('/seller/sales?method=YAPE')).body;
    expect(yape.meta.total).toBe(2);
    expect(yape.summary).toMatchObject({ count: 2, totalMinor: '2000' });
    const range = (await b.client.get('/seller/sales?from=2026-11-12&to=2026-11-20')).body;
    expect(range.data.map((s: { number: number }) => s.number).sort()).toEqual([2, 3]);
    expect((await b.client.get('/seller/sales?status=CANCELED')).body.meta.total).toBe(1);
    expect((await b.client.get('/seller/sales?pageSize=2&page=2')).body.data).toHaveLength(2);
  });

  it('cada negocio ve solo sus ventas, numera por separado y las líneas no se alteran en la base', async () => {
    const a = await business();
    const o = await business();
    const s = (await sale(a)).body;
    expect((await o.client.get('/seller/sales')).body.data).toHaveLength(0);
    expect((await o.client.get(`/seller/sales/${s.id}`)).status).toBe(404);
    expect((await o.client.post(`/seller/sales/${s.id}/cancel`, { reason: 'ajena' })).status).toBe(
      404,
    );
    expect((await sale(o)).body.number).toBe(1); // cada negocio empieza en 1
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "SaleItem" SET quantity = 99 WHERE "saleId" = '${s.id}'`,
      ),
    ).rejects.toThrow();
    await expect(
      ctx.prisma.$executeRawUnsafe(`DELETE FROM "SaleItem" WHERE "saleId" = '${s.id}'`),
    ).rejects.toThrow();
    // Las ventas directas no son pedidos de la plataforma.
    expect(await ctx.prisma.sellerOrder.count({ where: { merchantId: a.merchantId } })).toBe(0);
  });
});
