import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ReservationsService } from '../src/modules/inventory/reservations.service.js';
import {
  TestClient,
  activeListing,
  addStock,
  adminClient,
  approvedProduct,
  approvedSeller,
  login,
  makeCategory,
  makeWarehouse,
  newCheckoutId,
  registerVerified,
  startTestApp,
  uniqueEmail,
  uniqueSlug,
  type Seller,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let categoryId: string;
let sellerA: Seller;
let sellerB: Seller;
let reservations: ReservationsService;

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  categoryId = await makeCategory(ops, 'Inventario');
  sellerA = await approvedSeller(ctx, ops, 'inv-a');
  sellerB = await approvedSeller(ctx, ops, 'inv-b');
  reservations = ctx.app.get(ReservationsService);
});
afterAll(async () => {
  await ctx.close();
});

/** Oferta ACTIVA del vendedor sobre una ficha nueva, sin stock cargado. */
async function freshListing(seller: Seller, name = `Item ${uniqueSlug('i')}`) {
  const item = await approvedProduct(ops, seller, categoryId, name);
  const { listingId } = await activeListing(ops, seller, item, { stock: 0 });
  return { item, listingId };
}

const balanceOf = (listingId: string, warehouseId: string) =>
  ctx.prisma.inventoryBalance.findUniqueOrThrow({
    where: { listingId_warehouseId: { listingId, warehouseId } },
  });

describe('almacenes', () => {
  it('crea, rechaza nombre repetido y ubigeo inválido; otro comercio no los toca', async () => {
    const id = await makeWarehouse(sellerA, 'Almacén Lima');
    const dup = await sellerA.client.post('/seller/warehouses', {
      name: 'Almacén Lima',
      ubigeo: '150101',
      addressLine: 'Calle 1 de prueba',
    });
    expect(dup.status).toBe(409);
    expect(
      (
        await sellerA.client.post('/seller/warehouses', {
          name: 'Otro',
          ubigeo: '12',
          addressLine: 'Calle 1 de prueba',
        })
      ).status,
    ).toBe(400);
    // mismo nombre en otro comercio: válido
    expect(await makeWarehouse(sellerB, 'Almacén Lima')).toBeTruthy();
    // B no ve ni edita el almacén de A
    expect(
      (await sellerB.client.patch(`/seller/warehouses/${id}`, { name: 'Hackeado' })).status,
    ).toBe(404);
    const list = await sellerB.client.get('/seller/warehouses');
    expect(list.body.map((w: { id: string }) => w.id)).not.toContain(id);
  });

  it('no se desactiva un almacén con unidades', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, wh, 4);
    const res = await sellerA.client.patch(`/seller/warehouses/${wh}`, { isActive: false });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IN_USE');
  });
});

describe('ajustes de stock y libro de movimientos', () => {
  it('el stock nunca es negativo y todo ajuste exige motivo', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, wh, 5);

    const tooMuch = await sellerA.client.post('/seller/inventory/adjust', {
      listingId,
      warehouseId: wh,
      type: 'ADJUSTMENT',
      quantity: -6,
      reason: 'Conteo físico',
    });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('STOCK_INSUFFICIENT');
    expect((await balanceOf(listingId, wh)).onHand).toBe(5);

    const noReason = await sellerA.client.post('/seller/inventory/adjust', {
      listingId,
      warehouseId: wh,
      type: 'ADJUSTMENT',
      quantity: -1,
    });
    expect(noReason.status).toBe(400);
    const zero = await sellerA.client.post('/seller/inventory/adjust', {
      listingId,
      warehouseId: wh,
      type: 'RECEIPT',
      quantity: 0,
    });
    expect(zero.status).toBe(400);
    const negativeReceipt = await sellerA.client.post('/seller/inventory/adjust', {
      listingId,
      warehouseId: wh,
      type: 'RECEIPT',
      quantity: -2,
    });
    expect(negativeReceipt.status).toBe(400);
    // decimales no son cantidades válidas
    const decimal = await sellerA.client.post('/seller/inventory/adjust', {
      listingId,
      warehouseId: wh,
      type: 'RECEIPT',
      quantity: 1.5,
    });
    expect(decimal.status).toBe(400);
  });

  it('un reintento con la misma Idempotency-Key no duplica el movimiento', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    const key = uniqueSlug('retry');
    const body = { listingId, warehouseId: wh, type: 'RECEIPT', quantity: 7 };
    const first = await sellerA.client.post('/seller/inventory/adjust', body, {
      'idempotency-key': key,
    });
    const second = await sellerA.client.post('/seller/inventory/adjust', body, {
      'idempotency-key': key,
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.onHand).toBe(7);
    expect((await balanceOf(listingId, wh)).onHand).toBe(7);
    expect(
      await ctx.prisma.inventoryMovement.count({ where: { listingId, warehouseId: wh } }),
    ).toBe(1);
  });

  it('el saldo siempre coincide con el libro: suma de movimientos == onHand == último onHandAfter', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, wh, 10);
    await sellerA.client.post('/seller/inventory/adjust', {
      listingId,
      warehouseId: wh,
      type: 'ADJUSTMENT',
      quantity: -3,
      reason: 'Merma',
    });
    await sellerA.client.post('/seller/inventory/adjust', {
      listingId,
      warehouseId: wh,
      type: 'RECEIPT',
      quantity: 5,
    });
    // 20 ajustes concurrentes: ninguno se pierde (las filas se bloquean)
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        sellerA.client.post(
          '/seller/inventory/adjust',
          { listingId, warehouseId: wh, type: 'RECEIPT', quantity: 1 },
          { 'idempotency-key': `c-${listingId}-${i}` },
        ),
      ),
    );
    const movements = await ctx.prisma.inventoryMovement.findMany({
      where: { listingId, warehouseId: wh },
      orderBy: { id: 'asc' },
    });
    const sum = movements.reduce((s, m) => s + m.quantity, 0);
    const balance = await balanceOf(listingId, wh);
    expect(balance.onHand).toBe(10 - 3 + 5 + 20);
    expect(sum).toBe(balance.onHand);
    expect(movements.at(-1)!.onHandAfter).toBe(balance.onHand);
    // cadena continua: cada onHandAfter = anterior + quantity
    let running = 0;
    for (const m of movements) {
      running += m.quantity;
      expect(m.onHandAfter).toBe(running);
    }
  });

  it('el libro es inmutable en la BD y los saldos/almacenes cruzados se rechazan', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, wh, 2);
    await expect(
      ctx.prisma.$executeRawUnsafe('UPDATE "InventoryMovement" SET quantity = 99'),
    ).rejects.toThrow(/append-only/);
    await expect(ctx.prisma.$executeRawUnsafe('DELETE FROM "InventoryMovement"')).rejects.toThrow(
      /append-only/,
    );
    // CHECK: no se puede reservar más de lo que hay físicamente
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "InventoryBalance" SET reserved = "onHand" + 1 WHERE "listingId" = '${listingId}'`,
      ),
    ).rejects.toThrow(/nonnegative|check/i);
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "InventoryBalance" SET "onHand" = -1 WHERE "listingId" = '${listingId}'`,
      ),
    ).rejects.toThrow(/nonnegative|check/i);
    // una oferta de A con un almacén de B es imposible incluso saltándose la API
    const whB = await makeWarehouse(sellerB, uniqueSlug('Alm'));
    await expect(
      ctx.prisma.inventoryBalance.create({ data: { listingId, warehouseId: whB, onHand: 1 } }),
    ).rejects.toThrow(/mismo comercio|check/i);
  });
});

describe('aislamiento entre comercios y roles', () => {
  it('el vendedor B no puede ajustar, transferir ni ver el inventario de A', async () => {
    const whA = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const whB = await makeWarehouse(sellerB, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, whA, 5);
    const listingB = (await freshListing(sellerB)).listingId;

    // oferta ajena (con almacén propio)
    expect(
      (
        await sellerB.client.post('/seller/inventory/adjust', {
          listingId,
          warehouseId: whB,
          type: 'RECEIPT',
          quantity: 5,
        })
      ).status,
    ).toBe(404);
    // almacén ajeno (con oferta propia)
    expect(
      (
        await sellerB.client.post('/seller/inventory/adjust', {
          listingId: listingB,
          warehouseId: whA,
          type: 'RECEIPT',
          quantity: 5,
        })
      ).status,
    ).toBe(404);
    // transferencia sobre oferta ajena
    expect(
      (
        await sellerB.client.post('/seller/inventory/transfer', {
          listingId,
          fromWarehouseId: whA,
          toWarehouseId: whB,
          quantity: 1,
        })
      ).status,
    ).toBe(404);
    expect((await balanceOf(listingId, whA)).onHand).toBe(5);

    const mine = await sellerB.client.get('/seller/inventory');
    expect(mine.body.data.every((r: { listingId: string }) => r.listingId !== listingId)).toBe(
      true,
    );
    const moves = await sellerB.client.get('/seller/inventory/movements');
    expect(moves.body.data.every((m: { sellerSku: string }) => m.sellerSku !== undefined)).toBe(
      true,
    );
    const leak = await sellerB.client.get(`/seller/inventory/movements?listingId=${listingId}`);
    expect(leak.body.data).toHaveLength(0);
  });

  it('el personal (STAFF) opera stock pero no crea almacenes, fichas ni ofertas', async () => {
    const email = uniqueEmail('staff');
    const userId = await registerVerified(ctx, email, 'SELLER');
    await ctx.prisma.merchantMember.create({
      data: { merchantId: sellerA.merchantId, userId, role: 'STAFF' },
    });
    const staff = await login(ctx, email, 'SELLER');
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);

    expect(
      (
        await staff.post('/seller/inventory/adjust', {
          listingId,
          warehouseId: wh,
          type: 'RECEIPT',
          quantity: 3,
        })
      ).status,
    ).toBe(200);
    expect((await staff.get('/seller/listings')).status).toBe(200);
    expect(
      (
        await staff.post('/seller/warehouses', {
          name: 'X',
          ubigeo: '150101',
          addressLine: 'Calle 1 prueba',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await staff.post('/seller/products', {
          name: 'Nope',
          description: 'Descripción larga de prueba',
          categoryId,
          brandId: null,
        })
      ).status,
    ).toBe(403);
    expect((await staff.post(`/seller/listings/${listingId}/pause`)).status).toBe(403);
  });
});

describe('transferencias entre almacenes', () => {
  it('mueve solo lo disponible, deja dos movimientos enlazados y respeta lo reservado', async () => {
    const w1 = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const w2 = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, w1, 10);

    // 4 reservadas en w1 -> solo 6 transferibles
    await reservations.reserve({
      checkoutId: await newCheckoutId(ctx),
      items: [{ listingId, quantity: 4 }],
    });
    const over = await sellerA.client.post('/seller/inventory/transfer', {
      listingId,
      fromWarehouseId: w1,
      toWarehouseId: w2,
      quantity: 7,
    });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('STOCK_INSUFFICIENT');
    expect(
      (
        await sellerA.client.post('/seller/inventory/transfer', {
          listingId,
          fromWarehouseId: w1,
          toWarehouseId: w1,
          quantity: 1,
        })
      ).status,
    ).toBe(400);

    const ok = await sellerA.client.post('/seller/inventory/transfer', {
      listingId,
      fromWarehouseId: w1,
      toWarehouseId: w2,
      quantity: 6,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.from).toMatchObject({ onHand: 4, reserved: 4, available: 0 });
    expect(ok.body.to).toMatchObject({ onHand: 6, reserved: 0, available: 6 });
    const pair = await ctx.prisma.inventoryMovement.findMany({
      where: { listingId, type: { in: ['TRANSFER_OUT', 'TRANSFER_IN'] } },
    });
    expect(pair).toHaveLength(2);
    expect(pair[0]!.sourceId).toBe(pair[1]!.sourceId);
    expect(pair.reduce((s, m) => s + m.quantity, 0)).toBe(0);
  });

  it('no permite bajar el stock físico por debajo de lo reservado', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, wh, 5);
    await reservations.reserve({
      checkoutId: await newCheckoutId(ctx),
      items: [{ listingId, quantity: 3 }],
    });
    const res = await sellerA.client.post('/seller/inventory/adjust', {
      listingId,
      warehouseId: wh,
      type: 'ADJUSTMENT',
      quantity: -3,
      reason: 'Conteo',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('STOCK_INSUFFICIENT');
    expect(
      (
        await sellerA.client.post('/seller/inventory/adjust', {
          listingId,
          warehouseId: wh,
          type: 'ADJUSTMENT',
          quantity: -2,
          reason: 'Conteo',
        })
      ).status,
    ).toBe(200);
  });
});

describe('reservas transaccionales', () => {
  it('dos o más compras simultáneas de la última unidad -> exactamente UNA reserva', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, wh, 1);

    const results = await Promise.allSettled(
      Array.from({ length: 12 }, async () =>
        reservations.reserve({
          checkoutId: await newCheckoutId(ctx),
          items: [{ listingId, quantity: 1 }],
        }),
      ),
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(11);
    for (const f of failed) expect((f.reason as { code?: string }).code).toBe('STOCK_INSUFFICIENT');
    const balance = await balanceOf(listingId, wh);
    expect(balance).toMatchObject({ onHand: 1, reserved: 1 });
    expect(
      await ctx.prisma.inventoryReservation.count({ where: { listingId, status: 'ACTIVE' } }),
    ).toBe(1);
  });

  it('con stock para N, N reservas concurrentes de 1 unidad tienen éxito y el resto falla (sin oversell)', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, wh, 5);
    const results = await Promise.allSettled(
      Array.from({ length: 15 }, async () =>
        reservations.reserve({
          checkoutId: await newCheckoutId(ctx),
          items: [{ listingId, quantity: 1 }],
        }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
    const balance = await balanceOf(listingId, wh);
    expect(balance.reserved).toBe(5);
    expect(balance.reserved).toBeLessThanOrEqual(balance.onHand);
  });

  it('es idempotente por checkout y todo-o-nada entre varias ofertas', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const a = (await freshListing(sellerA)).listingId;
    const b = (await freshListing(sellerA)).listingId;
    await addStock(sellerA, a, wh, 5);
    await addStock(sellerA, b, wh, 1);

    const checkoutId = await newCheckoutId(ctx);
    const first = await reservations.reserve({
      checkoutId,
      items: [{ listingId: a, quantity: 2 }],
    });
    const again = await reservations.reserve({
      checkoutId,
      items: [{ listingId: a, quantity: 2 }],
    });
    expect(again.map((r) => r.id)).toEqual(first.map((r) => r.id));
    expect((await balanceOf(a, wh)).reserved).toBe(2); // no se reservó dos veces

    // 'a' alcanza pero 'b' no: no queda NINGUNA reserva parcial
    const partial = await newCheckoutId(ctx);
    await expect(
      reservations.reserve({
        checkoutId: partial,
        items: [
          { listingId: a, quantity: 1 },
          { listingId: b, quantity: 2 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'STOCK_INSUFFICIENT' });
    expect(await ctx.prisma.inventoryReservation.count({ where: { checkoutId: partial } })).toBe(0);
    expect((await balanceOf(a, wh)).reserved).toBe(2);
  });

  it('reparte entre almacenes cuando uno solo no alcanza', async () => {
    const w1 = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const w2 = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, w1, 3);
    await addStock(sellerA, listingId, w2, 4);
    const rows = await reservations.reserve({
      checkoutId: await newCheckoutId(ctx),
      items: [{ listingId, quantity: 6 }],
    });
    expect(rows.reduce((s, r) => s + r.quantity, 0)).toBe(6);
    expect(rows.length).toBe(2);
    expect(
      (await balanceOf(listingId, w1)).reserved + (await balanceOf(listingId, w2)).reserved,
    ).toBe(6);
  });

  it('liberar devuelve el stock una sola vez; consumir baja onHand y reserved y asienta una venta', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, wh, 10);

    const released = await newCheckoutId(ctx);
    await reservations.reserve({ checkoutId: released, items: [{ listingId, quantity: 4 }] });
    expect(await reservations.release(released)).toBe(1);
    expect(await reservations.release(released)).toBe(0); // idempotente
    expect(await balanceOf(listingId, wh)).toMatchObject({ onHand: 10, reserved: 0 });

    const paid = await newCheckoutId(ctx);
    await reservations.reserve({ checkoutId: paid, items: [{ listingId, quantity: 3 }] });
    expect(await reservations.consume(paid)).toEqual({ consumed: 1, notActive: 0 });
    expect(await reservations.consume(paid)).toEqual({ consumed: 0, notActive: 0 }); // una sola vez
    expect(await balanceOf(listingId, wh)).toMatchObject({ onHand: 7, reserved: 0 });
    const sale = await ctx.prisma.inventoryMovement.findFirstOrThrow({
      where: { listingId, type: 'SALE' },
    });
    expect(sale).toMatchObject({ quantity: -3, onHandAfter: 7, sourceId: paid });
    // el libro sigue cuadrando
    const sum = await ctx.prisma.inventoryMovement.aggregate({
      where: { listingId },
      _sum: { quantity: true },
    });
    expect(sum._sum.quantity).toBe(7);

    // un pago tardío sobre una reserva ya expirada NO descuenta stock: se reporta para conciliación
    const late = await newCheckoutId(ctx);
    await reservations.reserve({
      checkoutId: late,
      items: [{ listingId, quantity: 2 }],
      ttlSeconds: 1,
    });
    await ctx.prisma.inventoryReservation.updateMany({
      where: { checkoutId: late },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await reservations.expireDue()).released).toBeGreaterThanOrEqual(1);
    expect(await reservations.consume(late)).toEqual({ consumed: 0, notActive: 1 });
    expect(await balanceOf(listingId, wh)).toMatchObject({ onHand: 7, reserved: 0 });
  });

  it('expireDue respeta la verificación de pago previa a liberar', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerA);
    await addStock(sellerA, listingId, wh, 3);
    const checkoutId = await newCheckoutId(ctx);
    await reservations.reserve({ checkoutId, items: [{ listingId, quantity: 2 }] });
    await ctx.prisma.inventoryReservation.updateMany({
      where: { checkoutId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    // el pago está en curso: NO se libera
    const held = await reservations.expireDue(new Date(), async (id) => id !== checkoutId);
    expect(held.released).toBe(0);
    expect((await balanceOf(listingId, wh)).reserved).toBe(2);
    expect((await reservations.expireDue()).released).toBe(1);
    expect((await balanceOf(listingId, wh)).reserved).toBe(0);
  });

  it('no reserva ofertas que dejaron de ser comprables (pausada/comercio suspendido)', async () => {
    const wh = await makeWarehouse(sellerB, uniqueSlug('Alm'));
    const { listingId } = await freshListing(sellerB);
    await addStock(sellerB, listingId, wh, 5);
    await sellerB.client.post(`/seller/listings/${listingId}/pause`);
    await expect(
      reservations.reserve({
        checkoutId: await newCheckoutId(ctx),
        items: [{ listingId, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await sellerB.client.post(`/seller/listings/${listingId}/resume`);
    await ops.post(`/admin/merchants/${sellerB.merchantId}/suspend`, {
      reason: 'Prueba de reserva',
    });
    await expect(
      reservations.reserve({
        checkoutId: await newCheckoutId(ctx),
        items: [{ listingId, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await ops.post(`/admin/merchants/${sellerB.merchantId}/reactivate`, {
      reason: 'Fin de prueba',
    });
  });
});

describe('listados de inventario', () => {
  it('filtra stock bajo y por texto; pagina en servidor', async () => {
    const wh = await makeWarehouse(sellerA, uniqueSlug('Alm'));
    const low = await freshListing(sellerA, `Poco stock ${uniqueSlug('l')}`);
    const plenty = await freshListing(sellerA, `Mucho stock ${uniqueSlug('m')}`);
    await addStock(sellerA, low.listingId, wh, 2);
    await addStock(sellerA, plenty.listingId, wh, 50);
    const lowRows = await sellerA.client.get(`/seller/inventory?warehouseId=${wh}&lowStock=true`);
    expect(lowRows.body.data.map((r: { listingId: string }) => r.listingId)).toEqual([
      low.listingId,
    ]);
    expect(lowRows.body.data[0]).toMatchObject({ onHand: 2, available: 2, lowStock: true });
    const paged = await sellerA.client.get(`/seller/inventory?warehouseId=${wh}&pageSize=1&page=2`);
    expect(paged.body.meta).toMatchObject({ total: 2, totalPages: 2, page: 2 });
    const byText = await sellerA.client.get(`/seller/inventory?q=mucho`);
    expect(byText.body.data.length).toBeGreaterThan(0);
    expect(
      byText.body.data.every((r: { productName: string }) => /mucho/i.test(r.productName)),
    ).toBe(true);
  });

  it('un listado vacío responde 200 con meta coherente', async () => {
    const fresh = await approvedSeller(ctx, ops, uniqueSlug('vacio'));
    const res = await fresh.client.get('/seller/inventory');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ data: [], meta: { total: 0, totalPages: 1 } });
  });
});
