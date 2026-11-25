import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADDRESS_CUSCO,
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
  startTestApp,
  uniqueSlug,
  type Buyer,
  type Seller,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let categoryId: string;

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  categoryId = await makeCategory(ops, 'Envios');
});
afterAll(async () => {
  await ctx.close();
});

const putRate = (s: Seller, body: Record<string, unknown>) =>
  s.client.put('/seller/shipping-rates', body);

/** Comercio con tarifa a Lima por peso: S/ 15 hasta 1 kg + S/ 4 por kg adicional, máx. 5 kg. */
async function weightSeller(rate: Record<string, unknown> = {}) {
  const seller = await approvedSeller(ctx, ops, uniqueSlug('sh'));
  const res = await putRate(seller, {
    department: '15',
    priceMinor: '1500',
    baseWeightGrams: 1000,
    extraPerKgMinor: '400',
    maxWeightGrams: 5000,
    ...rate,
  });
  expect(res.status).toBe(200);
  return seller;
}

async function itemWith(
  seller: Seller,
  dims: Record<string, number | null> = {},
  priceMinor = '10000',
  stock = 50,
) {
  const item = await approvedProduct(ops, seller, categoryId, `Item ${uniqueSlug('p')}`);
  if (Object.keys(dims).length > 0) {
    const upd = await seller.client.patch(
      `/seller/products/${item.productId}/variants/${item.variantId}`,
      dims,
    );
    expect(upd.status).toBe(200);
  }
  const { listingId } = await activeListing(ops, seller, item, { priceMinor, stock });
  return { ...item, listingId };
}

const quoteFor = async (buyer: Buyer, addressId: string, pickup: string[] = []) =>
  buyer.client.post('/checkouts/quote', { addressId, pickup });

describe('envío por peso y volumen', () => {
  it('cobra por kg adicional sobre el peso base y rechaza lo que supera el máximo', async () => {
    const seller = await weightSeller();
    const item = await itemWith(seller, { weightGrams: 800 });
    const buyer = await quickBuyer(ctx, 'sh1');
    const addressId = await makeAddress(buyer);
    const cart = await addToCart(buyer, item.listingId, 1);
    const cartItemId = cart.groups[0].lines[0].id as string;
    const shipFor = async (qty: number) => {
      const upd = await buyer.client.patch(`/cart/items/${cartItemId}`, { quantity: qty });
      expect(upd.status).toBe(200);
      return (await quoteFor(buyer, addressId)).body;
    };
    // 800 g → S/ 15 · 1 600 g → +1 kg · 4 800 g → +4 kg
    const q1 = await shipFor(1);
    expect(q1.groups[0]).toMatchObject({ billableGrams: 800, shippingMinor: '1500' });
    expect((await shipFor(2)).groups[0]).toMatchObject({
      billableGrams: 1600,
      shippingMinor: '1900',
    });
    expect((await shipFor(6)).groups[0]).toMatchObject({
      billableGrams: 4800,
      shippingMinor: '3100',
    });
    // 7 × 800 g = 5 600 g > 5 000 g: no se despacha y el checkout lo impide.
    const heavy = await shipFor(7);
    expect(heavy.problems).toHaveLength(1);
    expect(heavy.problems[0].message).toMatch(/pesa 5,6 kg y despachan hasta 5 kg a Lima/);
    expect(heavy.unavailable[0].options.delivery).toMatchObject({
      available: false,
      costMinor: null,
    });
    expect(heavy.groups).toHaveLength(0);
    const blocked = await placeCheckout(buyer, addressId);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('CHECKOUT_PROBLEMS');
  });

  it('usa el peso volumétrico cuando es mayor (5 000 cm³ = 1 kg)', async () => {
    const seller = await weightSeller({ maxWeightGrams: null });
    // 30 × 30 × 30 cm = 27 000 cm³ → 5,4 kg volumétricos; pesa 1 kg real.
    const item = await itemWith(seller, {
      weightGrams: 1000,
      lengthCm: 30,
      widthCm: 30,
      heightCm: 30,
    });
    const buyer = await quickBuyer(ctx, 'sh2');
    const addressId = await makeAddress(buyer);
    await addToCart(buyer, item.listingId, 1);
    const g = (await quoteFor(buyer, addressId)).body.groups[0];
    expect(g.billableGrams).toBe(5400);
    // 5 400 g → (5 400 − 1 000) / 1 000 = 4,4 → 5 kg extra → 1 500 + 5 × 400
    expect(g.shippingMinor).toBe('3500');
  });

  it('una variante sin peso usa el predeterminado del comercio', async () => {
    const seller = await weightSeller();
    const item = await itemWith(seller);
    const buyer = await quickBuyer(ctx, 'sh3');
    const addressId = await makeAddress(buyer);
    await addToCart(buyer, item.listingId, 1);
    expect((await quoteFor(buyer, addressId)).body.groups[0].billableGrams).toBe(500);
    const set = await seller.client.patch('/seller/store', { defaultItemWeightGrams: 1200 });
    expect(set.status).toBe(200);
    expect(set.body.defaultItemWeightGrams).toBe(1200);
    const g = (await quoteFor(buyer, addressId)).body.groups[0];
    expect(g).toMatchObject({ billableGrams: 1200, shippingMinor: '1900' });
  });

  it('el envío gratis por monto prevalece sobre el recargo por peso y el total se guarda en el pedido', async () => {
    const seller = await weightSeller({ freeOverMinor: '20000' });
    const item = await itemWith(seller, { weightGrams: 2000 }, '12000');
    const buyer = await quickBuyer(ctx, 'sh4');
    const addressId = await makeAddress(buyer);
    await addToCart(buyer, item.listingId, 2); // S/ 240 ≥ S/ 200: gratis aunque pese 4 kg
    const co = await placeCheckout(buyer, addressId);
    expect(co.status).toBe(201);
    const order = await ctx.prisma.sellerOrder.findUniqueOrThrow({
      where: { id: co.body.orders[0].id },
    });
    expect(order).toMatchObject({
      shippingMinor: 0n,
      billableGrams: 4000,
      fulfillment: 'DELIVERY',
      pickupSnapshot: null,
    });
  });

  it('valida los datos: pesos/medidas absurdos, importes y la base de datos como respaldo', async () => {
    const seller = await weightSeller();
    const item = await itemWith(seller);
    const v = `/seller/products/${item.productId}/variants/${item.variantId}`;
    for (const bad of [
      { weightGrams: 0 },
      { weightGrams: 2_000_000 },
      { lengthCm: 501 },
      { heightCm: -3 },
      { widthCm: 1.5 },
    ]) {
      expect((await seller.client.patch(v, bad)).status).toBe(400);
    }
    expect(
      (await putRate(seller, { department: '15', priceMinor: '1500', baseWeightGrams: 0 })).status,
    ).toBe(400);
    expect(
      (await putRate(seller, { department: '15', priceMinor: '1500', extraPerKgMinor: '-5' }))
        .status,
    ).toBe(400);
    expect(
      (await putRate(seller, { department: '15', priceMinor: '1500', maxWeightGrams: 2_000_000 }))
        .status,
    ).toBe(400);
    await expect(
      ctx.prisma.productVariant.update({
        where: { id: item.variantId },
        data: { weightGrams: -1 },
      }),
    ).rejects.toThrow();
    await expect(
      ctx.prisma.shippingRate.updateMany({
        where: { merchantId: seller.merchantId },
        data: { extraPerKgMinor: -1n },
      }),
    ).rejects.toThrow();
    // Otro comercio no puede cambiar el peso de una variante ajena.
    const other = await approvedSeller(ctx, ops, uniqueSlug('sh-o'));
    expect((await other.client.patch(v, { weightGrams: 1 })).status).toBeGreaterThanOrEqual(404);
    // La tarifa pública/de carrito expone los nuevos campos.
    const rates = (await seller.client.get('/seller/shipping-rates')).body;
    expect(rates[0]).toMatchObject({
      baseWeightGrams: 1000,
      extraPerKgMinor: '400',
      maxWeightGrams: 5000,
    });
  });
});

describe('recojo en tienda', () => {
  async function pickupSeller(opts: { pickup?: boolean; rate?: boolean } = {}) {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('pk'));
    if (opts.rate !== false)
      expect((await putRate(seller, { department: '15', priceMinor: '1500' })).status).toBe(200);
    if (opts.pickup !== false) {
      const r = await seller.client.patch('/seller/store', {
        pickupEnabled: true,
        pickupInstructions: 'Pregunta por Rosa en el mostrador',
        businessHours: 'Lun a Vie 9:00 a 18:00',
      });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ pickupEnabled: true });
    }
    return seller;
  }

  it('el comprador elige recojo: sin costo de envío, con snapshot de la dirección y flujo sin transportista', async () => {
    const seller = await pickupSeller();
    const item = await itemWith(seller, { weightGrams: 300 }, '10000');
    const buyer = await quickBuyer(ctx, 'pk1');
    const addressId = await makeAddress(buyer);
    await addToCart(buyer, item.listingId, 1);

    const delivery = (await quoteFor(buyer, addressId)).body.groups[0];
    expect(delivery).toMatchObject({ fulfillment: 'DELIVERY', shippingMinor: '1500' });
    expect(delivery.options.pickup).toMatchObject({
      instructions: 'Pregunta por Rosa en el mostrador',
      hours: 'Lun a Vie 9:00 a 18:00',
    });
    expect(delivery.options.pickup.addressLine).toBeTruthy();

    const picked = (await quoteFor(buyer, addressId, [seller.merchantId])).body;
    expect(picked.groups[0]).toMatchObject({
      fulfillment: 'PICKUP',
      shippingMinor: '0',
      totalMinor: '10000',
    });
    expect(picked.totalMinor).toBe('10000');

    const co = await placeCheckout(buyer, addressId, {
      expectedTotalMinor: '10000',
      key: undefined,
    });
    // placeCheckout no envía `pickup`: se llama directo para elegir recojo.
    void co;
    const created = await buyer.client.post(
      '/checkouts',
      { addressId, pickup: [seller.merchantId], expectedTotalMinor: '10000' },
      { 'idempotency-key': uniqueSlug('pick-key') },
    );
    expect([200, 201]).toContain(created.status);
    const orderId = (created.body.orders as { id: string }[])[0]!.id;
    expect(created.body.orders[0]).toMatchObject({
      fulfillment: 'PICKUP',
      shippingMinor: '0',
      pickup: { instructions: 'Pregunta por Rosa en el mostrador' },
    });
    const row = await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: orderId } });
    expect(row.fulfillment).toBe('PICKUP');
    expect(row.pickupSnapshot).not.toBeNull();
    // La base garantiza la coherencia: recojo con costo de envío o sin snapshot es imposible.
    await expect(
      ctx.prisma.sellerOrder.update({ where: { id: orderId }, data: { shippingMinor: 100n } }),
    ).rejects.toThrow();

    await payOrder(buyer, orderId);
    expect((await seller.client.post(`/seller/orders/${orderId}/prepare`)).status).toBe(200);
    // Sin transportista ni tracking: «listo para recoger».
    const ready = await seller.client.post(`/seller/orders/${orderId}/ship`, {});
    expect(ready.status).toBe(200);
    expect(ready.body.shipment).toMatchObject({ carrier: 'Recojo en tienda', trackingCode: null });
    // Aunque el vendedor mande un código, en recojo se ignora.
    expect((await seller.client.post(`/seller/orders/${orderId}/deliver`)).status).toBe(200);
    const done = (await buyer.client.get(`/orders/${orderId}`)).body;
    expect(done).toMatchObject({ status: 'DELIVERED', fulfillment: 'PICKUP' });
    // No es una excepción «sin tracking» para el admin.
    const noTracking = await ops.get('/admin/shipments?noTracking=true&pageSize=100');
    expect(
      noTracking.body.data.map((r: { sellerOrderId: string }) => r.sellerOrderId),
    ).not.toContain(orderId);
    const all = await ops.get('/admin/shipments?pageSize=100');
    expect(
      all.body.data.find((r: { sellerOrderId: string }) => r.sellerOrderId === orderId).fulfillment,
    ).toBe('PICKUP');
  });

  it('el despacho a domicilio sigue exigiendo transportista', async () => {
    const seller = await pickupSeller({ pickup: false });
    const item = await itemWith(seller);
    const buyer = await quickBuyer(ctx, 'pk2');
    const addressId = await makeAddress(buyer);
    await addToCart(buyer, item.listingId, 1);
    const co = await placeCheckout(buyer, addressId);
    const orderId = co.body.orders[0].id as string;
    await payOrder(buyer, orderId);
    await seller.client.post(`/seller/orders/${orderId}/prepare`);
    const none = await seller.client.post(`/seller/orders/${orderId}/ship`, {});
    expect(none.status).toBe(400);
    expect(none.body.error.details?.fields?.carrier ?? none.body.error.message).toBeTruthy();
    expect(
      (await seller.client.post(`/seller/orders/${orderId}/ship`, { carrier: 'Olva' })).status,
    ).toBe(200);
  });

  it('si el comercio no ofrece recojo, pedirlo es un problema del checkout (no se acepta en silencio)', async () => {
    const seller = await pickupSeller({ pickup: false });
    const item = await itemWith(seller);
    const buyer = await quickBuyer(ctx, 'pk3');
    const addressId = await makeAddress(buyer);
    await addToCart(buyer, item.listingId, 1);
    const q = (await quoteFor(buyer, addressId, [seller.merchantId])).body;
    expect(q.groups[0].options.pickup).toBeNull();
    expect(q.problems[0].message).toMatch(/ya no ofrece recojo/);
    const res = await buyer.client.post(
      '/checkouts',
      { addressId, pickup: [seller.merchantId] },
      { 'idempotency-key': uniqueSlug('nopick-key') },
    );
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CHECKOUT_PROBLEMS');
    // Un id de comercio que no está en el carrito se ignora sin efecto.
    const other = await pickupSeller();
    expect((await quoteFor(buyer, addressId, [other.merchantId])).body.problems).toHaveLength(0);
  });

  it('el recojo habilita comprar a un destino donde el comercio no despacha', async () => {
    const seller = await pickupSeller(); // tarifa solo a Lima
    const item = await itemWith(seller);
    const buyer = await quickBuyer(ctx, 'pk4');
    const cusco = await makeAddress(buyer, ADDRESS_CUSCO);
    await addToCart(buyer, item.listingId, 1);
    const blocked = (await quoteFor(buyer, cusco)).body;
    expect(blocked.problems[0].message).toMatch(/no despacha a Cusco.*Elige recojo en tienda/);
    expect(blocked.unavailable[0].options.delivery.available).toBe(false);
    expect(blocked.unavailable[0].options.pickup).not.toBeNull();
    const pickup = (await quoteFor(buyer, cusco, [seller.merchantId])).body;
    expect(pickup.problems).toHaveLength(0);
    expect(pickup.groups[0].fulfillment).toBe('PICKUP');
  });

  it('el pedido conserva su lugar de retiro aunque la tienda cambie de dirección o desactive el recojo', async () => {
    const seller = await pickupSeller();
    const item = await itemWith(seller);
    const buyer = await quickBuyer(ctx, 'pk5');
    const addressId = await makeAddress(buyer);
    await addToCart(buyer, item.listingId, 1);
    const created = await buyer.client.post(
      '/checkouts',
      { addressId, pickup: [seller.merchantId] },
      { 'idempotency-key': uniqueSlug('snap-key') },
    );
    const orderId = created.body.orders[0].id as string;
    const before = created.body.orders[0].pickup.addressLine as string;
    await seller.client.patch('/seller/merchants/current', {
      address: { ubigeo: '150101', addressLine: 'Otra dirección nueva 999', reference: null },
    });
    await seller.client.patch('/seller/store', { pickupEnabled: false });
    const mine = (await buyer.client.get(`/orders/${orderId}`)).body;
    expect(mine.pickup.addressLine).toBe(before);
    expect(mine.pickup.addressLine).not.toContain('nueva 999');
    // Otro comprador no ve el pedido (ni su lugar de retiro).
    const stranger = await quickBuyer(ctx, 'pk5x');
    expect((await stranger.client.get(`/orders/${orderId}`)).status).toBe(404);
  });
});

describe('información pública de envíos y direcciones por departamento', () => {
  it('publica solo las tarifas activas de una tienda aprobada, sin datos privados', async () => {
    const seller = await weightSeller({ freeOverMinor: '30000' });
    await putRate(seller, { department: '*', priceMinor: '3500' });
    await putRate(seller, { department: '08', priceMinor: '2500', isActive: false });
    await seller.client.patch('/seller/store', {
      pickupEnabled: true,
      pickupInstructions: 'Dato interno: tocar timbre 2',
      businessHours: 'Lun a Vie 9 a 18',
    });
    const slug = (await ctx.prisma.merchant.findUniqueOrThrow({ where: { id: seller.merchantId } }))
      .slug;
    const sf = new TestClient(ctx.app, 'storefront');
    const res = await sf.get(`/merchants/${slug}/shipping`);
    expect(res.status).toBe(200);
    expect(res.body.rates.map((r: { department: string }) => r.department)).toEqual(['15', '*']);
    expect(res.body.rates[0]).toMatchObject({
      departmentName: 'Lima',
      priceMinor: '1500',
      baseWeightGrams: 1000,
      extraPerKgMinor: '400',
      maxWeightGrams: 5000,
      freeOverMinor: '30000',
    });
    expect(res.body).toMatchObject({ pickup: true, pickupHours: 'Lun a Vie 9 a 18' });
    // La tarifa inactiva y las indicaciones/dirección internas no se publican.
    expect(JSON.stringify(res.body)).not.toContain('Cusco');
    expect(JSON.stringify(res.body)).not.toContain('timbre');
    expect(JSON.stringify(res.body)).not.toContain('Av. de Prueba');
    // Tienda inexistente o no aprobada: 404.
    expect((await sf.get('/merchants/no-existe-xyz/shipping')).status).toBe(404);
    const draft = await registerDraft();
    expect((await sf.get(`/merchants/${draft}/shipping`)).status).toBe(404);
  });

  it('una dirección a nivel de departamento (DD0000) cotiza con la tarifa de ese departamento', async () => {
    const seller = await weightSeller();
    await putRate(seller, { department: '*', priceMinor: '4200' });
    const item = await itemWith(seller, { weightGrams: 300 });
    const buyer = await quickBuyer(ctx, 'dep');
    await addToCart(buyer, item.listingId, 1);
    const mk = async (ubigeo: string) => {
      const r = await buyer.client.post('/me/addresses', {
        recipientName: 'Ana Quispe',
        phone: '+51 987 654 321',
        ubigeo,
        addressLine: 'Av. Sol 100, Wanchaq, Cusco',
        reference: null,
        isDefault: false,
      });
      expect(r.status).toBe(201);
      return r.body.id as string;
    };
    const lima = (await quoteFor(buyer, await mk('150000'))).body.groups[0];
    expect(lima.shippingMinor).toBe('1500');
    const cusco = await mk('080000');
    expect(
      (await buyer.client.get('/me/addresses')).body.find((a: { id: string }) => a.id === cusco)
        .department,
    ).toBe('Cusco');
    expect((await quoteFor(buyer, cusco)).body.groups[0].shippingMinor).toBe('4200');
    // Un código de departamento que no existe se rechaza.
    expect(
      (
        await buyer.client.post('/me/addresses', {
          recipientName: 'Ana',
          phone: '+51 987 654 321',
          ubigeo: '990000',
          addressLine: 'Av. Sol 100',
          reference: null,
          isDefault: false,
        })
      ).status,
    ).toBe(400);
  });
});

async function registerDraft(): Promise<string> {
  const email = `draft-${Date.now()}@example.test`;
  const user = await ctx.prisma.user.create({
    data: {
      email,
      emailNormalized: email,
      passwordHash: 'x',
      displayName: 'Borrador',
      emailVerifiedAt: new Date(),
    },
  });
  const slug = uniqueSlug('borrador');
  await ctx.prisma.merchant.create({
    data: {
      type: 'THIRD_PARTY',
      name: 'Borrador',
      slug,
      contactEmail: email,
      contactPhone: '+51 999 999 999',
      createdById: user.id,
    },
  });
  return slug;
}
