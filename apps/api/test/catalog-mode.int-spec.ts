import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PASSWORD,
  PNG,
  TestClient,
  adminClient,
  login,
  makeCategory,
  registerVerified,
  startTestApp,
  uniqueEmail,
  uniqueSlug,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let readOnly: TestClient;
let categoryId: string;

beforeAll(async () => {
  ctx = await startTestApp({
    SALES_MODE: 'catalog',
    CATALOG_MODERATION: 'off',
    SELLER_SIGNUP: 'invite',
    OIDC_PROVIDER: 'fake',
    PLATFORM_WHATSAPP: '51999000111',
  });
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  readOnly = await adminClient(ctx, 'READ_ONLY');
  categoryId = await makeCategory(ops, 'Vitrina');
});
afterAll(async () => {
  await ctx.close();
});

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

async function createBusiness(over: Record<string, unknown> = {}) {
  const email = uniqueEmail('owner');
  const res = await ops.post('/admin/merchants', {
    name: `Negocio ${uniqueSlug('n')}`,
    ownerName: 'Rosa Quispe',
    ownerEmail: email,
    contactPhone: '+51 999 111 222',
    ...over,
  });
  return { res, email };
}

/** Crea un negocio, activa la cuenta con el enlace y devuelve el cliente del titular con su sesión abierta. */
async function activeBusiness(over: Record<string, unknown> = {}) {
  const { res, email } = await createBusiness(over);
  expect(res.status).toBe(201);
  const client = new TestClient(ctx.app, 'seller');
  const done = await client.post('/auth/account/setup', {
    token: tokenOf(res.body.setupUrl),
    password: PASSWORD,
    acceptTerms: true,
  });
  expect(done.status).toBe(200);
  return {
    client,
    email,
    merchantId: res.body.merchantId as string,
    slug: res.body.slug as string,
  };
}

describe('registro cerrado: los negocios los crea el administrador', () => {
  it('no hay registro público de vendedores (correo, creación de tienda ni Google)', async () => {
    const anon = new TestClient(ctx.app, 'seller');
    const reg = await anon.post('/auth/register', {
      email: uniqueEmail('self'),
      password: PASSWORD,
      displayName: 'Intruso',
      audience: 'SELLER',
    });
    expect(reg.status).toBe(403);
    expect(reg.body.error.code).toBe('SIGNUP_CLOSED');
    // Compradores sí pueden registrarse.
    const buyer = await new TestClient(ctx.app, 'storefront').post('/auth/register', {
      email: uniqueEmail('buyer'),
      password: PASSWORD,
      displayName: 'Comprador',
      audience: 'STOREFRONT',
    });
    expect(buyer.status).toBe(202);
    // Un usuario cualquiera no puede crear su propia tienda.
    const email = uniqueEmail('nuevo');
    await registerVerified(ctx, email, 'STOREFRONT');
    const c = await login(ctx, email, 'SELLER');
    const create = await c.post(
      '/seller/merchants',
      {
        name: 'Mi tienda',
        slug: uniqueSlug('x'),
        contactEmail: 'a@example.test',
        contactPhone: '+51 999 888 777',
      },
      { 'idempotency-key': uniqueSlug('k') },
    );
    expect(create.status).toBe(403);
    expect(create.body.error.code).toBe('SIGNUP_CLOSED');
    // Google no abre cuentas de negocio nuevas.
    const g = await anon.get('/auth/google/start?audience=SELLER');
    const a = new URL(g.headers.location as string, 'http://x');
    const consent = await anon.get(
      `/auth/google/fake/consent?${new URLSearchParams({
        email: uniqueEmail('g-new'),
        verified: '1',
        state: a.searchParams.get('state')!,
        nonce: a.searchParams.get('nonce')!,
        challenge: a.searchParams.get('challenge')!,
      }).toString()}`,
    );
    const cb = new URL(consent.headers.location as string, 'http://x');
    const done = await anon.get(`/auth/google/callback${cb.search}`);
    expect(done.headers.location).toContain('error=google_invite_only');
    expect(anon.cookieNames()).not.toContain('mp_seller');
  });

  it('configuración pública: modo vitrina, registro por invitación y WhatsApp de la plataforma', async () => {
    const cfg = (await new TestClient(ctx.app, 'storefront').get('/public/config')).body;
    expect(cfg).toMatchObject({
      salesMode: 'catalog',
      sellerSignup: 'invite',
      platformWhatsapp: '51999000111',
    });
  });
});

describe('el administrador crea un negocio y envía un enlace de activación', () => {
  it('crea el negocio aprobado, el titular sin contraseña y encola el correo con el enlace', async () => {
    const { res, email } = await createBusiness({ whatsappNumber: '999 222 333' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ownerHadAccount: false, ownerEmail: email });
    expect(res.body.setupUrl).toMatch(/\/activar\?token=/);
    const m = await ctx.prisma.merchant.findUniqueOrThrow({ where: { id: res.body.merchantId } });
    expect(m).toMatchObject({
      status: 'APPROVED',
      type: 'THIRD_PARTY',
      whatsappNumber: '51999222333',
      termsAcceptedAt: null,
    });
    const owner = await ctx.prisma.user.findUniqueOrThrow({ where: { emailNormalized: email } });
    expect(owner).toMatchObject({ hasPassword: false, emailVerifiedAt: null });
    expect(
      await ctx.prisma.merchantMember.count({
        where: { merchantId: m.id, userId: owner.id, role: 'OWNER', status: 'ACTIVE' },
      }),
    ).toBe(1);
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'AccountSetupRequested', aggregateId: owner.id },
      }),
    ).toBe(1);
    // El token no queda en claro en el outbox ni en la base.
    const ev = await ctx.prisma.outboxEvent.findFirstOrThrow({
      where: { eventType: 'AccountSetupRequested', aggregateId: owner.id },
    });
    expect(JSON.stringify(ev.payload)).not.toContain(tokenOf(res.body.setupUrl));
    expect(
      await ctx.prisma.userToken.count({ where: { userId: owner.id, purpose: 'ACCOUNT_SETUP' } }),
    ).toBe(1);
    // Auditado.
    expect(
      await ctx.prisma.auditLog.count({
        where: { merchantId: m.id, action: 'merchant.created_by_admin' },
      }),
    ).toBe(1);
  });

  it('valida los datos y solo el backoffice con permiso crea negocios', async () => {
    const body = {
      name: 'Tienda X',
      ownerName: 'Ana',
      ownerEmail: uniqueEmail('v'),
      contactPhone: '+51 999 111 222',
    };
    expect(
      (await ops.post('/admin/merchants', { ...body, ownerEmail: 'no-es-correo' })).status,
    ).toBe(400);
    expect((await ops.post('/admin/merchants', { ...body, name: 'x' })).status).toBe(400);
    expect((await ops.post('/admin/merchants', { ...body, whatsappNumber: 'abc' })).status).toBe(
      400,
    );
    expect((await readOnly.post('/admin/merchants', body)).status).toBe(403);
    expect((await new TestClient(ctx.app, 'seller').post('/admin/merchants', body)).status).toBe(
      401,
    );
    // Identificador repetido.
    const slug = uniqueSlug('dup');
    expect(
      (await ops.post('/admin/merchants', { ...body, ownerEmail: uniqueEmail('d1'), slug })).status,
    ).toBe(201);
    expect(
      (await ops.post('/admin/merchants', { ...body, ownerEmail: uniqueEmail('d2'), slug })).status,
    ).toBe(409);
  });

  it('el titular activa con el enlace: define su contraseña, entra directo y el enlace es de un solo uso', async () => {
    const { res, email } = await createBusiness();
    const token = tokenOf(res.body.setupUrl);
    const anon = new TestClient(ctx.app, 'seller');
    const preview = await anon.post('/auth/account/setup/preview', { token });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ displayName: 'Rosa Quispe', email });
    expect(preview.body.businesses).toHaveLength(1);
    expect((await anon.post('/auth/account/setup/preview', { token: 'x'.repeat(40) })).status).toBe(
      400,
    );
    // Contraseña débil / sin aceptar términos.
    expect(
      (await anon.post('/auth/account/setup', { token, password: 'corta', acceptTerms: true }))
        .status,
    ).toBe(400);
    expect(
      (await anon.post('/auth/account/setup', { token, password: PASSWORD, acceptTerms: false }))
        .status,
    ).toBe(400);
    const done = await anon.post('/auth/account/setup', {
      token,
      password: PASSWORD,
      acceptTerms: true,
    });
    expect(done.status).toBe(200);
    expect(anon.cookieNames()).toContain('mp_seller');
    // Ya está dentro de su panel con su negocio.
    const mine = await anon.get('/seller/merchants/current');
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({ status: 'APPROVED', myRole: 'OWNER' });
    expect(mine.body.termsAcceptedAt).not.toBeNull();
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { emailNormalized: email } });
    expect(user).toMatchObject({ hasPassword: true });
    expect(user.emailVerifiedAt).not.toBeNull();
    // Un solo uso.
    expect(
      (
        await new TestClient(ctx.app, 'seller').post('/auth/account/setup', {
          token,
          password: PASSWORD,
          acceptTerms: true,
        })
      ).status,
    ).toBe(400);
    // Y ya puede ingresar con su contraseña.
    expect((await login(ctx, email, 'SELLER')).cookieNames()).toContain('mp_seller');
    // Un enlace nuevo ya no corresponde: el titular ya activó su cuenta.
    expect(
      (await ops.post(`/admin/merchants/${res.body.merchantId}/setup-link`, { sendEmail: false }))
        .status,
    ).toBe(409);
  });

  it('puede reenviar el enlace antes de activar (el anterior deja de valer) y vence', async () => {
    const { res } = await createBusiness();
    const first = tokenOf(res.body.setupUrl);
    const again = await ops.post(`/admin/merchants/${res.body.merchantId}/setup-link`, {
      sendEmail: true,
    });
    expect(again.status).toBe(200);
    const second = tokenOf(again.body.setupUrl);
    expect(second).not.toBe(first);
    expect(
      (
        await new TestClient(ctx.app, 'seller').post('/auth/account/setup', {
          token: first,
          password: PASSWORD,
          acceptTerms: true,
        })
      ).status,
    ).toBe(400);
    // Vencido.
    await ctx.prisma.userToken.updateMany({
      where: {
        tokenHash: (await import('node:crypto')).createHash('sha256').update(second).digest('hex'),
      },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      (
        await new TestClient(ctx.app, 'seller').post('/auth/account/setup', {
          token: second,
          password: PASSWORD,
          acceptTerms: true,
        })
      ).status,
    ).toBe(400);
  });

  it('si el titular ya tiene cuenta con contraseña no se le genera enlace: recibe un aviso para ingresar', async () => {
    const email = uniqueEmail('existing');
    await registerVerified(ctx, email, 'STOREFRONT');
    const res = await ops.post('/admin/merchants', {
      name: `Negocio ${uniqueSlug('e')}`,
      ownerName: 'Ya Tenía',
      ownerEmail: email,
      contactPhone: '+51 999 111 222',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ownerHadAccount: true, setupUrl: null });
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'MerchantAssignedToUser', aggregateId: res.body.merchantId },
      }),
    ).toBe(1);
    const c = await login(ctx, email, 'SELLER');
    expect((await c.get('/seller/merchants/current')).body).toMatchObject({ myRole: 'OWNER' });
  });
});

describe('modo vitrina: publicar sin moderación, ver sin stock y pedir por WhatsApp', () => {
  async function publish(client: TestClient, name: string, price = '12990') {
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
    const variant = await client.post(`/seller/products/${productId}/variants`, {
      attributes: { talla: 'M' },
    });
    expect(variant.status).toBe(201);
    expect((await client.upload(`/seller/products/${productId}/media`, PNG)).status).toBe(201);
    const submit = await client.post(`/seller/products/${productId}/submit`);
    expect(submit.status).toBe(200);
    const product = (await client.get(`/seller/products/${productId}`)).body;
    const listing = await client.post(
      '/seller/listings',
      {
        variantId: product.variants[0].id,
        sellerSku: uniqueSlug('SKU').toUpperCase(),
        priceMinor: price,
      },
      { 'idempotency-key': uniqueSlug('lst') },
    );
    expect(listing.status).toBe(201);
    const listed = await client.post(`/seller/listings/${listing.body.id}/submit`);
    return { productId, slug: product.slug as string, submitted: submit.body, listed };
  }

  it('el negocio publica ficha y oferta sin pasar por moderación y se muestran de inmediato (sin stock)', async () => {
    const biz = await activeBusiness({ whatsappNumber: '+51 988 777 666' });
    const p = await publish(biz.client, `Polera ${uniqueSlug('p')}`);
    expect(p.submitted.status).toBe('APPROVED');
    expect(p.listed.status).toBe(200);
    expect(p.listed.body.status).toBe('ACTIVE');
    // En modo vitrina no tener existencias no oculta la oferta ni se le avisa al vendedor.
    expect(p.listed.body.blockers).toEqual([]);
    expect(
      await ctx.prisma.auditLog.count({
        where: {
          action: 'listing.submit',
          metadata: { path: ['autoPublished'], equals: true },
          merchantId: biz.merchantId,
        },
      }),
    ).toBe(1);
    const sf = new TestClient(ctx.app, 'storefront');
    const pub = await sf.get(`/public/products/${p.slug}`);
    expect(pub.status).toBe(200);
    const offer = pub.body.variants[0].offers[0];
    expect(offer).toMatchObject({ priceMinor: '12990', merchant: { whatsapp: '51988777666' } });
    const list = await sf.get(
      `/public/products?q=${encodeURIComponent(p.slug.split('-')[0]!)}&pageSize=48`,
    );
    expect(list.status).toBe(200);
    expect(list.body.data.some((x: { slug: string }) => x.slug === p.slug)).toBe(true);
    // Editar una ficha publicada no la devuelve a moderación.
    expect((await biz.client.upload(`/seller/products/${p.productId}/media`, PNG)).status).toBe(
      201,
    );
    expect((await biz.client.get(`/seller/products/${p.productId}`)).body.status).toBe('APPROVED');
    expect((await sf.get(`/public/products/${p.slug}`)).status).toBe(200);
  });

  it('el WhatsApp público es el propio del negocio o, si no tiene, su teléfono de contacto; se edita y valida', async () => {
    const biz = await activeBusiness(); // sin WhatsApp propio: usa el teléfono de contacto
    const sf = new TestClient(ctx.app, 'storefront');
    expect((await sf.get(`/merchants/${biz.slug}/public`)).body.whatsapp).toBe('51999111222');
    const set = await biz.client.patch('/seller/store', { whatsappNumber: '+51 955 444 333' });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({
      whatsappNumber: '51955444333',
      publicWhatsapp: '51955444333',
    });
    expect((await sf.get(`/merchants/${biz.slug}/public`)).body.whatsapp).toBe('51955444333');
    expect(
      (await biz.client.patch('/seller/store', { whatsappNumber: 'no es un número' })).status,
    ).toBe(400);
    // Vaciarlo vuelve al teléfono de contacto.
    const cleared = await biz.client.patch('/seller/store', { whatsappNumber: '' });
    expect(cleared.body).toMatchObject({ whatsappNumber: null, publicWhatsapp: '51999111222' });
    // La base solo admite dígitos.
    await expect(
      ctx.prisma.merchant.update({
        where: { id: biz.merchantId },
        data: { whatsappNumber: '+51 99' },
      }),
    ).rejects.toThrow();
  });

  it('las compras en línea están deshabilitadas en el servidor (carrito, cotización y checkout)', async () => {
    const biz = await activeBusiness();
    const p = await publish(biz.client, `Casaca ${uniqueSlug('p')}`);
    const buyerEmail = uniqueEmail('cmp');
    await registerVerified(ctx, buyerEmail, 'STOREFRONT');
    const buyer = await login(ctx, buyerEmail, 'STOREFRONT');
    const listing = (await new TestClient(ctx.app, 'storefront').get(`/public/products/${p.slug}`))
      .body.variants[0].offers[0];
    const add = await buyer.post('/cart/items', { listingId: listing.listingId, quantity: 1 });
    expect(add.status).toBe(409);
    expect(add.body.error.code).toBe('SALES_DISABLED');
    expect(add.body.error.message).toMatch(/WhatsApp/);
    expect(
      (await buyer.post('/checkouts/quote', { addressId: '01a1fad7-f657-755e-89fe-328df7d060a9' }))
        .body.error.code,
    ).toBe('SALES_DISABLED');
    expect(
      (
        await buyer.post(
          '/checkouts',
          { addressId: '01a1fad7-f657-755e-89fe-328df7d060a9' },
          { 'idempotency-key': uniqueSlug('ck-key') },
        )
      ).body.error.code,
    ).toBe('SALES_DISABLED');
  });
});

describe('recuperación de contraseña por audiencia (incluido el backoffice)', () => {
  it('cada audiencia genera su enlace; el backoffice solo para cuentas con rol de plataforma', async () => {
    const buyerEmail = uniqueEmail('rec-b');
    await registerVerified(ctx, buyerEmail, 'STOREFRONT');
    const events = (userId: string) =>
      ctx.prisma.outboxEvent.findMany({
        where: { eventType: 'PasswordResetRequested', aggregateId: userId },
      });
    const buyer = await ctx.prisma.user.findUniqueOrThrow({
      where: { emailNormalized: buyerEmail },
    });
    const sf = new TestClient(ctx.app, 'storefront');
    expect(
      (await sf.post('/auth/password/forgot', { email: buyerEmail, audience: 'STOREFRONT' }))
        .status,
    ).toBe(202);
    expect(await events(buyer.id)).toHaveLength(1);
    expect((await events(buyer.id))[0]!.payload).toMatchObject({ audience: 'STOREFRONT' });
    // Un comprador pidiendo la recuperación del BACKOFFICE: misma respuesta, pero no se envía nada.
    const admin = new TestClient(ctx.app, 'admin');
    expect(
      (await admin.post('/auth/password/forgot', { email: buyerEmail, audience: 'ADMIN' })).status,
    ).toBe(202);
    expect(await events(buyer.id)).toHaveLength(1);
    // Un administrador sí.
    const staff = await ctx.prisma.user.findFirstOrThrow({
      where: { platformRole: 'OPERATIONS_ADMIN' },
    });
    expect(
      (await admin.post('/auth/password/forgot', { email: staff.email, audience: 'ADMIN' })).status,
    ).toBe(202);
    const staffEvents = await events(staff.id);
    expect(staffEvents).toHaveLength(1);
    expect(staffEvents[0]!.payload).toMatchObject({ audience: 'ADMIN' });
    // Y un vendedor por su panel.
    const biz = await activeBusiness();
    const owner = await ctx.prisma.user.findUniqueOrThrow({
      where: { emailNormalized: biz.email },
    });
    expect(
      (
        await new TestClient(ctx.app, 'seller').post('/auth/password/forgot', {
          email: biz.email,
          audience: 'SELLER',
        })
      ).status,
    ).toBe(202);
    expect((await events(owner.id))[0]!.payload).toMatchObject({ audience: 'SELLER' });
  });
});

describe('carga masiva de productos nuevos', () => {
  const csv = (rows: string[]) =>
    ['nombre;categoria;descripcion;sku;precio;variante;stock', ...rows].join('\r\n');

  it('valida en seco, aplica solo lo válido y deja los productos en borrador', async () => {
    const biz = await activeBusiness();
    const tag = uniqueSlug('p').slice(0, 8).toUpperCase();
    const cat = `Cat ${tag}`;
    await makeCategory(ops, cat);
    const file = csv([
      `Camisa Andina ${tag};${cat};Camisa de algodón nativo para uso diario;CAM-${tag}-S;49,90;Talla: S;`,
      `Camisa Andina ${tag};${cat};Camisa de algodón nativo para uso diario;CAM-${tag}-M;49,90;Talla: M;`,
      `Gorro ${tag};${cat};Gorro tejido a mano en alpaca;GOR-${tag};25;;`,
      `Producto roto ${tag};NoExiste;Descripción suficiente del producto;ROTO-${tag};10;;`,
      `Producto sin precio ${tag};${cat};Descripción suficiente del producto;SP-${tag};abc;;`,
    ]);

    const dry = await biz.client.post('/seller/bulk/products', { csv: file, dryRun: true });
    expect(dry.status).toBe(200);
    expect(dry.body).toMatchObject({ dryRun: true, total: 5, ok: 3, errors: 2, products: 2 });
    expect(dry.body.rows[3].error).toContain('categoría');
    expect(dry.body.rows[4].error).toContain('Precio');
    // En seco no se crea nada.
    expect(await ctx.prisma.product.count({ where: { ownerMerchantId: biz.merchantId } })).toBe(0);

    const done = await biz.client.post('/seller/bulk/products', { csv: file, dryRun: false });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ dryRun: false, ok: 3, errors: 2, products: 2 });
    const products = await ctx.prisma.product.findMany({
      where: { ownerMerchantId: biz.merchantId },
      include: { variants: true },
    });
    expect(products).toHaveLength(2);
    // Sin imagen no se publican: quedan en borrador para completar la ficha.
    expect(products.every((p) => p.status === 'DRAFT')).toBe(true);
    expect(products.find((p) => p.name.startsWith('Camisa'))!.variants).toHaveLength(2);
    const listings = await ctx.prisma.listing.findMany({ where: { merchantId: biz.merchantId } });
    expect(listings).toHaveLength(3);
    expect(listings.find((l) => l.sellerSku === `GOR-${tag}`)!.priceMinor).toBe(2500n);

    // Repetir el archivo: los SKU ya existen.
    const again = await biz.client.post('/seller/bulk/products', { csv: file, dryRun: true });
    expect(again.body.ok).toBe(0);
    expect(again.body.rows[0].error).toContain('SKU');
  });

  it('exige las columnas de la plantilla y respeta los permisos', async () => {
    const biz = await activeBusiness();
    const bad = await biz.client.post('/seller/bulk/products', {
      csv: 'sku;precio\r\nA1;10',
      dryRun: true,
    });
    expect(bad.status).toBe(400);
    const anon = await new TestClient(ctx.app, 'seller').post('/seller/bulk/products', {
      csv: csv([]),
      dryRun: true,
    });
    expect([401, 403]).toContain(anon.status);
  });

  it('un producto con varias filas necesita variante en todas', async () => {
    const biz = await activeBusiness();
    const cat = `Cat ${uniqueSlug('q')}`;
    await makeCategory(ops, cat);
    const file = csv([
      `Poncho X;${cat};Poncho de alpaca tejido a mano;PX-1;100;;`,
      `Poncho X;${cat};Poncho de alpaca tejido a mano;PX-2;100;;`,
    ]);
    const res = await biz.client.post('/seller/bulk/products', { csv: file, dryRun: true });
    expect(res.body.ok).toBe(0);
    expect(res.body.rows[1].error).toContain('variante');
  });
});
