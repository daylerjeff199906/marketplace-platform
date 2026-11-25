import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  category = `Cat ${uniqueSlug('p')}`;
  await makeCategory(ops, category);
});
afterAll(async () => {
  await ctx.close();
});

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

/** Negocio con almacén y dos ofertas creadas por carga masiva (en borrador: el inventario no exige publicar). */
async function business() {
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
  const tag = uniqueSlug('t').slice(0, 8).toUpperCase();
  const csv = [
    'nombre;categoria;descripcion;sku;precio;variante;stock',
    `Harina ${tag};${category};Harina de trigo de primera calidad;HAR-${tag};5;;`,
    `Azúcar ${tag};${category};Azúcar rubia de caña seleccionada;AZU-${tag};4;;`,
  ].join('\r\n');
  const bulk = await client.post('/seller/bulk/products', { csv, dryRun: false });
  expect(bulk.body.ok).toBe(2);
  const listings = await ctx.prisma.listing.findMany({ where: { merchantId } });
  const l = (sku: string) => listings.find((x) => x.sellerSku === sku)!.id;
  return {
    client,
    merchantId,
    warehouseId: wh.body.id as string,
    harina: l(`HAR-${tag}`),
    azucar: l(`AZU-${tag}`),
  };
}

const onHand = async (listingId: string) =>
  (await ctx.prisma.inventoryBalance.aggregate({ where: { listingId }, _sum: { onHand: true } }))
    ._sum.onHand ?? 0;

describe('proveedores', () => {
  it('se crean, buscan y archivan; el teléfono se normaliza y el nombre no se repite', async () => {
    const { client } = await business();
    const s = await client.post('/seller/suppliers', {
      name: 'Molino Andino SAC',
      taxId: '20123456789',
      contactName: 'Luis Soto',
      phone: '+51 987 000 111',
      email: 'Ventas@Molino.pe',
    });
    expect(s.status).toBe(201);
    expect(s.body).toMatchObject({
      name: 'Molino Andino SAC',
      phone: '51987000111',
      email: 'ventas@molino.pe',
      archived: false,
      purchaseCount: 0,
      totalPurchasedMinor: '0',
    });
    expect((await client.post('/seller/suppliers', { name: 'Molino Andino SAC' })).status).toBe(
      409,
    );
    expect((await client.post('/seller/suppliers', { name: 'x' })).status).toBe(400);
    expect(
      (await client.post('/seller/suppliers', { name: 'Con correo malo', email: 'no-es' })).status,
    ).toBe(400);

    expect((await client.get('/seller/suppliers?q=20123456')).body.data).toHaveLength(1);
    expect((await client.get('/seller/suppliers?q=soto')).body.data).toHaveLength(1);
    expect((await client.get('/seller/suppliers?q=inexistente')).body.data).toHaveLength(0);

    const edited = await client.patch(`/seller/suppliers/${s.body.id}`, {
      notes: 'Paga a 30 días',
    });
    expect(edited.body.notes).toBe('Paga a 30 días');
    const archived = await client.patch(`/seller/suppliers/${s.body.id}`, { archived: true });
    expect(archived.body.archived).toBe(true);
    expect((await client.get('/seller/suppliers')).body.data).toHaveLength(0);
    expect((await client.get('/seller/suppliers?archived=true')).body.totals).toEqual({
      active: 0,
      archived: 1,
    });
  });

  it('cada negocio ve solo sus proveedores', async () => {
    const a = await business();
    const b = await business();
    const mine = (await a.client.post('/seller/suppliers', { name: 'Solo de A' })).body;
    expect((await b.client.get('/seller/suppliers')).body.data).toHaveLength(0);
    expect((await b.client.get(`/seller/suppliers/${mine.id}`)).status).toBe(404);
    expect((await b.client.patch(`/seller/suppliers/${mine.id}`, { name: 'Robado' })).status).toBe(
      404,
    );
    expect((await b.client.post('/seller/suppliers', { name: 'Solo de A' })).status).toBe(201);
    expect((await new TestClient(ctx.app, 'seller').get('/seller/suppliers')).status).toBe(401);
  });
});

describe('compras: recibir mercadería suma al inventario', () => {
  it('registra la compra, suma stock con movimiento y calcula el total y el acumulado del proveedor', async () => {
    const biz = await business();
    const sup = (await biz.client.post('/seller/suppliers', { name: 'Molino Andino' })).body;
    const res = await biz.client.post(
      '/seller/purchases',
      {
        supplierId: sup.id,
        reference: 'F001-1234',
        purchasedOn: '2026-11-20',
        notes: 'Entrega en almacén',
        items: [
          {
            listingId: biz.harina,
            warehouseId: biz.warehouseId,
            quantity: 10,
            unitCostMinor: '350',
          },
          {
            listingId: biz.azucar,
            warehouseId: biz.warehouseId,
            quantity: 4,
            unitCostMinor: '280',
          },
        ],
      },
      { 'idempotency-key': uniqueSlug('buy') },
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'RECEIVED',
      reference: 'F001-1234',
      purchasedOn: '2026-11-20',
      supplier: { id: sup.id, name: 'Molino Andino' },
      totalMinor: '4620', // 10 × 3,50 + 4 × 2,80
      itemCount: 2,
    });
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items[0]).toMatchObject({ warehouseName: 'Principal' });

    expect(await onHand(biz.harina)).toBe(10);
    expect(await onHand(biz.azucar)).toBe(4);
    const mov = await ctx.prisma.inventoryMovement.findMany({
      where: { merchantId: biz.merchantId, sourceId: res.body.id },
    });
    expect(mov).toHaveLength(2);
    expect(mov.every((m) => m.type === 'RECEIPT' && m.sourceType === 'PURCHASE')).toBe(true);

    const supplier = (await biz.client.get(`/seller/suppliers/${sup.id}`)).body;
    expect(supplier).toMatchObject({
      purchaseCount: 1,
      totalPurchasedMinor: '4620',
      lastPurchaseOn: '2026-11-20',
    });
    const list = await biz.client.get(`/seller/purchases?supplierId=${sup.id}`);
    expect(list.body.data).toHaveLength(1);
    expect((await biz.client.get(`/seller/purchases/${res.body.id}`)).body.items).toHaveLength(2);
  });

  it('reenviar la misma compra (misma clave) no duplica el stock', async () => {
    const biz = await business();
    const body = {
      purchasedOn: '2026-11-21',
      items: [
        { listingId: biz.harina, warehouseId: biz.warehouseId, quantity: 5, unitCostMinor: '300' },
      ],
    };
    const key = { 'idempotency-key': uniqueSlug('retry') };
    const first = await biz.client.post('/seller/purchases', body, key);
    const again = await biz.client.post('/seller/purchases', body, key);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    expect(await onHand(biz.harina)).toBe(5);
    expect(await ctx.prisma.purchase.count({ where: { merchantId: biz.merchantId } })).toBe(1);
  });

  it('valida la entrada y no confía en datos de otro comercio', async () => {
    const a = await business();
    const b = await business();
    const line = { warehouseId: a.warehouseId, quantity: 1, unitCostMinor: '100' };
    const post = (over: Record<string, unknown>) =>
      a.client.post('/seller/purchases', {
        purchasedOn: '2026-11-21',
        items: [{ listingId: a.harina, ...line }],
        ...over,
      });

    expect((await post({ items: [] })).status).toBe(400);
    expect((await post({ purchasedOn: '2026-13-40' })).status).toBe(400);
    expect((await post({ purchasedOn: '2999-01-01' })).status).toBe(400);
    expect((await post({ items: [{ listingId: a.harina, ...line, quantity: 0 }] })).status).toBe(
      400,
    );
    expect(
      (await post({ items: [{ listingId: a.harina, ...line, unitCostMinor: '-5' }] })).status,
    ).toBe(400);
    // Oferta de otro negocio, almacén de otro negocio y proveedor de otro negocio: 404 (sin revelar que existen).
    expect((await post({ items: [{ listingId: b.harina, ...line }] })).status).toBe(404);
    expect(
      (await post({ items: [{ listingId: a.harina, ...line, warehouseId: b.warehouseId }] }))
        .status,
    ).toBe(404);
    const foreign = (await b.client.post('/seller/suppliers', { name: 'Ajeno' })).body;
    expect((await post({ supplierId: foreign.id })).status).toBe(404);
    // Proveedor archivado tampoco recibe compras nuevas.
    const mine = (await a.client.post('/seller/suppliers', { name: 'Archivado' })).body;
    await a.client.patch(`/seller/suppliers/${mine.id}`, { archived: true });
    expect((await post({ supplierId: mine.id })).status).toBe(404);
    // Nada de lo rechazado dejó stock ni compras.
    expect(await onHand(a.harina)).toBe(0);
    expect(await ctx.prisma.purchase.count({ where: { merchantId: a.merchantId } })).toBe(0);
    // Un costo de cero (muestra) sí es válido.
    expect(
      (await post({ items: [{ listingId: a.harina, ...line, unitCostMinor: '0' }] })).status,
    ).toBe(201);
  });

  it('anular revierte el stock y deja la huella; no se anula dos veces ni si la mercadería ya salió', async () => {
    const biz = await business();
    const mk = async (qty: number) =>
      (
        await biz.client.post('/seller/purchases', {
          purchasedOn: '2026-11-21',
          items: [
            {
              listingId: biz.harina,
              warehouseId: biz.warehouseId,
              quantity: qty,
              unitCostMinor: '300',
            },
          ],
        })
      ).body;
    const p1 = await mk(10);
    expect(await onHand(biz.harina)).toBe(10);

    expect(
      (await biz.client.post(`/seller/purchases/${p1.id}/cancel`, { reason: 'x' })).status,
    ).toBe(400);
    const done = await biz.client.post(`/seller/purchases/${p1.id}/cancel`, {
      reason: 'Se registró por error',
    });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'CANCELED', cancelReason: 'Se registró por error' });
    expect(await onHand(biz.harina)).toBe(0);
    expect(
      (await biz.client.post(`/seller/purchases/${p1.id}/cancel`, { reason: 'otra vez' })).status,
    ).toBe(409);
    expect(await onHand(biz.harina)).toBe(0);
    // Las compras anuladas no suman al acumulado del proveedor ni se borran.
    expect((await biz.client.get('/seller/purchases?status=CANCELED')).body.data).toHaveLength(1);

    const p2 = await mk(10);
    // Parte de la mercadería ya salió (ajuste de -6): anular dejaría el stock negativo.
    expect(
      (
        await biz.client.post(
          '/seller/inventory/adjust',
          {
            listingId: biz.harina,
            warehouseId: biz.warehouseId,
            type: 'ADJUSTMENT',
            quantity: -6,
            reason: 'Venta de mostrador',
          },
          { 'idempotency-key': uniqueSlug('adj') },
        )
      ).status,
    ).toBe(200);
    const blocked = await biz.client.post(`/seller/purchases/${p2.id}/cancel`, {
      reason: 'Devolución al proveedor',
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('STOCK_INSUFFICIENT');
    expect(await onHand(biz.harina)).toBe(4);
    // La transacción se deshizo: la compra sigue vigente.
    expect((await biz.client.get(`/seller/purchases/${p2.id}`)).body.status).toBe('RECEIVED');
  });

  it('cada negocio ve solo sus compras y las líneas no se pueden alterar en la base', async () => {
    const a = await business();
    const b = await business();
    const p = (
      await a.client.post('/seller/purchases', {
        purchasedOn: '2026-11-21',
        items: [
          { listingId: a.harina, warehouseId: a.warehouseId, quantity: 3, unitCostMinor: '100' },
        ],
      })
    ).body;
    expect((await b.client.get('/seller/purchases')).body.data).toHaveLength(0);
    expect((await b.client.get(`/seller/purchases/${p.id}`)).status).toBe(404);
    expect(
      (await b.client.post(`/seller/purchases/${p.id}/cancel`, { reason: 'ajeno' })).status,
    ).toBe(404);
    expect((await a.client.get(`/seller/purchases/${p.id}`)).status).toBe(200);
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "PurchaseItem" SET quantity = 99 WHERE "purchaseId" = '${p.id}'`,
      ),
    ).rejects.toThrow();
    await expect(
      ctx.prisma.$executeRawUnsafe(`DELETE FROM "PurchaseItem" WHERE "purchaseId" = '${p.id}'`),
    ).rejects.toThrow();
  });
});
