import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expireDueCheckouts } from '@marketplace/database';
import { includedIgvMinor } from '@marketplace/contracts';
import {
  ADDRESS_CUSCO,
  ADDRESS_LIMA,
  PASSWORD,
  TestClient,
  activeListing,
  addToCart,
  adminClient,
  approvedProduct,
  approvedSeller,
  login,
  makeAddress,
  makeCategory,
  markOrderPaid,
  placeCheckout,
  quickBuyer,
  registerVerified,
  setShippingRate,
  startTestApp,
  uniqueEmail,
  uniqueSlug,
  type Buyer,
  type Seller,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let categoryId: string;
let sellerA: Seller;
let sellerB: Seller;

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  categoryId = await makeCategory(ops, 'Pedidos');
  sellerA = await approvedSeller(ctx, ops, 'ped-a');
  sellerB = await approvedSeller(ctx, ops, 'ped-b');
  // A: Lima S/ 15; resto del país S/ 30 y gratis desde S/ 500. B: solo despacha a Lima (S/ 10).
  await setShippingRate(sellerA, '15', '1500');
  await setShippingRate(sellerA, '*', '3000', '50000');
  await setShippingRate(sellerB, '15', '1000');
});
afterAll(async () => {
  await ctx.close();
});

/** Oferta ACTIVA nueva con stock propio (cada prueba trabaja con su stock para no interferir). */
async function freshItem(
  seller: Seller,
  priceMinor: string,
  stock: number,
  name = `Item ${uniqueSlug('p')}`,
) {
  const item = await approvedProduct(ops, seller, categoryId, name);
  const { listingId, warehouseId } = await activeListing(ops, seller, item, { priceMinor, stock });
  return { ...item, listingId, warehouseId, name };
}

const balanceOf = (listingId: string, warehouseId: string) =>
  ctx.prisma.inventoryBalance.findUniqueOrThrow({
    where: { listingId_warehouseId: { listingId, warehouseId } },
  });

async function setupTwoMerchantCart(buyer: Buyer, qtyA = 2, qtyB = 1) {
  const a = await freshItem(sellerA, '10000', 20);
  const b = await freshItem(sellerB, '5000', 20);
  await addToCart(buyer, a.listingId, qtyA);
  await addToCart(buyer, b.listingId, qtyB);
  return { a, b };
}

describe('direcciones de entrega (Perú)', () => {
  it('valida ubigeo y departamento, gestiona la predeterminada y aísla por usuario', async () => {
    const u1 = await quickBuyer(ctx, 'dir1');
    const u2 = await quickBuyer(ctx, 'dir2');
    const bad = await u1.client.post('/me/addresses', { ...ADDRESS_LIMA, ubigeo: '990101' });
    expect(bad.status).toBe(400); // departamento 99 no existe
    expect((await u1.client.post('/me/addresses', { ...ADDRESS_LIMA, ubigeo: '15' })).status).toBe(
      400,
    );
    expect((await u1.client.post('/me/addresses', { ...ADDRESS_LIMA, phone: 'abc' })).status).toBe(
      400,
    );

    const first = await makeAddress(u1);
    const second = await u1.client.post('/me/addresses', { ...ADDRESS_CUSCO, isDefault: true });
    expect(second.body).toMatchObject({ isDefault: true, department: 'Cusco' });
    const list = await u1.client.get('/me/addresses');
    expect(list.body.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);
    expect(list.body.find((a: { id: string }) => a.id === first).isDefault).toBe(false);

    // editar solo un campo no pisa el resto (los PATCH no heredan defaults)
    const patched = await u1.client.patch(`/me/addresses/${second.body.id}`, {
      addressLine: 'Calle Nueva 99, Cusco',
    });
    expect(patched.body).toMatchObject({
      addressLine: 'Calle Nueva 99, Cusco',
      isDefault: true,
      reference: ADDRESS_CUSCO.reference,
    });

    // otro usuario no ve ni toca direcciones ajenas
    expect(
      (await u2.client.patch(`/me/addresses/${first}`, { addressLine: 'Robada 123' })).status,
    ).toBe(404);
    expect((await u2.client.delete(`/me/addresses/${first}`)).status).toBe(404);
    expect((await u2.client.get('/me/addresses')).body).toEqual([]);

    expect((await u1.client.delete(`/me/addresses/${first}`)).status).toBe(204);
    expect((await u1.client.get('/me/addresses')).body).toHaveLength(1);
  });

  it('máximo 10 direcciones', async () => {
    const u = await quickBuyer(ctx, 'dirmax');
    for (let i = 0; i < 10; i++)
      await makeAddress(u, { ...ADDRESS_LIMA, addressLine: `Calle ${i + 1} número 100` });
    expect((await u.client.post('/me/addresses', ADDRESS_LIMA)).status).toBe(400);
  });
});

describe('carrito', () => {
  it('suma cantidades, agrupa por comercio y toma el precio SIEMPRE del servidor', async () => {
    const buyer = await quickBuyer(ctx, 'cart');
    const a = await freshItem(sellerA, '10000', 20);
    const b = await freshItem(sellerB, '5000', 20);
    // el cliente intenta imponer un precio: el campo se ignora
    const first = await buyer.client.post('/cart/items', {
      listingId: a.listingId,
      quantity: 1,
      unitPriceMinor: '1',
      priceMinor: '1',
    });
    expect(first.status).toBe(201);
    await buyer.client.post('/cart/items', { listingId: a.listingId, quantity: 2 });
    const cart = (await addToCart(buyer, b.listingId, 1)) as {
      groups: {
        merchant: { name: string };
        subtotalMinor: string;
        lines: { quantity: number; unitPriceMinor: string }[];
      }[];
      subtotalMinor: string;
      itemCount: number;
    };
    expect(cart.groups).toHaveLength(2);
    const ga = cart.groups.find((g) => g.lines[0]!.unitPriceMinor === '10000')!;
    expect(ga.lines[0]!.quantity).toBe(3);
    expect(ga.subtotalMinor).toBe('30000');
    expect(cart.subtotalMinor).toBe('35000');
    expect(cart.itemCount).toBe(4);
    expect((await buyer.client.get('/cart/summary')).body).toEqual({ itemCount: 4 });
  });

  it('respeta stock disponible, el máximo por línea y rechaza ofertas no comprables', async () => {
    const buyer = await quickBuyer(ctx, 'cartlim');
    const few = await freshItem(sellerA, '2000', 3);
    const over = await buyer.client.post('/cart/items', { listingId: few.listingId, quantity: 4 });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('STOCK_INSUFFICIENT');
    expect(
      (await buyer.client.post('/cart/items', { listingId: few.listingId, quantity: 21 })).status,
    ).toBe(400);
    expect(
      (await buyer.client.post('/cart/items', { listingId: few.listingId, quantity: 0 })).status,
    ).toBe(400);
    expect(
      (await buyer.client.post('/cart/items', { listingId: few.listingId, quantity: 1.5 })).status,
    ).toBe(400);
    await addToCart(buyer, few.listingId, 3);
    // sumar más allá del stock también falla
    expect(
      (await buyer.client.post('/cart/items', { listingId: few.listingId, quantity: 1 })).status,
    ).toBe(409);

    // oferta pausada: no se puede agregar (404, como si no existiera)
    const paused = await freshItem(sellerA, '2000', 5);
    await sellerA.client.post(`/seller/listings/${paused.listingId}/pause`);
    expect(
      (await buyer.client.post('/cart/items', { listingId: paused.listingId, quantity: 1 })).status,
    ).toBe(404);
    // sin sesión no hay carrito
    expect((await new TestClient(ctx.app, 'storefront').get('/cart')).status).toBe(401);
  });

  it('un comprador no puede ver ni modificar el carrito de otro', async () => {
    const u1 = await quickBuyer(ctx, 'c1');
    const u2 = await quickBuyer(ctx, 'c2');
    const item = await freshItem(sellerA, '1000', 5);
    const cart = await addToCart(u1, item.listingId, 1);
    const lineId = cart.groups[0].lines[0].id as string;
    expect((await u2.client.patch(`/cart/items/${lineId}`, { quantity: 2 })).status).toBe(404);
    expect((await u2.client.delete(`/cart/items/${lineId}`)).status).toBe(404);
    expect((await u2.client.get('/cart')).body.groups).toEqual([]);
    // el dueño sí puede cambiar y quitar
    expect((await u1.client.patch(`/cart/items/${lineId}`, { quantity: 3 })).body.itemCount).toBe(
      3,
    );
    expect((await u1.client.delete(`/cart/items/${lineId}`)).body.itemCount).toBe(0);
  });

  it('un artículo que se agota o se pausa se marca como no disponible en el carrito', async () => {
    const buyer = await quickBuyer(ctx, 'cartstale');
    const item = await freshItem(sellerA, '3000', 4);
    await addToCart(buyer, item.listingId, 2);
    await sellerA.client.post('/seller/inventory/adjust', {
      listingId: item.listingId,
      warehouseId: item.warehouseId,
      type: 'ADJUSTMENT',
      quantity: -4,
      reason: 'Agotado',
    });
    const cart = (await buyer.client.get('/cart')).body;
    expect(cart.hasUnavailable).toBe(true);
    expect(cart.groups[0].lines[0].unavailableReason).toBe('Sin stock');
    expect(cart.subtotalMinor).toBe('0'); // no se suma lo que no se puede comprar
  });
});

describe('cotización', () => {
  it('desglosa por vendedor: subtotal, envío, IGV contenido y total (BigInt exacto)', async () => {
    const buyer = await quickBuyer(ctx, 'quote');
    await setupTwoMerchantCart(buyer, 2, 1);
    const addressId = await makeAddress(buyer);
    const res = await buyer.client.post('/checkouts/quote', { addressId });
    expect(res.status).toBe(200);
    const q = res.body;
    expect(q.problems).toEqual([]);
    expect(q.groups).toHaveLength(2);
    const ga = q.groups.find((g: { subtotalMinor: string }) => g.subtotalMinor === '20000');
    const gb = q.groups.find((g: { subtotalMinor: string }) => g.subtotalMinor === '5000');
    expect(ga).toMatchObject({
      shippingMinor: '1500',
      totalMinor: '21500',
      taxMinor: includedIgvMinor(21500n).toString(),
    });
    expect(gb).toMatchObject({
      shippingMinor: '1000',
      totalMinor: '6000',
      taxMinor: includedIgvMinor(6000n).toString(),
    });
    expect(q).toMatchObject({ subtotalMinor: '25000', shippingMinor: '2500', totalMinor: '27500' });
  });

  it('IGV contenido: redondeo half-up exacto y sin floats', () => {
    expect(includedIgvMinor(11800n)).toBe(1800n); // 118,00 -> 18,00
    expect(includedIgvMinor(100n)).toBe(15n); // 100*18/118 = 15,25 -> 15
    expect(includedIgvMinor(21500n)).toBe(3280n); // 3279,66 -> 3280
    expect(includedIgvMinor(0n)).toBe(0n);
    expect(includedIgvMinor(1n)).toBe(0n);
  });

  it('un comercio sin cobertura de envío se informa como problema y no entra en el total', async () => {
    const buyer = await quickBuyer(ctx, 'quotecusco');
    await setupTwoMerchantCart(buyer, 2, 1);
    const addressId = await makeAddress(buyer, ADDRESS_CUSCO);
    const q = (await buyer.client.post('/checkouts/quote', { addressId })).body;
    expect(q.problems.map((p: { message: string }) => p.message).join('|')).toMatch(
      /no despacha a Cusco/,
    );
    expect(q.groups).toHaveLength(1);
    expect(q.groups[0]).toMatchObject({ shippingMinor: '3000', totalMinor: '23000' });
    // y no se puede confirmar
    const res = await placeCheckout(buyer, addressId);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CHECKOUT_PROBLEMS');
  });

  it('envío gratis sobre el umbral configurado por el vendedor', async () => {
    const buyer = await quickBuyer(ctx, 'quotefree');
    const item = await freshItem(sellerA, '10000', 20);
    await addToCart(buyer, item.listingId, 5); // S/ 500,00 = umbral
    const addressId = await makeAddress(buyer, ADDRESS_CUSCO);
    const q = (await buyer.client.post('/checkouts/quote', { addressId })).body;
    expect(q.groups[0]).toMatchObject({
      subtotalMinor: '50000',
      shippingMinor: '0',
      totalMinor: '50000',
    });
  });

  it('no cotiza con una dirección ajena', async () => {
    const u1 = await quickBuyer(ctx, 'qa1');
    const u2 = await quickBuyer(ctx, 'qa2');
    const addr = await makeAddress(u1);
    expect((await u2.client.post('/checkouts/quote', { addressId: addr })).status).toBe(404);
  });
});

describe('crear checkout multivendedor', () => {
  it('un carrito con dos comercios crea dos pedidos, reservas separadas y totales correctos', async () => {
    const buyer = await quickBuyer(ctx, 'two');
    const { a, b } = await setupTwoMerchantCart(buyer, 2, 1);
    const addressId = await makeAddress(buyer);
    const res = await placeCheckout(buyer, addressId, { expectedTotalMinor: '27500' });
    expect(res.status).toBe(201);
    const co = res.body;
    expect(co).toMatchObject({
      status: 'PAYMENT_PENDING',
      subtotalMinor: '25000',
      shippingMinor: '2500',
      totalMinor: '27500',
    });
    expect(co.orders).toHaveLength(2);
    expect(new Set(co.orders.map((o: { merchant: { id: string } }) => o.merchant.id)).size).toBe(2);
    for (const o of co.orders) {
      expect(o.status).toBe('PENDING_PAYMENT');
      expect(BigInt(o.subtotalMinor) + BigInt(o.shippingMinor)).toBe(BigInt(o.totalMinor));
      expect(o.events).toHaveLength(1);
      expect(o.expiresAt).toBeTruthy();
    }
    expect(
      co.orders.reduce((s: bigint, o: { totalMinor: string }) => s + BigInt(o.totalMinor), 0n),
    ).toBe(27500n);

    // reservas separadas por oferta (stock reservado, no consumido)
    expect(await balanceOf(a.listingId, a.warehouseId)).toMatchObject({ onHand: 20, reserved: 2 });
    expect(await balanceOf(b.listingId, b.warehouseId)).toMatchObject({ onHand: 20, reserved: 1 });
    const reservations = await ctx.prisma.inventoryReservation.findMany({
      where: { checkoutId: co.id },
    });
    expect(reservations).toHaveLength(2);
    expect(reservations.every((r) => r.status === 'ACTIVE' && r.expiresAt > new Date())).toBe(true);

    // el carrito queda convertido y el siguiente está vacío
    expect((await buyer.client.get('/cart')).body.groups).toEqual([]);
    // cada pedido pertenece a UN solo comercio: el vendedor A solo ve el suyo
    const ordersA = await sellerA.client.get('/seller/orders?status=PENDING_PAYMENT');
    const mine = ordersA.body.data.find((o: { id: string }) =>
      co.orders.some((x: { id: string }) => x.id === o.id),
    );
    expect(mine).toBeTruthy();
    expect(mine.department).toBe('Lima');
  });

  it('es idempotente con la misma Idempotency-Key y exige la cabecera', async () => {
    const buyer = await quickBuyer(ctx, 'idem');
    const item = await freshItem(sellerA, '4000', 10);
    await addToCart(buyer, item.listingId, 2);
    const addressId = await makeAddress(buyer);
    const noKey = await buyer.client.post('/checkouts', { addressId });
    expect(noKey.status).toBe(400);
    const key = uniqueSlug('idem-key') + '-0000';
    const first = await placeCheckout(buyer, addressId, { key });
    const second = await placeCheckout(buyer, addressId, { key });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).toBe(first.body.id);
    expect(await ctx.prisma.checkout.count({ where: { buyerId: buyer.userId } })).toBe(1);
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(2); // no se reservó dos veces
    // reintento concurrente: un único checkout
    const buyer2 = await quickBuyer(ctx, 'idem2');
    await addToCart(buyer2, item.listingId, 1);
    const addr2 = await makeAddress(buyer2);
    const k2 = uniqueSlug('idem-conc') + '-0000';
    const results = await Promise.all(
      Array.from({ length: 6 }, () => placeCheckout(buyer2, addr2, { key: k2 })),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await ctx.prisma.checkout.count({ where: { buyerId: buyer2.userId } })).toBe(1);
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(3);
  });

  it('el total esperado detecta cambios de precio y NO reserva nada', async () => {
    const buyer = await quickBuyer(ctx, 'price');
    const item = await freshItem(sellerA, '10000', 10);
    await addToCart(buyer, item.listingId, 1);
    const addressId = await makeAddress(buyer);
    const quote = (await buyer.client.post('/checkouts/quote', { addressId })).body;
    // el vendedor sube el precio después de la cotización
    const listing = (await sellerA.client.get(`/seller/listings/${item.listingId}`)).body;
    await sellerA.client.patch(`/seller/listings/${item.listingId}`, {
      priceMinor: '12000',
      version: listing.version,
    });
    const res = await placeCheckout(buyer, addressId, { expectedTotalMinor: quote.totalMinor });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PRICE_CHANGED');
    expect(res.body.error.details.quote.totalMinor).toBe('13500'); // 12000 + 1500
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(0);
    expect(await ctx.prisma.checkout.count({ where: { buyerId: buyer.userId } })).toBe(0);
    // confirmando el nuevo total sí se crea, con el precio vigente
    const ok = await placeCheckout(buyer, addressId, { expectedTotalMinor: '13500' });
    expect(ok.status).toBe(201);
    expect(ok.body.orders[0].items[0].unitPriceMinor).toBe('12000');
  });

  it('el cliente no puede imponer precios ni importes: los campos extra se ignoran', async () => {
    const buyer = await quickBuyer(ctx, 'tamper');
    const item = await freshItem(sellerA, '10000', 10);
    await addToCart(buyer, item.listingId, 1);
    const addressId = await makeAddress(buyer);
    const res = await buyer.client.post(
      '/checkouts',
      {
        addressId,
        totalMinor: '1',
        subtotalMinor: '1',
        shippingMinor: '0',
        items: [{ listingId: item.listingId, unitPriceMinor: '1' }],
      },
      { 'idempotency-key': uniqueSlug('tamper') + '-0000' },
    );
    expect(res.status).toBe(201);
    expect(res.body.totalMinor).toBe('11500');
    expect(res.body.orders[0].items[0].unitPriceMinor).toBe('10000');
  });

  it('el snapshot del pedido no cambia si luego cambian precio o nombre del producto', async () => {
    const buyer = await quickBuyer(ctx, 'snap');
    const item = await freshItem(sellerA, '8000', 10, 'Producto Snapshot Original');
    await addToCart(buyer, item.listingId, 2);
    const addressId = await makeAddress(buyer);
    const created = (await placeCheckout(buyer, addressId)).body;
    const orderId = created.orders[0].id as string;

    const listing = (await sellerA.client.get(`/seller/listings/${item.listingId}`)).body;
    await sellerA.client.patch(`/seller/listings/${item.listingId}`, {
      priceMinor: '99900',
      version: listing.version,
    });
    await ctx.prisma.product.update({
      where: { id: item.productId },
      data: { name: 'Nombre Nuevo' },
    });
    // incluso si se borra la imagen y se edita la dirección guardada
    await buyer.client.patch(
      `/me/addresses/${(await buyer.client.get('/me/addresses')).body[0].id}`,
      { addressLine: 'Otra calle 999' },
    );

    const order = (await buyer.client.get(`/orders/${orderId}`)).body;
    expect(order.items[0]).toMatchObject({
      productName: 'Producto Snapshot Original',
      unitPriceMinor: '8000',
      totalMinor: '16000',
      quantity: 2,
    });
    expect(order.totalMinor).toBe('17500');
    const co = (await buyer.client.get(`/checkouts/${created.id}`)).body;
    expect(co.address.addressLine).toBe(ADDRESS_LIMA.addressLine);
  });

  it('sin stock suficiente falla con detalle y no deja reservas ni checkout', async () => {
    const buyer = await quickBuyer(ctx, 'nostock');
    const a = await freshItem(sellerA, '1000', 5);
    const b = await freshItem(sellerB, '1000', 5);
    await addToCart(buyer, a.listingId, 2);
    await addToCart(buyer, b.listingId, 2);
    const addressId = await makeAddress(buyer);
    // B se agota entre el carrito y la confirmación
    await sellerB.client.post('/seller/inventory/adjust', {
      listingId: b.listingId,
      warehouseId: b.warehouseId,
      type: 'ADJUSTMENT',
      quantity: -4,
      reason: 'Venta en tienda física',
    });
    const res = await placeCheckout(buyer, addressId);
    expect(res.status).toBe(409);
    expect(['CHECKOUT_PROBLEMS', 'STOCK_INSUFFICIENT']).toContain(res.body.error.code);
    expect(await ctx.prisma.checkout.count({ where: { buyerId: buyer.userId } })).toBe(0);
    expect((await balanceOf(a.listingId, a.warehouseId)).reserved).toBe(0); // nada quedó reservado
    expect((await balanceOf(b.listingId, b.warehouseId)).reserved).toBe(0);
    // el carrito sigue intacto para que el comprador lo corrija
    expect((await buyer.client.get('/cart')).body.groups.length).toBeGreaterThan(0);
  });

  it('20 compradores por la última unidad: exactamente UN checkout', async () => {
    const item = await freshItem(sellerA, '5000', 1);
    const buyers = await Promise.all(
      Array.from({ length: 20 }, (_, i) => quickBuyer(ctx, `last${i}`)),
    );
    const prepared = await Promise.all(
      buyers.map(async (b) => {
        await addToCart(b, item.listingId, 1);
        return { b, addressId: await makeAddress(b) };
      }),
    );
    const results = await Promise.all(
      prepared.map(({ b, addressId }) => placeCheckout(b, addressId)),
    );
    const ok = results.filter((r) => r.status === 201);
    const failed = results.filter((r) => r.status !== 201);
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(19);
    for (const f of failed)
      expect(['CHECKOUT_PROBLEMS', 'STOCK_INSUFFICIENT']).toContain(f.body.error.code);
    const balance = await balanceOf(item.listingId, item.warehouseId);
    expect(balance).toMatchObject({ onHand: 1, reserved: 1 });
    expect(await ctx.prisma.orderItem.count({ where: { listingId: item.listingId } })).toBe(1);
    expect(
      await ctx.prisma.inventoryReservation.count({
        where: { listingId: item.listingId, status: 'ACTIVE' },
      }),
    ).toBe(1);
  });

  it('un comercio suspendido ya no vende: ni carrito ni checkout', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('susp'));
    await setShippingRate(seller, '15', '1000');
    const item = await freshItem(seller, '3000', 10);
    const buyer = await quickBuyer(ctx, 'susp');
    await addToCart(buyer, item.listingId, 1);
    const addressId = await makeAddress(buyer);
    await ops.post(`/admin/merchants/${seller.merchantId}/suspend`, {
      reason: 'Revisión de calidad',
    });
    expect(
      (await buyer.client.post('/cart/items', { listingId: item.listingId, quantity: 1 })).status,
    ).toBe(409);
    const res = await placeCheckout(buyer, addressId);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CHECKOUT_PROBLEMS');
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(0);
  });

  it('exige correo verificado y carrito con contenido', async () => {
    const email = uniqueEmail('unverified');
    const reg = await new TestClient(ctx.app, 'storefront').post('/auth/register', {
      email,
      password: PASSWORD,
      displayName: 'Sin verificar',
      audience: 'STOREFRONT',
    });
    expect(reg.status).toBe(202);
    const client = await login(ctx, email, 'STOREFRONT');
    const unverified: Buyer = { client, userId: '', email };
    const item = await freshItem(sellerA, '1000', 5);
    await addToCart(unverified, item.listingId, 1);
    const addressId = await makeAddress(unverified);
    const res = await placeCheckout(unverified, addressId);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const empty = await quickBuyer(ctx, 'empty');
    const addr = await makeAddress(empty);
    const none = await placeCheckout(empty, addr);
    expect(none.status).toBe(409);
    expect(none.body.error.code).toBe('CART_EMPTY');
  });
});

describe('cancelación y expiración', () => {
  async function pendingCheckout(prefix: string) {
    const buyer = await quickBuyer(ctx, prefix);
    const item = await freshItem(sellerA, '2500', 10);
    await addToCart(buyer, item.listingId, 3);
    const addressId = await makeAddress(buyer);
    const co = (await placeCheckout(buyer, addressId)).body;
    return { buyer, item, co };
  }

  it('cancelar libera el stock, cancela los pedidos y es idempotente', async () => {
    const { buyer, item, co } = await pendingCheckout('cancel');
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(3);
    const res = await buyer.client.post(`/checkouts/${co.id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELED');
    expect(res.body.orders[0].status).toBe('CANCELED');
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(0);
    expect((await buyer.client.post(`/checkouts/${co.id}/cancel`)).body.status).toBe('CANCELED');
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(0); // no se libera dos veces
    const history = await ctx.prisma.orderStatusHistory.findMany({
      where: { sellerOrderId: co.orders[0].id },
      orderBy: { id: 'asc' },
    });
    expect(history.map((h) => h.toStatus)).toEqual(['PENDING_PAYMENT', 'CANCELED']);
  });

  it('otro comprador no puede cancelar ni ver un checkout ajeno', async () => {
    const { co } = await pendingCheckout('own');
    const other = await quickBuyer(ctx, 'intruder');
    expect((await other.client.post(`/checkouts/${co.id}/cancel`)).status).toBe(404);
    expect((await other.client.get(`/checkouts/${co.id}`)).status).toBe(404);
    expect((await other.client.get(`/orders/${co.orders[0].id}`)).status).toBe(404);
    expect((await other.client.get('/orders')).body.data).toEqual([]);
  });

  it('expirar libera el stock y respeta el plazo y la verificación de pago previa', async () => {
    const { item, co } = await pendingCheckout('expire');
    // aún no vence: no se toca
    expect((await expireDueCheckouts(ctx.prisma)).expired).toBe(0);
    await ctx.prisma.checkout.update({
      where: { id: co.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    // un pago en curso (hook) evita expirar
    expect(
      (
        await expireDueCheckouts(ctx.prisma, new Date(), {
          shouldExpire: async (id) => id !== co.id,
        })
      ).expired,
    ).toBe(0);
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(3);

    const run = await expireDueCheckouts(ctx.prisma);
    expect(run.expired).toBeGreaterThanOrEqual(1);
    const row = await ctx.prisma.checkout.findUniqueOrThrow({
      where: { id: co.id },
      include: { orders: true },
    });
    expect(row.status).toBe('EXPIRED');
    expect(row.orders[0]!.status).toBe('EXPIRED');
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(0);
    expect(
      await ctx.prisma.inventoryReservation.count({
        where: { checkoutId: co.id, status: 'EXPIRED' },
      }),
    ).toBe(1);
    // repetir no libera de nuevo
    expect((await expireDueCheckouts(ctx.prisma)).expired).toBe(0);
    expect((await balanceOf(item.listingId, item.warehouseId)).reserved).toBe(0);
  });

  it('con un pago parcial, expirar cierra SOLO los pedidos sin pagar y conserva lo pagado', async () => {
    const buyer = await quickBuyer(ctx, 'partial');
    const { a, b } = await setupTwoMerchantCart(buyer, 1, 1);
    const addressId = await makeAddress(buyer);
    const co = (await placeCheckout(buyer, addressId)).body;
    const orderA = co.orders.find(
      (o: { merchant: { id: string } }) => o.merchant.id === sellerA.merchantId,
    );
    const orderB = co.orders.find(
      (o: { merchant: { id: string } }) => o.merchant.id === sellerB.merchantId,
    );
    await markOrderPaid(ctx, orderA.id); // A pagado, B pendiente => PARTIALLY_PAID
    await ctx.prisma.checkout.update({
      where: { id: co.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await expireDueCheckouts(ctx.prisma)).expired).toBeGreaterThanOrEqual(1);
    const row = await ctx.prisma.checkout.findUniqueOrThrow({
      where: { id: co.id },
      include: { orders: true },
    });
    expect(row.status).toBe('PARTIALLY_PAID'); // nunca PAID ni EXPIRED mientras haya algo pagado
    expect(row.orders.find((o) => o.id === orderA.id)!.status).toBe('PAID');
    expect(row.orders.find((o) => o.id === orderB.id)!.status).toBe('EXPIRED');
    expect((await balanceOf(a.listingId, a.warehouseId)).reserved).toBe(1); // la reserva del pagado se conserva
    expect((await balanceOf(b.listingId, b.warehouseId)).reserved).toBe(0); // la del pendiente se libera
    expect((await expireDueCheckouts(ctx.prisma)).expired).toBe(0); // idempotente
  });

  it('con un pago parcial, cancelar cierra SOLO los pedidos sin pagar', async () => {
    const buyer = await quickBuyer(ctx, 'partialc');
    const { a, b } = await setupTwoMerchantCart(buyer, 1, 1);
    const addressId = await makeAddress(buyer);
    const co = (await placeCheckout(buyer, addressId)).body;
    const orderA = co.orders.find(
      (o: { merchant: { id: string } }) => o.merchant.id === sellerA.merchantId,
    );
    await markOrderPaid(ctx, orderA.id);
    const cancel = await buyer.client.post(`/checkouts/${co.id}/cancel`);
    expect(cancel.status).toBe(200);
    expect(cancel.body.status).toBe('PARTIALLY_PAID');
    const statuses = Object.fromEntries(
      cancel.body.orders.map((o: { merchant: { id: string }; status: string }) => [
        o.merchant.id,
        o.status,
      ]),
    );
    expect(statuses[sellerA.merchantId]).toBe('PAID');
    expect(statuses[sellerB.merchantId]).toBe('CANCELED');
    expect((await balanceOf(a.listingId, a.warehouseId)).reserved).toBe(1);
    expect((await balanceOf(b.listingId, b.warehouseId)).reserved).toBe(0);
  });
});

describe('pedidos por vendedor y despacho manual', () => {
  async function paidOrderOf(seller: Seller, prefix = 'ful') {
    const buyer = await quickBuyer(ctx, prefix);
    const item = await freshItem(seller, '6000', 10);
    await addToCart(buyer, item.listingId, 2);
    const addressId = await makeAddress(buyer);
    const co = (await placeCheckout(buyer, addressId)).body;
    return { buyer, item, co, orderId: co.orders[0].id as string };
  }

  it('el vendedor solo ve pedidos de su comercio; los ajenos responden 404', async () => {
    const mine = await paidOrderOf(sellerA, 'iso');
    const listB = await sellerB.client.get('/seller/orders');
    expect(listB.body.data.some((o: { id: string }) => o.id === mine.orderId)).toBe(false);
    expect((await sellerB.client.get(`/seller/orders/${mine.orderId}`)).status).toBe(404);
    expect((await sellerB.client.post(`/seller/orders/${mine.orderId}/prepare`)).status).toBe(404);
    expect((await sellerA.client.get(`/seller/orders/${mine.orderId}`)).status).toBe(200);
    // un vendedor no puede entrar a las rutas del backoffice
    expect((await sellerA.client.get('/admin/orders')).status).toBeGreaterThanOrEqual(401);
  });

  it('no se prepara ni despacha un pedido sin pago confirmado', async () => {
    const { orderId } = await paidOrderOf(sellerA, 'unpaid');
    for (const action of ['prepare', 'deliver']) {
      const res = await sellerA.client.post(`/seller/orders/${orderId}/${action}`);
      expect(res.status, action).toBe(409);
    }
    const ship = await sellerA.client.post(`/seller/orders/${orderId}/ship`, {
      carrier: 'Olva Courier',
    });
    expect(ship.status).toBe(409);
    expect(ship.body.error.message).toMatch(/pagado|estado/i);
    const detail = (await sellerA.client.get(`/seller/orders/${orderId}`)).body;
    expect(detail.availableActions).toEqual([]); // sin acciones hasta el pago
    expect(detail.shippingAddress).toBeNull(); // PII mínima: la dirección solo se ve cuando está cobrado
  });

  it('ciclo completo PAID -> PREPARING -> SHIPPED -> DELIVERED con historial y correo al comprador', async () => {
    const { orderId, buyer } = await paidOrderOf(sellerA, 'cycle');
    await markOrderPaid(ctx, orderId);
    const paid = (await sellerA.client.get(`/seller/orders/${orderId}`)).body;
    expect(paid.availableActions).toEqual(['prepare']);
    expect(paid.shippingAddress).toMatchObject({
      recipientName: 'Ana Quispe',
      department: 'Lima',
      addressLine: ADDRESS_LIMA.addressLine,
    });

    // no se puede saltar pasos
    expect(
      (await sellerA.client.post(`/seller/orders/${orderId}/ship`, { carrier: 'Olva' })).status,
    ).toBe(409);
    expect((await sellerA.client.post(`/seller/orders/${orderId}/deliver`)).status).toBe(409);

    expect((await sellerA.client.post(`/seller/orders/${orderId}/prepare`)).body.status).toBe(
      'PREPARING',
    );
    expect((await sellerA.client.post(`/seller/orders/${orderId}/prepare`)).body.status).toBe(
      'PREPARING',
    ); // idempotente
    // el transportista es obligatorio
    expect((await sellerA.client.post(`/seller/orders/${orderId}/ship`, {})).status).toBe(400);
    const shipped = await sellerA.client.post(`/seller/orders/${orderId}/ship`, {
      carrier: 'Olva Courier',
      trackingCode: 'OLV-123456',
    });
    expect(shipped.body.status).toBe('SHIPPED');
    expect(shipped.body.shipment).toMatchObject({
      carrier: 'Olva Courier',
      trackingCode: 'OLV-123456',
    });
    expect(shipped.body.shipment.shippedAt).toBeTruthy();
    const delivered = await sellerA.client.post(`/seller/orders/${orderId}/deliver`);
    expect(delivered.body.status).toBe('DELIVERED');
    expect(delivered.body.shipment.deliveredAt).toBeTruthy();
    expect(delivered.body.availableActions).toEqual([]);

    const history = await ctx.prisma.orderStatusHistory.findMany({
      where: { sellerOrderId: orderId },
      orderBy: { id: 'asc' },
    });
    expect(history.map((h) => h.toStatus)).toEqual([
      'PENDING_PAYMENT',
      'PAID',
      'PREPARING',
      'SHIPPED',
      'DELIVERED',
    ]);
    // el comprador ve el seguimiento y se encoló UN correo de despacho
    const mine = (await buyer.client.get(`/orders/${orderId}`)).body;
    expect(mine.shipment.trackingCode).toBe('OLV-123456');
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'SellerOrderShipped', aggregateId: orderId },
      }),
    ).toBe(1);
    // auditoría de cada paso
    expect(
      await ctx.prisma.auditLog.count({
        where: { resourceId: orderId, action: { startsWith: 'order.' } },
      }),
    ).toBe(3);
  });

  it('el personal (STAFF) despacha pedidos pero no administra tarifas; el solo-lectura de admin consulta', async () => {
    const { orderId } = await paidOrderOf(sellerA, 'staff');
    await markOrderPaid(ctx, orderId);
    const email = uniqueEmail('staffship');
    const userId = await registerVerified(ctx, email, 'SELLER');
    await ctx.prisma.merchantMember.create({
      data: { merchantId: sellerA.merchantId, userId, role: 'STAFF' },
    });
    const staff = await login(ctx, email, 'SELLER');
    expect((await staff.get(`/seller/orders/${orderId}`)).status).toBe(200);
    expect((await staff.post(`/seller/orders/${orderId}/prepare`)).body.status).toBe('PREPARING');
    expect(
      (await staff.put('/seller/shipping-rates', { department: '15', priceMinor: '1' })).status,
    ).toBe(403);
    expect((await staff.get('/seller/shipping-rates')).status).toBe(200);

    const ro = await adminClient(ctx, 'READ_ONLY');
    const adminView = await ro.get(`/admin/orders/${orderId}`);
    expect(adminView.status).toBe(200);
    expect(adminView.body.buyer.email).toBeTruthy();
    expect(
      (await ro.get('/admin/orders?status=PREPARING')).body.data.some(
        (o: { id: string }) => o.id === orderId,
      ),
    ).toBe(true);
    // el backoffice no puede marcar pagos ni cambiar estados: esas rutas no existen
    for (const path of ['pay', 'mark-paid', 'prepare', 'cancel']) {
      expect((await ops.post(`/admin/orders/${orderId}/${path}`, {})).status, path).toBe(404);
    }
  });

  it('un comercio suspendido sigue atendiendo sus pedidos ya cobrados', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('susp-ship'));
    await setShippingRate(seller, '15', '1000');
    const { orderId } = await paidOrderOf(seller, 'suspship');
    await markOrderPaid(ctx, orderId);
    await ops.post(`/admin/merchants/${seller.merchantId}/suspend`, {
      reason: 'Revisión administrativa',
    });
    expect((await seller.client.post(`/seller/orders/${orderId}/prepare`)).body.status).toBe(
      'PREPARING',
    );
  });

  it('el dashboard del vendedor cuenta pedidos cobrados por atender (datos reales)', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('dash'));
    await setShippingRate(seller, '15', '1000');
    const before = (await seller.client.get('/seller/dashboard')).body.metrics;
    expect(before).toMatchObject({ paidOrders: 0, ordersToFulfill: 0 });
    const { orderId } = await paidOrderOf(seller, 'dash');
    expect((await seller.client.get('/seller/dashboard')).body.metrics.paidOrders).toBe(0); // pendiente de pago no cuenta
    await markOrderPaid(ctx, orderId);
    expect((await seller.client.get('/seller/dashboard')).body.metrics).toMatchObject({
      paidOrders: 1,
      ordersToFulfill: 1,
    });
  });
});

describe('tarifas de envío del vendedor', () => {
  it('valida departamento e importes y actualiza la misma tarifa', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('rates'));
    expect(
      (await seller.client.put('/seller/shipping-rates', { department: '99', priceMinor: '1000' }))
        .status,
    ).toBe(400);
    expect(
      (await seller.client.put('/seller/shipping-rates', { department: '15', priceMinor: '-5' }))
        .status,
    ).toBe(400);
    expect(
      (await seller.client.put('/seller/shipping-rates', { department: '15', priceMinor: '12.5' }))
        .status,
    ).toBe(400);
    expect(
      (
        await seller.client.put('/seller/shipping-rates', {
          department: '15',
          priceMinor: '999999999',
        })
      ).status,
    ).toBe(400);
    const a = await seller.client.put('/seller/shipping-rates', {
      department: '15',
      priceMinor: '1200',
    });
    const b = await seller.client.put('/seller/shipping-rates', {
      department: '15',
      priceMinor: '1300',
      freeOverMinor: '20000',
    });
    expect(b.body.id).toBe(a.body.id);
    expect(b.body).toMatchObject({
      priceMinor: '1300',
      freeOverMinor: '20000',
      departmentName: 'Lima',
    });
    expect((await seller.client.get('/seller/shipping-rates')).body).toHaveLength(1);
    // otro comercio no puede borrarla
    expect((await sellerA.client.delete(`/seller/shipping-rates/${a.body.id}`)).status).toBe(404);
    expect((await seller.client.delete(`/seller/shipping-rates/${a.body.id}`)).status).toBe(204);
  });
});

describe('integridad en base de datos', () => {
  it('importes incoherentes, mezcla de comercios e historial editable son imposibles incluso saltándose la API', async () => {
    const buyer = await quickBuyer(ctx, 'db');
    const { a } = await setupTwoMerchantCart(buyer, 1, 1);
    const co = (await placeCheckout(buyer, await makeAddress(buyer))).body;
    const orderA = co.orders.find(
      (o: { merchant: { id: string } }) => o.merchant.id === sellerA.merchantId,
    );

    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "SellerOrder" SET "totalMinor" = "totalMinor" + 1 WHERE id = '${orderA.id}'`,
      ),
    ).rejects.toThrow(/amounts|check/i);
    await expect(
      ctx.prisma.$executeRawUnsafe(`UPDATE "Checkout" SET "totalMinor" = 1 WHERE id = '${co.id}'`),
    ).rejects.toThrow(/amounts|check/i);
    // un artículo del comercio B dentro de un pedido del comercio A
    const orderB = co.orders.find(
      (o: { merchant: { id: string } }) => o.merchant.id === sellerB.merchantId,
    );
    await expect(
      ctx.prisma.orderItem.create({
        data: {
          sellerOrderId: orderB.id,
          listingId: a.listingId,
          variantId: a.variantId,
          quantity: 1,
          unitPriceMinor: 100n,
          totalMinor: 100n,
          taxMinor: 15n,
          snapshot: {},
        },
      }),
    ).rejects.toThrow(/propio comercio|check/i);
    await expect(
      ctx.prisma.$executeRawUnsafe(`UPDATE "OrderStatusHistory" SET reason = 'x'`),
    ).rejects.toThrow(/append-only/);
    await expect(ctx.prisma.$executeRawUnsafe(`DELETE FROM "OrderStatusHistory"`)).rejects.toThrow(
      /append-only/,
    );
    await expect(
      ctx.prisma.$executeRawUnsafe(`UPDATE "OrderItem" SET quantity = 5`),
    ).rejects.toThrow(/append-only/);
    // un solo carrito activo por usuario
    await expect(
      ctx.prisma.$transaction([
        ctx.prisma.cart.create({ data: { userId: buyer.userId } }),
        ctx.prisma.cart.create({ data: { userId: buyer.userId } }),
      ]),
    ).rejects.toThrow();
  });
});
