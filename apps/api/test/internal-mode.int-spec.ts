import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PASSWORD,
  PNG,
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
let categoryId: string;

beforeAll(async () => {
  ctx = await startTestApp({
    SALES_MODE: 'catalog',
    CATALOG_MODERATION: 'off',
    SELLER_SIGNUP: 'invite',
    PLATFORM_WHATSAPP: '51999000111',
  });
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  categoryId = await makeCategory(ops, 'Interno');
});
afterAll(async () => {
  await ctx.close();
});

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

async function business() {
  const res = await ops.post('/admin/merchants', {
    name: `Negocio ${uniqueSlug('i')}`,
    ownerName: 'Rosa Quispe',
    ownerEmail: uniqueEmail('owner'),
    contactPhone: '+51 999 111 222',
  });
  expect(res.status).toBe(201);
  const client = new TestClient(ctx.app, 'seller');
  const done = await client.post('/auth/account/setup', {
    token: tokenOf(res.body.setupUrl),
    password: PASSWORD,
    acceptTerms: true,
  });
  expect(done.status).toBe(200);
  return { client, slug: res.body.slug as string, merchantId: res.body.merchantId as string };
}

/** Publica una ficha con imagen y oferta activa; devuelve sus identificadores públicos. */
async function publish(client: TestClient, name: string) {
  const created = await client.post(
    '/seller/products',
    {
      name,
      description: 'Descripción de prueba suficientemente larga.',
      categoryId,
      brandId: null,
    },
    { 'idempotency-key': uniqueSlug('prod') },
  );
  expect(created.status).toBe(201);
  const productId = created.body.id as string;
  expect(
    (await client.post(`/seller/products/${productId}/variants`, { attributes: { talla: 'M' } }))
      .status,
  ).toBe(201);
  expect((await client.upload(`/seller/products/${productId}/media`, PNG)).status).toBe(201);
  expect((await client.post(`/seller/products/${productId}/submit`)).status).toBe(200);
  const product = (await client.get(`/seller/products/${productId}`)).body;
  const listing = await client.post(
    '/seller/listings',
    {
      variantId: product.variants[0].id,
      sellerSku: uniqueSlug('SKU').toUpperCase(),
      priceMinor: '12990',
    },
    { 'idempotency-key': uniqueSlug('lst') },
  );
  expect(listing.status).toBe(201);
  expect((await client.post(`/seller/listings/${listing.body.id}/submit`)).status).toBe(200);
  return {
    productId,
    slug: product.slug as string,
    mediaId: product.media[0].id as string,
    word: name.split(' ')[0]!,
  };
}

const visitor = () => new TestClient(ctx.app, 'storefront');

/** Todo lo que el público puede ver o tocar de un negocio y de su producto. */
async function publicSurface(slug: string, p: { slug: string; mediaId: string; word: string }) {
  const sf = visitor();
  const merchants = await sf.get('/merchants/public');
  const search = await sf.get(`/public/products?q=${encodeURIComponent(p.word)}&pageSize=48`);
  return {
    inList: (merchants.body as { slug: string }[]).some((m) => m.slug === slug),
    store: (await sf.get(`/merchants/${slug}/public`)).status,
    logo: (await sf.get(`/merchants/${slug}/logo`)).status,
    shipping: (await sf.get(`/merchants/${slug}/shipping`)).status,
    product: (await sf.get(`/public/products/${p.slug}`)).status,
    media: (await sf.get(`/public/media/${p.mediaId}`)).status,
    inSearch: (search.body.data as { slug: string }[]).some((x) => x.slug === p.slug),
    merchantFacet: ((search.body.facets?.merchants ?? []) as { slug: string }[]).some(
      (m) => m.slug === slug,
    ),
    inquiry: (
      await sf.post(`/merchants/${slug}/inquiries`, { name: 'Curioso', phone: '955111222' })
    ).status,
  };
}

describe('modo interno: negocio sin tienda pública', () => {
  it('por defecto el negocio es público; al apagar la tienda no se filtra nada y al volver a encender reaparece', async () => {
    const biz = await business();
    const p = await publish(biz.client, `Poncho${uniqueSlug('x').replace(/\W/g, '')}`);

    const visible = await publicSurface(biz.slug, p);
    expect(visible).toMatchObject({
      inList: true,
      store: 200,
      product: 200,
      media: 200,
      inSearch: true,
      merchantFacet: true,
      inquiry: 200,
    });

    const off = await biz.client.patch('/seller/store', { publicStoreEnabled: false });
    expect(off.status).toBe(200);
    expect(off.body.publicStoreEnabled).toBe(false);
    expect((await biz.client.get('/seller/merchants/current')).body.publicStoreEnabled).toBe(false);

    const hidden = await publicSurface(biz.slug, p);
    expect(hidden).toEqual({
      inList: false,
      store: 404,
      logo: 404,
      shipping: 404,
      product: 404,
      media: 404,
      inSearch: false,
      merchantFacet: false,
      inquiry: 404,
    });

    // El negocio sigue operando su panel con normalidad.
    expect((await biz.client.get(`/seller/products/${p.productId}`)).status).toBe(200);
    expect((await biz.client.get('/seller/listings')).body.data).toHaveLength(1);
    expect((await biz.client.get('/seller/customers')).status).toBe(200);

    const on = await biz.client.patch('/seller/store', { publicStoreEnabled: true });
    expect(on.body.publicStoreEnabled).toBe(true);
    expect((await publicSurface(biz.slug, p)).inSearch).toBe(true);
  });

  it('apagar la tienda de un negocio no afecta a los demás', async () => {
    const a = await business();
    const b = await business();
    const pa = await publish(a.client, `Casaca${uniqueSlug('a').replace(/\W/g, '')}`);
    const pb = await publish(b.client, `Chalina${uniqueSlug('b').replace(/\W/g, '')}`);
    await a.client.patch('/seller/store', { publicStoreEnabled: false });
    expect((await publicSurface(a.slug, pa)).product).toBe(404);
    expect(await publicSurface(b.slug, pb)).toMatchObject({ inList: true, product: 200 });
  });

  it('solo quien puede editar la tienda cambia la visibilidad', async () => {
    const biz = await business();
    const anon = new TestClient(ctx.app, 'seller');
    expect([401, 403]).toContain(
      (await anon.patch('/seller/store', { publicStoreEnabled: false })).status,
    );
    expect(
      await ctx.prisma.auditLog.count({
        where: { merchantId: biz.merchantId, action: 'store.update' },
      }),
    ).toBe(0);
    await biz.client.patch('/seller/store', { publicStoreEnabled: false });
    expect(
      await ctx.prisma.auditLog.count({
        where: { merchantId: biz.merchantId, action: 'store.update' },
      }),
    ).toBe(1);
  });
});
