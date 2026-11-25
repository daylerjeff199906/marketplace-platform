import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PASSWORD,
  PNG,
  TestClient,
  activeListing,
  addToCart,
  adminClient,
  approvedProduct,
  approvedSeller,
  login,
  makeAddress,
  makeCategory,
  payOrder,
  placeCheckout,
  quickBuyer,
  registerVerified,
  setShippingRate,
  startTestApp,
  uniqueEmail,
  uniqueSlug,
  type Seller,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let categoryId: string;
let owner: Seller;
let other: Seller;

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  categoryId = await makeCategory(ops, 'Ola1');
  owner = await approvedSeller(ctx, ops, 'o1-own');
  other = await approvedSeller(ctx, ops, 'o1-oth');
  await setShippingRate(owner, '15', '1500');
});
afterAll(async () => {
  await ctx.close();
});

describe('seguridad de la cuenta', () => {
  it('cambia la contraseña verificando la actual y cierra las demás sesiones', async () => {
    const email = uniqueEmail('pwd');
    await registerVerified(ctx, email, 'SELLER');
    const a = await login(ctx, email, 'SELLER');
    const b = await login(ctx, email, 'SELLER'); // otra sesión (otro dispositivo)
    expect((await b.get('/me')).status).toBe(200);

    expect(
      (
        await a.post('/account/password', {
          currentPassword: 'incorrecta-xx',
          newPassword: 'Nueva-contraseña-2',
        })
      ).status,
    ).toBe(400);
    expect(
      (await a.post('/account/password', { currentPassword: PASSWORD, newPassword: PASSWORD }))
        .status,
    ).toBe(400); // igual a la actual
    expect(
      (await a.post('/account/password', { currentPassword: PASSWORD, newPassword: 'corta' }))
        .status,
    ).toBe(400);
    expect(
      (
        await new TestClient(ctx.app, 'seller').post('/account/password', {
          currentPassword: PASSWORD,
          newPassword: 'Nueva-contraseña-2',
        })
      ).status,
    ).toBe(401);

    const ok = await a.post('/account/password', {
      currentPassword: PASSWORD,
      newPassword: 'Nueva-contraseña-2',
    });
    expect(ok.status).toBe(204);
    expect((await a.get('/me')).status).toBe(200); // la sesión actual se conserva
    expect((await b.get('/me')).status).toBe(401); // las otras se revocan
    const fresh = new TestClient(ctx.app, 'seller');
    expect(
      (await fresh.post('/auth/login', { email, password: PASSWORD, audience: 'SELLER' })).status,
    ).not.toBe(200);
    expect(
      (
        await fresh.post('/auth/login', {
          email,
          password: 'Nueva-contraseña-2',
          audience: 'SELLER',
        })
      ).status,
    ).toBe(200);
    expect(
      await ctx.prisma.auditLog.count({ where: { action: 'auth.password_change' } }),
    ).toBeGreaterThanOrEqual(1);
  });

  it('lista y revoca solo sesiones propias', async () => {
    const email = uniqueEmail('ses');
    await registerVerified(ctx, email, 'SELLER');
    const a = await login(ctx, email, 'SELLER');
    const b = await login(ctx, email, 'SELLER');
    const list = await a.get('/account/sessions');
    expect(list.body).toHaveLength(2);
    expect(list.body.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    const target = list.body.find((s: { current: boolean }) => !s.current);
    // Una sesión de OTRO usuario no se puede revocar (404 sin pistas).
    const victim = (await owner.client.get('/account/sessions')).body[0];
    expect((await a.delete(`/account/sessions/${victim.id}`)).status).toBe(404);
    expect((await owner.client.get('/me')).status).toBe(200);

    expect((await a.delete(`/account/sessions/${target.id}`)).status).toBe(204);
    expect((await b.get('/me')).status).toBe(401);
    const c = await login(ctx, email, 'SELLER');
    expect((await a.post('/account/sessions/revoke-others')).body.revoked).toBe(1);
    expect((await c.get('/me')).status).toBe(401);
    expect((await a.get('/me')).status).toBe(200);
  });
});

describe('equipo del comercio', () => {
  async function invitee(role: 'MANAGER' | 'STAFF') {
    const email = uniqueEmail('inv');
    await registerVerified(ctx, email, 'SELLER');
    const client = await login(ctx, email, 'SELLER');
    const res = await owner.client.post('/seller/settings/team/invitations', { email, role });
    expect(res.status).toBe(201);
    const ev = await ctx.prisma.outboxEvent.findFirstOrThrow({
      where: { eventType: 'TeamInvitationCreated', aggregateId: res.body.id },
    });
    const token = ctx.secretBox.decrypt((ev.payload as { tokenEnc: string }).tokenEnc);
    return { email, client, token, invitationId: res.body.id as string };
  }

  it('invitar → aceptar con la cuenta invitada → entra con el rol asignado', async () => {
    const t = await invitee('MANAGER');
    expect(
      JSON.stringify(
        (await ctx.prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId: t.invitationId } }))
          .payload,
      ),
    ).not.toContain(t.token); // el token no viaja en claro
    // Otra cuenta no puede aceptar; un token inventado tampoco.
    expect((await other.client.post('/seller/invitations/accept', { token: t.token })).status).toBe(
      403,
    );
    expect(
      (await t.client.post('/seller/invitations/accept', { token: 'x'.repeat(40) })).status,
    ).toBe(400);

    const ok = await t.client.post('/seller/invitations/accept', { token: t.token });
    expect(ok.status).toBe(200);
    expect(ok.body.merchantId).toBe(owner.merchantId);
    expect((await t.client.post('/seller/invitations/accept', { token: t.token })).status).toBe(
      400,
    ); // un solo uso

    expect(
      (await t.client.post('/seller/merchants/select', { merchantId: owner.merchantId })).status,
    ).toBeLessThan(300);
    const team = await t.client.get('/seller/settings/team');
    expect(team.status).toBe(200);
    expect(team.body.members.find((m: { email: string }) => m.email === t.email)).toMatchObject({
      role: 'MANAGER',
      status: 'ACTIVE',
    });
    // El gerente lee el equipo pero NO lo administra.
    expect(
      (
        await t.client.post('/seller/settings/team/invitations', {
          email: uniqueEmail('x'),
          role: 'STAFF',
        })
      ).status,
    ).toBe(403);
    expect(
      (await t.client.patch('/seller/settings/team/' + randomUUID(), { role: 'STAFF' })).status,
    ).toBe(403);
  });

  it('el propietario cambia roles y quitar a alguien lo bloquea de inmediato', async () => {
    const t = await invitee('MANAGER');
    await t.client.post('/seller/invitations/accept', { token: t.token });
    await t.client.post('/seller/merchants/select', { merchantId: owner.merchantId });
    const me = await ctx.prisma.user.findUniqueOrThrow({
      where: { emailNormalized: t.email.toLowerCase() },
    });

    expect(
      (await owner.client.patch(`/seller/settings/team/${me.id}`, { role: 'STAFF' })).status,
    ).toBe(204);
    expect((await t.client.get('/seller/settings/team')).status).toBe(403); // STAFF no ve el equipo
    expect((await t.client.get('/seller/orders')).status).toBe(200); // pero sí opera pedidos
    expect((await t.client.get('/seller/payments')).status).toBe(403); // y no ve datos financieros
    expect(
      (await owner.client.patch(`/seller/settings/team/${me.id}`, { role: 'OWNER' })).status,
    ).toBe(400);

    expect((await owner.client.delete(`/seller/settings/team/${me.id}`)).status).toBe(204);
    expect((await t.client.get('/seller/orders')).status).toBeGreaterThanOrEqual(400); // sin acceso al instante
    expect(
      (
        await ctx.prisma.merchantMember.findFirstOrThrow({
          where: { userId: me.id, merchantId: owner.merchantId },
        })
      ).status,
    ).toBe('REVOKED');
    // Puede ser invitado de nuevo y recupera acceso.
    const again = await owner.client.post('/seller/settings/team/invitations', {
      email: t.email,
      role: 'STAFF',
    });
    expect(again.status).toBe(201);
  });

  it('reglas: sin duplicados, sin propietarios, sin cruces entre comercios, vencimiento y revocación', async () => {
    const email = uniqueEmail('dup');
    await registerVerified(ctx, email, 'SELLER');
    expect(
      (await owner.client.post('/seller/settings/team/invitations', { email, role: 'STAFF' }))
        .status,
    ).toBe(201);
    expect(
      (await owner.client.post('/seller/settings/team/invitations', { email, role: 'STAFF' }))
        .status,
    ).toBe(409); // ya pendiente
    expect(
      (
        await owner.client.post('/seller/settings/team/invitations', {
          email: uniqueEmail('o'),
          role: 'OWNER',
        })
      ).status,
    ).toBe(400);

    const list = await owner.client.get('/seller/settings/team');
    const inv = list.body.invitations.find((i: { email: string }) => i.email === email);
    expect(inv).toBeTruthy();
    // Otro comercio no ve ni revoca invitaciones ajenas.
    expect(
      (await other.client.get('/seller/settings/team')).body.invitations.some(
        (i: { id: string }) => i.id === inv.id,
      ),
    ).toBe(false);
    expect((await other.client.delete(`/seller/settings/team/invitations/${inv.id}`)).status).toBe(
      404,
    );
    expect((await owner.client.delete(`/seller/settings/team/invitations/${inv.id}`)).status).toBe(
      204,
    );

    const t = await invitee('STAFF');
    await ctx.prisma.merchantInvitation.update({
      where: { id: t.invitationId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await t.client.post('/seller/invitations/accept', { token: t.token })).status).toBe(
      400,
    ); // vencida

    // El propietario no se puede quitar y un comercio no toca miembros de otro.
    const ownerRow = await ctx.prisma.merchantMember.findFirstOrThrow({
      where: { merchantId: owner.merchantId, role: 'OWNER' },
    });
    expect((await owner.client.delete(`/seller/settings/team/${ownerRow.userId}`)).status).toBe(
      409,
    );
    expect((await other.client.delete(`/seller/settings/team/${ownerRow.userId}`)).status).toBe(
      404,
    );
  });
});

describe('tienda: logo, políticas y horario', () => {
  it('el propietario edita políticas y horario; se ven en la ficha pública', async () => {
    const res = await owner.client.patch('/seller/store', {
      shippingPolicy: 'Despachamos en 48 horas hábiles.',
      returnPolicy: 'Cambios dentro de 7 días con el empaque original.',
      businessHours: 'Lun a Vie 9:00–18:00',
    });
    expect(res.status).toBe(200);
    const pub = await new TestClient(ctx.app, 'storefront').get(
      `/merchants/${(await ctx.prisma.merchant.findUniqueOrThrow({ where: { id: owner.merchantId } })).slug}/public`,
    );
    expect(pub.body).toMatchObject({ businessHours: 'Lun a Vie 9:00–18:00', logoSha256: null });
    expect((await owner.client.patch('/seller/store', {})).status).toBe(400);
    expect(
      (await owner.client.patch('/seller/store', { shippingPolicy: 'x'.repeat(2001) })).status,
    ).toBe(400);
    expect(
      (await new TestClient(ctx.app, 'seller').patch('/seller/store', { businessHours: 'x' }))
        .status,
    ).toBe(401);
  });

  it('sube un logo validado por firma real, lo sirve públicamente y se puede quitar', async () => {
    const slug = (await ctx.prisma.merchant.findUniqueOrThrow({ where: { id: owner.merchantId } }))
      .slug;
    // HTML disfrazado de imagen, vacío y demasiado grande se rechazan.
    expect(
      (
        await owner.client.upload(
          '/seller/store/logo',
          Buffer.from('<html><script>alert(1)</script></html>'),
          'logo.png',
          'image/png',
          'put',
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await owner.client.upload(
          '/seller/store/logo',
          Buffer.alloc(1_200_000, 1),
          'logo.png',
          'image/png',
          'put',
        )
      ).status,
    ).toBeGreaterThanOrEqual(400);

    const up = await owner.client.upload('/seller/store/logo', PNG, 'logo.png', 'image/png', 'put');
    expect(up.status).toBe(200);
    expect(up.body.logoSha256).toMatch(/^[0-9a-f]{64}$/);
    const pubClient = new TestClient(ctx.app, 'storefront');
    const logo = await pubClient.download(`/merchants/${slug}/logo`);
    expect(logo.status).toBe(200);
    expect(logo.headers['content-type']).toBe('image/png');
    expect(logo.headers['x-content-type-options']).toBe('nosniff');
    expect(logo.headers['etag']).toContain(up.body.logoSha256);
    expect((await pubClient.get(`/merchants/${slug}/public`)).body.logoSha256).toBe(
      up.body.logoSha256,
    );
    // Otro comercio sin logo → 404; el logo de uno no se cambia desde otro.
    const otherSlug = (
      await ctx.prisma.merchant.findUniqueOrThrow({ where: { id: other.merchantId } })
    ).slug;
    expect((await pubClient.get(`/merchants/${otherSlug}/logo`)).status).toBe(404);
    expect((await owner.client.get('/seller/store')).body.logoSha256).toBe(up.body.logoSha256);
    expect((await other.client.get('/seller/store')).body.logoSha256).toBeNull();

    expect((await owner.client.delete('/seller/store/logo')).body.logoSha256).toBeNull();
    expect((await pubClient.get(`/merchants/${slug}/logo`)).status).toBe(404);
  });

  it('un comercio suspendido no expone su logo', async () => {
    await owner.client.upload('/seller/store/logo', PNG, 'logo.png', 'image/png', 'put');
    const slug = (await ctx.prisma.merchant.findUniqueOrThrow({ where: { id: owner.merchantId } }))
      .slug;
    expect(
      (
        await ops.post(`/admin/merchants/${owner.merchantId}/suspend`, {
          reason: 'Prueba de suspensión',
        })
      ).status,
    ).toBe(200);
    expect(
      (await new TestClient(ctx.app, 'storefront').get(`/merchants/${slug}/logo`)).status,
    ).toBe(404);
    expect(
      (
        await ops.post(`/admin/merchants/${owner.merchantId}/reactivate`, {
          reason: 'Prueba de reactivación',
        })
      ).status,
    ).toBe(200);
  });
});

describe('dashboard con ventas y pendientes reales', () => {
  it('refleja ventas confirmadas, comisión, pendientes y serie diaria completa', async () => {
    const beforeRes = await owner.client.get('/seller/dashboard');
    expect(beforeRes.status, JSON.stringify(beforeRes.body)).toBe(200);
    const before = beforeRes.body;
    expect(before.sales.daily).toHaveLength(14);
    expect(before.sales.paidOrders).toBe(0);
    expect(before.sales).toMatchObject({ grossMinor: '0', expectedNetMinor: '0' });

    const buyer = await quickBuyer(ctx, 'dash');
    const item = await approvedProduct(ops, owner, categoryId, `Item ${uniqueSlug('p')}`);
    const { listingId } = await activeListing(ops, owner, item, { priceMinor: '10000', stock: 10 });
    await addToCart(buyer, listingId, 2);
    const co = await placeCheckout(buyer, await makeAddress(buyer));
    const orderId = co.body.orders[0].id as string;
    expect(
      (await owner.client.get('/seller/dashboard')).body.tasks.pendingPaymentOrders,
    ).toBeGreaterThanOrEqual(1);
    await payOrder(buyer, orderId);

    const d = (await owner.client.get('/seller/dashboard')).body;
    expect(d.sales.paidOrders).toBe(1);
    expect(d.sales.grossMinor).toBe('21500'); // 2 × S/ 100 + envío S/ 15
    expect(BigInt(d.sales.expectedNetMinor)).toBe(
      BigInt(d.sales.grossMinor) - BigInt(d.sales.refundedMinor) - BigInt(d.sales.commissionMinor),
    );
    const today = d.sales.daily.at(-1);
    expect(today).toMatchObject({ orders: 1, grossMinor: '21500' });
    expect(d.tasks.paymentsConnected).toBe(true);
    expect(d.tasks.invoicesOnHold).toBeGreaterThanOrEqual(1); // sin emisor verificado el comprobante espera

    // Un reembolso se refleja en las ventas netas.
    const finance = await adminClient(ctx, 'FINANCE_ADMIN');
    const intent = await ctx.prisma.paymentIntent.findFirstOrThrow({
      where: { sellerOrderId: orderId },
    });
    expect(
      (
        await finance.post(
          `/admin/payments/${intent.id}/refunds`,
          { amountMinor: '5000', reason: 'Reembolso de prueba' },
          { 'idempotency-key': randomUUID() },
        )
      ).status,
    ).toBe(200);
    const after = (await owner.client.get('/seller/dashboard')).body;
    expect(after.sales.refundedMinor).toBe('5000');
    // El otro comercio no ve estas ventas.
    expect((await other.client.get('/seller/dashboard')).body.sales.paidOrders).toBe(0);
  });
});
