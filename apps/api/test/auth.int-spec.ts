import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PASSWORD,
  TestClient,
  createPlatformUser,
  login,
  registerVerified,
  startTestApp,
  uniqueEmail,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startTestApp();
});
afterAll(async () => {
  await ctx.close();
});

describe('registro y sesión', () => {
  it('registro responde igual exista o no la cuenta (anti-enumeración)', async () => {
    const email = uniqueEmail('dup');
    const client = new TestClient(ctx.app, 'storefront');
    const first = await client.post('/auth/register', {
      email,
      password: PASSWORD,
      displayName: 'Ana',
    });
    const second = await client.post('/auth/register', {
      email,
      password: PASSWORD,
      displayName: 'Ana',
    });
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(second.body).toEqual(first.body);
    expect(await ctx.prisma.user.count({ where: { emailNormalized: email } })).toBe(1);
  });

  it('login emite cookie HttpOnly SameSite=Lax y no devuelve el hash', async () => {
    const email = uniqueEmail('login');
    await registerVerified(ctx, email, 'STOREFRONT');
    const client = new TestClient(ctx.app, 'storefront');
    const res = await client.post('/auth/login', {
      email,
      password: PASSWORD,
      audience: 'STOREFRONT',
    });
    expect(res.status).toBe(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/^mp_sf=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/);
    const me = await client.get('/me');
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(email);
  });

  it('credenciales incorrectas devuelven el mismo error para cuenta inexistente y contraseña errónea', async () => {
    const email = uniqueEmail('bad');
    await registerVerified(ctx, email, 'STOREFRONT');
    const client = new TestClient(ctx.app, 'storefront');
    const wrongPw = await client.post('/auth/login', {
      email,
      password: 'otra-contraseña-1',
      audience: 'STOREFRONT',
    });
    const unknown = await client.post('/auth/login', {
      email: uniqueEmail('ghost'),
      password: PASSWORD,
      audience: 'STOREFRONT',
    });
    expect(wrongPw.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPw.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.error.message).toBe(wrongPw.body.error.message);
  });

  it('bloquea la cuenta tras 5 intentos fallidos', async () => {
    const email = uniqueEmail('lock');
    await registerVerified(ctx, email, 'STOREFRONT');
    const client = new TestClient(ctx.app, 'storefront');
    for (let i = 0; i < 5; i++) {
      await client.post('/auth/login', {
        email,
        password: 'incorrecta-123',
        audience: 'STOREFRONT',
      });
    }
    const locked = await client.post('/auth/login', {
      email,
      password: PASSWORD,
      audience: 'STOREFRONT',
    });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('logout invalida la sesión en el servidor', async () => {
    const email = uniqueEmail('logout');
    await registerVerified(ctx, email, 'STOREFRONT');
    const client = await login(ctx, email, 'STOREFRONT');
    const stolenCookie = [...(client as unknown as { jar: Map<string, string> }).jar]
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    expect((await client.post('/auth/logout')).status).toBe(204);
    expect((await client.get('/me')).status).toBe(401);
    // Reutilizar la cookie robada tampoco funciona: la sesión está revocada en BD.
    const replay = new TestClient(ctx.app, 'storefront');
    const res = await replay.get('/me', { Cookie: stolenCookie });
    expect(res.status).toBe(401);
  });
});

describe('separación de audiencias y CSRF', () => {
  it('un usuario sin rol de plataforma no puede abrir sesión de ADMIN', async () => {
    const email = uniqueEmail('noadmin');
    await registerVerified(ctx, email, 'STOREFRONT');
    const client = new TestClient(ctx.app, 'admin');
    const res = await client.post('/auth/login', { email, password: PASSWORD, audience: 'ADMIN' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('la sesión de tienda no sirve en rutas de admin ni de vendedor', async () => {
    const email = uniqueEmail('aud');
    await registerVerified(ctx, email, 'STOREFRONT');
    const shop = await login(ctx, email, 'STOREFRONT');
    const cookie = [...(shop as unknown as { jar: Map<string, string> }).jar]
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    const probe = new TestClient(ctx.app, 'admin');
    // Aunque se reenvíe la cookie de tienda, /admin lee la cookie mp_admin: no hay sesión.
    expect((await probe.get('/admin/dashboard', { Cookie: cookie })).status).toBe(401);
    expect((await probe.get('/seller/merchants', { Cookie: cookie })).status).toBe(401);
  });

  it('rechaza mutaciones con cookie y Origin ajeno (CSRF)', async () => {
    const email = uniqueEmail('csrf');
    await registerVerified(ctx, email, 'STOREFRONT');
    const client = await login(ctx, email, 'STOREFRONT');
    const logout = await client.post(
      '/auth/logout',
      {},
      { Origin: 'https://sitio-malicioso.example' },
    );
    expect(logout.status).toBe(403);
    expect((await client.get('/me')).status).toBe(200);
  });

  it('admin: login auditado y permisos por rol', async () => {
    const email = uniqueEmail('ro');
    const user = await createPlatformUser(ctx, email, 'READ_ONLY');
    const admin = await login(ctx, email, 'ADMIN');
    expect((await admin.get('/admin/dashboard')).status).toBe(200);
    // READ_ONLY no tiene audit:read
    expect((await admin.get('/admin/audit')).status).toBe(403);
    const audit = await ctx.prisma.auditLog.findFirst({
      where: { actorId: user.id, action: 'auth.admin_login' },
    });
    expect(audit).not.toBeNull();
  });
});

describe('recuperación de contraseña', () => {
  it('el token es de un solo uso y revoca las sesiones existentes', async () => {
    const email = uniqueEmail('reset');
    const userId = await registerVerified(ctx, email, 'STOREFRONT');
    const session = await login(ctx, email, 'STOREFRONT');
    const anon = new TestClient(ctx.app, 'storefront');
    const forgot = await anon.post('/auth/password/forgot', { email });
    expect(forgot.status).toBe(202);
    // Cuenta inexistente: misma respuesta.
    const ghost = await anon.post('/auth/password/forgot', { email: uniqueEmail('ghost') });
    expect(ghost.body).toEqual(forgot.body);

    const event = await ctx.prisma.outboxEvent.findFirstOrThrow({
      where: { eventType: 'PasswordResetRequested', aggregateId: userId },
    });
    expect(JSON.stringify(event.payload)).not.toMatch(/"token":/); // solo viaja cifrado
    const token = ctx.secretBox.decrypt((event.payload as { tokenEnc: string }).tokenEnc);

    const newPassword = 'Nueva-contraseña-segura-9';
    expect((await anon.post('/auth/password/reset', { token, password: newPassword })).status).toBe(
      204,
    );
    expect((await anon.post('/auth/password/reset', { token, password: newPassword })).status).toBe(
      400,
    );
    expect((await session.get('/me')).status).toBe(401);

    const fresh = new TestClient(ctx.app, 'storefront');
    expect(
      (await fresh.post('/auth/login', { email, password: PASSWORD, audience: 'STOREFRONT' }))
        .status,
    ).toBe(401);
    expect(
      (await fresh.post('/auth/login', { email, password: newPassword, audience: 'STOREFRONT' }))
        .status,
    ).toBe(200);
  });
});
