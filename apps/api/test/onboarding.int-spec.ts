import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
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
  nextDni,
  placeCheckout,
  quickBuyer,
  registerVerified,
  setShippingRate,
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
  ctx = await startTestApp({ OIDC_PROVIDER: 'fake' });
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  readOnly = await adminClient(ctx, 'READ_ONLY');
  categoryId = await makeCategory(ops, 'Onboarding');
});
afterAll(async () => {
  await ctx.close();
});

async function newSeller(slug: string, kind?: string) {
  const email = uniqueEmail(slug);
  const userId = await registerVerified(ctx, email, 'SELLER');
  const client = await login(ctx, email, 'SELLER');
  const created = await client.post(
    '/seller/merchants',
    {
      name: `Tienda ${slug}`,
      slug,
      contactEmail: 'contacto@example.test',
      contactPhone: '+51 999 888 777',
      ...(kind ? { sellerKind: kind } : {}),
    },
    { 'idempotency-key': `key-${slug}` },
  );
  return { client, userId, email, created };
}

const addressAndTerms = {
  address: { ubigeo: '150101', addressLine: 'Av. de Prueba 123', reference: null },
  acceptTerms: true,
};

describe('alta del vendedor sin RUC ni documentos', () => {
  it('guarda el tipo de vendedor y el progreso del asistente (el progreso solo avanza)', async () => {
    const s = await newSeller(uniqueSlug('ob-kind'), 'ONLINE_STORE');
    expect(s.created.status).toBe(201);
    expect(s.created.body).toMatchObject({
      sellerKind: 'ONLINE_STORE',
      verificationLevel: 'UNVERIFIED',
      canSell: false,
      identityDoc: null,
      onboardingStep: 0,
    });
    expect(
      (await s.client.patch('/seller/merchants/current', { onboardingStep: 2 })).body,
    ).toMatchObject({
      onboardingStep: 2,
    });
    // Retroceder no pisa el avance guardado.
    expect(
      (await s.client.patch('/seller/merchants/current', { onboardingStep: 1 })).body,
    ).toMatchObject({
      onboardingStep: 2,
    });
    expect((await s.client.patch('/seller/merchants/current', { onboardingStep: 9 })).status).toBe(
      400,
    );
    expect(
      (await s.client.patch('/seller/merchants/current', { sellerKind: 'EMPRESA' })).status,
    ).toBe(400);
    expect(
      (await s.client.patch('/seller/merchants/current', { sellerKind: 'BUSINESS' })).body
        .sellerKind,
    ).toBe('BUSINESS');
  });

  it('puede enviar a revisión SIN perfil tributario ni documento (solo lo mínimo)', async () => {
    const s = await newSeller(uniqueSlug('ob-min'));
    const before = (await s.client.get('/seller/merchants/current/capabilities')).body;
    expect(before.canSubmit).toBe(false);
    expect(before.submitChecklist.map((c: { key: string }) => c.key)).toEqual(['email', 'profile']);
    await s.client.patch('/seller/merchants/current', addressAndTerms);
    const caps = (await s.client.get('/seller/merchants/current/capabilities')).body;
    expect(caps.canSubmit).toBe(true);
    const submit = await s.client.post('/seller/merchants/current/submit');
    expect(submit.status).toBe(200);
    expect(submit.body.status).toBe('IN_REVIEW');
    expect(submit.body.taxProfile).toBeNull();
    expect(submit.body.identityDoc).toBeNull();
  });

  it('los documentos de respaldo ya no son obligatorios', async () => {
    const s = await newSeller(uniqueSlug('ob-docs'));
    const docs = (await s.client.get('/seller/documents')).body;
    expect(docs.checklist.every((c: { required: boolean }) => !c.required)).toBe(true);
  });
});

describe('documento de identidad opcional: «por verificar»', () => {
  it('valida el formato, queda PENDING y no verifica nada por sí solo', async () => {
    const s = await newSeller(uniqueSlug('ob-id'));
    for (const bad of [
      { type: 'DNI', number: '1234567' },
      { type: 'DNI', number: 'ABCDEFGH' },
      { type: 'RUC', number: '12345678901' },
      { type: 'CE', number: '123' },
      { type: 'PASAPORTE', number: '12345678' },
    ]) {
      expect((await s.client.put('/seller/merchants/current/identity', bad)).status).toBe(400);
    }
    const dni = nextDni();
    const ok = await s.client.put('/seller/merchants/current/identity', {
      type: 'DNI',
      number: dni,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.identityDoc).toMatchObject({ type: 'DNI', number: dni, status: 'PENDING' });
    expect(ok.body.verificationLevel).toBe('UNVERIFIED');
    expect(ok.body.canSell).toBe(false);
    // Reenviar el mismo documento es idempotente.
    expect(
      (await s.client.put('/seller/merchants/current/identity', { type: 'DNI', number: dni }))
        .status,
    ).toBe(200);
    expect(
      await ctx.prisma.auditLog.count({
        where: { merchantId: ok.body.id, action: 'merchant.identity_submitted' },
      }),
    ).toBe(1);
    // El número nunca queda en la auditoría.
    const audit = await ctx.prisma.auditLog.findMany({ where: { merchantId: ok.body.id } });
    expect(JSON.stringify(audit)).not.toContain(dni);
    // Mientras está por verificar se puede retirar.
    const removed = await s.client.delete('/seller/merchants/current/identity');
    expect(removed.status).toBe(200);
    expect(removed.body.identityDoc).toBeNull();
  });

  it('solo un admin con permiso lo verifica; rechazar exige motivo; cambiar el número invalida la verificación', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ob-rev'), { verify: false });
    const dni = nextDni();
    await seller.client.put('/seller/merchants/current/identity', { type: 'DNI', number: dni });
    // Sin permiso (solo lectura) y sin sesión.
    expect(
      (
        await readOnly.post(`/admin/merchants/${seller.merchantId}/identity`, {
          decision: 'VERIFIED',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await seller.client.post(`/admin/merchants/${seller.merchantId}/identity`, {
          decision: 'VERIFIED',
        })
      ).status,
    ).toBe(401);
    // Rechazo sin motivo.
    expect(
      (await ops.post(`/admin/merchants/${seller.merchantId}/identity`, { decision: 'REJECTED' }))
        .status,
    ).toBe(409);
    const rejected = await ops.post(`/admin/merchants/${seller.merchantId}/identity`, {
      decision: 'REJECTED',
      reason: 'La foto del documento no se lee',
    });
    expect(rejected.body).toMatchObject({
      identityDocStatus: 'REJECTED',
      verificationLevel: 'UNVERIFIED',
    });
    const afterReject = (await seller.client.get('/seller/merchants/current')).body;
    expect(afterReject.identityDoc).toMatchObject({
      status: 'REJECTED',
      reviewNote: 'La foto del documento no se lee',
    });
    // Corregir y volver a enviar: otra vez «por verificar».
    const fixed = nextDni();
    await seller.client.put('/seller/merchants/current/identity', { type: 'DNI', number: fixed });
    expect((await seller.client.get('/seller/merchants/current')).body.identityDoc.status).toBe(
      'PENDING',
    );

    const verified = await ops.post(`/admin/merchants/${seller.merchantId}/identity`, {
      decision: 'VERIFIED',
    });
    expect(verified.body).toMatchObject({
      identityDocStatus: 'VERIFIED',
      verificationLevel: 'IDENTITY_VERIFIED',
    });
    // Repetir la decisión no duplica auditoría ni correos.
    await ops.post(`/admin/merchants/${seller.merchantId}/identity`, { decision: 'VERIFIED' });
    expect(
      await ctx.prisma.auditLog.count({
        where: { merchantId: seller.merchantId, action: 'merchant.identity_verified' },
      }),
    ).toBe(1);
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'MerchantIdentityReviewed', aggregateId: seller.merchantId },
      }),
    ).toBe(2); // el rechazo y la verificación; repetir la decisión no suma un tercero
    const mine = (await seller.client.get('/seller/merchants/current')).body;
    expect(mine).toMatchObject({ verificationLevel: 'IDENTITY_VERIFIED', canSell: true });
    // Un documento verificado no se retira...
    expect((await seller.client.delete('/seller/merchants/current/identity')).status).toBe(409);
    // ...y cambiarlo exige revisión nueva y baja el nivel.
    const changed = await seller.client.put('/seller/merchants/current/identity', {
      type: 'DNI',
      number: nextDni(),
    });
    expect(changed.body).toMatchObject({ verificationLevel: 'UNVERIFIED', canSell: false });
    expect(changed.body.identityDoc.status).toBe('PENDING');
  });

  it('el admin ve el documento enmascarado y alerta de duplicados; el listado filtra por nivel', async () => {
    const dni = nextDni();
    const a = await newSeller(uniqueSlug('ob-dupa'));
    const b = await newSeller(uniqueSlug('ob-dupb'));
    await a.client.put('/seller/merchants/current/identity', { type: 'DNI', number: dni });
    await b.client.put('/seller/merchants/current/identity', { type: 'DNI', number: dni });
    const detail = (await ops.get(`/admin/merchants/${a.created.body.id}`)).body;
    expect(detail.identityDocStatus).toBe('PENDING');
    expect(detail.identityDoc).toMatchObject({
      type: 'DNI',
      numberMasked: `${dni.slice(0, 2)}****${dni.slice(-2)}`,
      otherMerchantsWithSameDoc: 1,
    });
    const filtered = await ops.get('/admin/merchants?verification=UNVERIFIED&pageSize=100');
    expect(filtered.status).toBe(200);
    expect(
      filtered.body.data.every(
        (m: { verificationLevel: string }) => m.verificationLevel === 'UNVERIFIED',
      ),
    ).toBe(true);
    expect(filtered.body.data.some((m: { id: string }) => m.id === a.created.body.id)).toBe(true);
  });

  it('un RUC verificado por el admin sube el nivel a «Negocio verificado»', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ob-ruc'), { verify: false });
    const profile = await ctx.prisma.merchantTaxProfile.findFirstOrThrow({
      where: { merchantId: seller.merchantId },
    });
    const finance = await adminClient(ctx, 'FINANCE_ADMIN');
    const res = await finance.post(`/admin/billing/issuers/${profile.id}/verify`, {});
    expect(res.status).toBe(200);
    expect((await seller.client.get('/seller/merchants/current')).body).toMatchObject({
      verificationLevel: 'BUSINESS_VERIFIED',
      canSell: true,
    });
  });
});

describe('sin verificar: muestra catálogo pero no vende', () => {
  it('la oferta es visible y marcada como no comprable; carrito y checkout la rechazan hasta verificar', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ob-sell'), { verify: false });
    await setShippingRate(seller, '15', '1000');
    const item = await approvedProduct(ops, seller, categoryId, 'Producto de catálogo');
    const { listingId } = await activeListing(ops, seller, item, { priceMinor: '3000', stock: 5 });

    const storefront = new TestClient(ctx.app, 'storefront');
    const pub = await storefront.get(`/public/products/${item.slug}`);
    expect(pub.status).toBe(200);
    const offer = pub.body.variants[0].offers[0];
    expect(offer).toMatchObject({
      listingId,
      purchasable: false,
      merchant: { verificationLevel: 'UNVERIFIED' },
    });
    const slug = (await ctx.prisma.merchant.findUniqueOrThrow({ where: { id: seller.merchantId } }))
      .slug;
    const store = (await storefront.get(`/merchants/${slug}/public`)).body;
    expect(store).toMatchObject({ verificationLevel: 'UNVERIFIED', acceptsOrders: false });

    const buyer = await quickBuyer(ctx, 'ob-sell');
    const add = await buyer.client.post('/cart/items', { listingId, quantity: 1 });
    expect(add.status).toBe(409);
    // Aunque algo llegara al carrito, el checkout lo vuelve a validar en el servidor.
    const addressId = await makeAddress(buyer);
    const blocked = await placeCheckout(buyer, addressId);
    expect(blocked.status).toBeGreaterThanOrEqual(400);

    // Se verifica la identidad: ahora sí vende, sin cambiar nada más.
    const dni = nextDni();
    await seller.client.put('/seller/merchants/current/identity', { type: 'DNI', number: dni });
    await ops.post(`/admin/merchants/${seller.merchantId}/identity`, { decision: 'VERIFIED' });
    const pub2 = await storefront.get(`/public/products/${item.slug}`);
    expect(pub2.body.variants[0].offers[0]).toMatchObject({
      purchasable: true,
      merchant: { verificationLevel: 'IDENTITY_VERIFIED' },
    });
    await addToCart(buyer, listingId, 1);
    const ok = await placeCheckout(buyer, addressId);
    expect(ok.status).toBe(201);
  });

  it('la reserva atómica también bloquea si el comercio se desverifica entre el carrito y el pago', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ob-race'));
    await setShippingRate(seller, '15', '1000');
    const item = await approvedProduct(ops, seller, categoryId, 'Producto carrera');
    const { listingId } = await activeListing(ops, seller, item, { priceMinor: '2000', stock: 5 });
    const buyer = await quickBuyer(ctx, 'ob-race');
    await addToCart(buyer, listingId, 1);
    const addressId = await makeAddress(buyer);
    // Se invalida la verificación (cambio del documento) justo antes de pagar.
    await seller.client.put('/seller/merchants/current/identity', {
      type: 'DNI',
      number: nextDni(),
    });
    const res = await placeCheckout(buyer, addressId);
    expect(res.status).toBe(409);
    expect(
      await ctx.prisma.inventoryReservation.count({ where: { listingId, status: 'ACTIVE' } }),
    ).toBe(0);
  });
});

describe('Continuar con Google (IdP simulado)', () => {
  /** Recorre el flujo como lo haría el navegador: start → autorizar (consentimiento falso) → callback. */
  async function google(
    client: TestClient,
    audience: 'STOREFRONT' | 'SELLER',
    profile: { email: string; name?: string; verified?: boolean },
    returnTo?: string,
  ) {
    const start = await client.get(
      `/auth/google/start?audience=${audience}${returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : ''}`,
    );
    expect(start.status).toBe(302);
    const authorize = new URL(start.headers.location as string, 'http://x');
    expect(authorize.pathname).toBe('/api/v1/auth/google/fake/authorize');
    const consent = await client.get(
      `/auth/google/fake/consent?${new URLSearchParams({
        email: profile.email,
        name: profile.name ?? '',
        ...(profile.verified === false ? {} : { verified: '1' }),
        state: authorize.searchParams.get('state')!,
        nonce: authorize.searchParams.get('nonce')!,
        challenge: authorize.searchParams.get('challenge')!,
      }).toString()}`,
    );
    expect(consent.status).toBe(302);
    const cb = new URL(consent.headers.location as string, 'http://x');
    return client.get(`/auth/google/callback${cb.search}`);
  }

  it('crea la cuenta (sin contraseña), abre sesión y vuelve a la ruta pedida', async () => {
    const email = uniqueEmail('g-new');
    const client = new TestClient(ctx.app, 'storefront');
    const res = await google(
      client,
      'STOREFRONT',
      { email, name: 'Rosa Google' },
      '/cuenta/pedidos',
    );
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('http://127.0.0.1:3410/cuenta/pedidos');
    expect(client.cookieNames()).toContain('mp_sf');
    const me = await client.get('/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      email,
      displayName: 'Rosa Google',
      emailVerified: true,
      hasPassword: false,
      googleLinked: true,
    });
    // Una cuenta de Google no sirve para entrar por contraseña (el hash es aleatorio).
    expect(
      (
        await new TestClient(ctx.app, 'storefront').post('/auth/login', {
          email,
          password: PASSWORD,
          audience: 'STOREFRONT',
        })
      ).status,
    ).toBe(401);
    // Una segunda vez entra a la misma cuenta (misma identidad), sin duplicar.
    const again = await google(new TestClient(ctx.app, 'storefront'), 'STOREFRONT', { email });
    expect(again.status).toBe(302);
    expect(await ctx.prisma.user.count({ where: { emailNormalized: email } })).toBe(1);
    expect(await ctx.prisma.userIdentity.count({ where: { email } })).toBe(1);
    // Puede definir una contraseña propia sin conocer la «actual».
    const set = await client.post('/account/password', { newPassword: 'Otra-contraseña-segura-9' });
    expect(set.status).toBe(204);
    expect((await client.get('/me')).body.hasPassword).toBe(true);
  });

  it('vincula una cuenta existente con correo verificado y entra al panel del vendedor', async () => {
    const email = uniqueEmail('g-link');
    await registerVerified(ctx, email, 'SELLER');
    const client = new TestClient(ctx.app, 'seller');
    const res = await google(client, 'SELLER', { email });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('http://127.0.0.1:3411/dashboard');
    expect(client.cookieNames()).toContain('mp_seller');
    const me = (await client.get('/me')).body;
    expect(me).toMatchObject({ email, hasPassword: true, googleLinked: true });
    // La contraseña original sigue valiendo: es la misma cuenta.
    expect((await login(ctx, email, 'SELLER')).cookieNames()).toContain('mp_seller');
  });

  it('una cuenta sin correo confirmado (posible pre-secuestro) pierde su contraseña al vincularse', async () => {
    const email = uniqueEmail('g-hijack');
    const reg = await new TestClient(ctx.app, 'storefront').post('/auth/register', {
      email,
      password: PASSWORD,
      displayName: 'Atacante',
      audience: 'STOREFRONT',
    });
    expect(reg.status).toBe(202);
    const attacker = await login(ctx, email, 'STOREFRONT');
    expect((await attacker.get('/me')).status).toBe(200);

    const owner = new TestClient(ctx.app, 'storefront');
    expect((await google(owner, 'STOREFRONT', { email })).status).toBe(302);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { emailNormalized: email } });
    expect(user.emailVerifiedAt).not.toBeNull();
    expect(user.hasPassword).toBe(false);
    // La sesión y la contraseña del atacante ya no sirven.
    expect((await attacker.get('/me')).status).toBe(401);
    expect(
      (
        await new TestClient(ctx.app, 'storefront').post('/auth/login', {
          email,
          password: PASSWORD,
          audience: 'STOREFRONT',
        })
      ).status,
    ).toBe(401);
    expect((await owner.get('/me')).status).toBe(200);
  });

  it('rechaza correo no verificado por Google, estado alterado, código reutilizado y la audiencia ADMIN', async () => {
    const unverified = new TestClient(ctx.app, 'storefront');
    const r1 = await google(unverified, 'STOREFRONT', {
      email: uniqueEmail('g-unv'),
      verified: false,
    });
    expect(r1.status).toBe(302);
    expect(r1.headers.location).toContain('/ingresar?error=google_unverified_email');
    expect(unverified.cookieNames()).not.toContain('mp_sf');

    // `state` distinto al de la cookie.
    const c = new TestClient(ctx.app, 'storefront');
    const start = await c.get('/auth/google/start?audience=STOREFRONT');
    const a = new URL(start.headers.location as string, 'http://x');
    const consent = await c.get(
      `/auth/google/fake/consent?${new URLSearchParams({
        email: uniqueEmail('g-bad'),
        verified: '1',
        state: a.searchParams.get('state')!,
        nonce: a.searchParams.get('nonce')!,
        challenge: a.searchParams.get('challenge')!,
      }).toString()}`,
    );
    const cb = new URL(consent.headers.location as string, 'http://x');
    const code = cb.searchParams.get('code')!;
    const forged = await c.get(`/auth/google/callback?code=${encodeURIComponent(code)}&state=otro`);
    expect(forged.headers.location).toContain('error=google_invalid');
    // Sin la cookie de estado (otro navegador) tampoco entra.
    const stranger = await new TestClient(ctx.app, 'storefront').get(
      `/auth/google/callback${cb.search}`,
    );
    expect(stranger.headers.location).toContain('error=google_invalid');
    // Un código inventado no abre nada.
    const fakeCode = await c.get(
      `/auth/google/callback?code=abc.def.ghi.jkl&state=${a.searchParams.get('state')}`,
    );
    expect(fakeCode.headers.location).toContain('error=google_invalid');

    // El backoffice no usa Google.
    const admin = await new TestClient(ctx.app, 'admin').get('/auth/google/start?audience=ADMIN');
    expect(admin.status).toBe(302);
    expect(String(admin.headers.location)).toContain('error=google_unavailable');
  });

  it('returnTo solo admite rutas internas (sin redirección abierta)', async () => {
    for (const evil of [
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      'javascript:alert(1)',
    ]) {
      const client = new TestClient(ctx.app, 'storefront');
      const res = await google(client, 'STOREFRONT', { email: uniqueEmail('g-open') }, evil);
      expect(res.headers.location).toBe('http://127.0.0.1:3410/cuenta');
    }
  });

  it('un usuario suspendido no entra con Google y la configuración pública lo informa', async () => {
    const email = uniqueEmail('g-blocked');
    await google(new TestClient(ctx.app, 'storefront'), 'STOREFRONT', { email });
    await ctx.prisma.user.update({
      where: { emailNormalized: email },
      data: { status: 'DISABLED' },
    });
    const res = await google(new TestClient(ctx.app, 'storefront'), 'STOREFRONT', { email });
    expect(res.headers.location).toContain('error=google_blocked');
    expect(
      (await new TestClient(ctx.app, 'storefront').get('/public/config')).body.googleSignIn,
    ).toBe(true);
  });
});
