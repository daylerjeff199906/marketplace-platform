import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totpCode } from '@marketplace/core';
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
import { MfaService } from '../src/modules/identity/mfa.service.js';

const STEP = 30_000;

/** Código que la app autenticadora mostraría `offsetSteps` pasos respecto de ahora (la ventana admite ±1). */
const codeFor = (secret: string, offsetSteps = 0) =>
  totpCode(secret, Date.now() + offsetSteps * STEP);

async function enroll(client: TestClient) {
  const setup = await client.post('/auth/mfa/setup');
  expect(setup.status).toBe(200);
  const secret = setup.body.secret as string;
  const enable = await client.post('/auth/mfa/enable', { code: codeFor(secret) });
  expect(enable.status).toBe(200);
  return { secret, recoveryCodes: enable.body.recoveryCodes as string[] };
}

async function freshLogin(ctx: TestContext, email: string) {
  const client = new TestClient(ctx.app, 'admin');
  const res = await client.post('/auth/login', { email, password: PASSWORD, audience: 'ADMIN' });
  expect(res.status).toBe(200);
  return { client, res };
}

describe('MFA del backoffice — política opcional', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestApp({ ADMIN_MFA: 'optional' });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('sin MFA configurado el administrador opera como antes', async () => {
    const email = uniqueEmail('mfa-none');
    await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    const admin = await login(ctx, email, 'ADMIN');
    expect((await admin.get('/me')).body.mfaState).toBe('ok');
    expect((await admin.get('/admin/dashboard')).status).toBe(200);
    expect((await admin.get('/auth/mfa')).body).toMatchObject({
      enrolled: false,
      required: false,
      recoveryCodesLeft: 0,
    });
  });

  it('enrolamiento: secreto cifrado, código incorrecto rechazado, códigos de recuperación y cierre de otras sesiones', async () => {
    const email = uniqueEmail('mfa-enroll');
    const user = await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    const other = await login(ctx, email, 'ADMIN'); // sesión paralela (p. ej. un tercero)
    const admin = await login(ctx, email, 'ADMIN');

    const setup = await admin.post('/auth/mfa/setup');
    expect(setup.status).toBe(200);
    expect(setup.body.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.body.otpauthUri).toContain('otpauth://totp/');
    const stored = await ctx.prisma.userMfa.findUniqueOrThrow({ where: { userId: user.id } });
    expect(stored.secretEnc).not.toContain(setup.body.secret);
    expect(stored.confirmedAt).toBeNull();

    const wrong = await admin.post('/auth/mfa/enable', { code: '000000' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_MFA_CODE');
    // Sin confirmar no cuenta como activo: un ingreso nuevo no pide código.
    const probe = await freshLogin(ctx, email);
    expect(probe.res.body.mfaState).toBe('ok');

    const enable = await admin.post('/auth/mfa/enable', { code: codeFor(setup.body.secret) });
    expect(enable.status).toBe(200);
    expect(enable.body.recoveryCodes).toHaveLength(10);
    expect(enable.body.recoveryCodes[0]).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    const rows = await ctx.prisma.userRecoveryCode.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(10);
    // Solo se guarda el hash.
    expect(rows.some((r) => enable.body.recoveryCodes.includes(r.codeHash))).toBe(false);

    expect((await admin.get('/admin/dashboard')).status).toBe(200); // esta sesión quedó verificada
    expect((await other.get('/me')).status).toBe(401); // las demás se cerraron
    expect((await admin.post('/auth/mfa/setup')).status).toBe(409); // ya activo
    const audit = await ctx.prisma.auditLog.findMany({
      where: { actorId: user.id, action: { startsWith: 'auth.mfa' } },
    });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        'auth.mfa_setup_started',
        'auth.mfa_setup_failed',
        'auth.mfa_enabled',
      ]),
    );
    expect(JSON.stringify(audit)).not.toContain(setup.body.secret);
  });

  it('con MFA activo cada ingreso exige un código y la sesión pendiente solo ve /me y el desafío', async () => {
    const email = uniqueEmail('mfa-challenge');
    await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    const { secret } = await enroll(await login(ctx, email, 'ADMIN'));

    const { client: admin, res } = await freshLogin(ctx, email);
    expect(res.body.mfaState).toBe('challenge');

    const blocked = await admin.get('/admin/dashboard');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('MFA_REQUIRED');
    expect((await admin.get('/me')).status).toBe(200);
    expect((await admin.get('/auth/mfa')).status).toBe(200);

    const bad = await admin.post('/auth/mfa/verify', { code: '123456' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_MFA_CODE');
    expect((await admin.get('/admin/dashboard')).status).toBe(403);

    // El código usado al activar (paso actual) no sirve de nuevo; el siguiente sí.
    expect((await admin.post('/auth/mfa/verify', { code: codeFor(secret) })).status).toBe(401);
    const ok = await admin.post('/auth/mfa/verify', { code: codeFor(secret, 1) });
    expect(ok.status).toBe(200);
    expect(ok.body.state).toBe('ok');
    expect((await admin.get('/admin/dashboard')).status).toBe(200);
    expect((await admin.get('/me')).body.mfaState).toBe('ok');

    // Y ese mismo código tampoco se puede reutilizar en otro ingreso.
    const { client: again } = await freshLogin(ctx, email);
    expect((await again.post('/auth/mfa/verify', { code: codeFor(secret, 1) })).status).toBe(401);
  });

  it('un código de recuperación vale una sola vez y se descuenta', async () => {
    const email = uniqueEmail('mfa-recovery');
    await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    const { recoveryCodes } = await enroll(await login(ctx, email, 'ADMIN'));
    const code = recoveryCodes[0]!;

    const { client: a } = await freshLogin(ctx, email);
    const used = await a.post('/auth/mfa/verify', { recoveryCode: code.toLowerCase() });
    expect(used.status).toBe(200);
    expect(used.body).toMatchObject({ recoveryCodeUsed: true, recoveryCodesLeft: 9 });
    expect((await a.get('/admin/dashboard')).status).toBe(200);

    const { client: b } = await freshLogin(ctx, email);
    expect((await b.post('/auth/mfa/verify', { recoveryCode: code })).status).toBe(401);
    expect((await b.post('/auth/mfa/verify', { recoveryCode: 'AAAAA-BBBBB' })).status).toBe(401);
    // Un código ya usado no se puede "revivir" (trigger de la base).
    await expect(
      ctx.prisma.userRecoveryCode.updateMany({
        where: { usedAt: { not: null } },
        data: { usedAt: null },
      }),
    ).rejects.toThrow();
  });

  it('regenerar códigos pide un código vigente e invalida los anteriores', async () => {
    const email = uniqueEmail('mfa-regen');
    await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    const admin = await login(ctx, email, 'ADMIN');
    const { secret, recoveryCodes } = await enroll(admin);

    expect((await admin.post('/auth/mfa/recovery-codes', { code: '000000' })).status).toBe(401);
    const regen = await admin.post('/auth/mfa/recovery-codes', { code: codeFor(secret, 1) });
    expect(regen.status).toBe(200);
    expect(regen.body.recoveryCodes).toHaveLength(10);
    expect(regen.body.recoveryCodes).not.toContain(recoveryCodes[0]);

    const { client: fresh } = await freshLogin(ctx, email);
    expect((await fresh.post('/auth/mfa/verify', { recoveryCode: recoveryCodes[1] })).status).toBe(
      401,
    );
  });

  it('desactivar exige contraseña y un código; después el ingreso vuelve a ser sin desafío', async () => {
    const email = uniqueEmail('mfa-off');
    await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    const admin = await login(ctx, email, 'ADMIN');
    const { secret } = await enroll(admin);

    const badPassword = await admin.post('/auth/mfa/disable', {
      password: 'mala-clave-1234',
      code: codeFor(secret, 1),
    });
    expect(badPassword.status).toBe(400);
    const badCode = await admin.post('/auth/mfa/disable', { password: PASSWORD, code: '000000' });
    expect(badCode.status).toBe(401);
    const ok = await admin.post('/auth/mfa/disable', {
      password: PASSWORD,
      code: codeFor(secret, 1),
    });
    expect(ok.status).toBe(204);

    const next = await login(ctx, email, 'ADMIN');
    expect((await next.get('/me')).body.mfaState).toBe('ok');
    expect((await next.get('/auth/mfa')).body.enrolled).toBe(false);
  });

  it('solo el personal de plataforma usa estas rutas', async () => {
    const email = uniqueEmail('mfa-seller');
    await registerVerified(ctx, email, 'SELLER');
    const seller = await login(ctx, email, 'SELLER');
    expect([401, 403]).toContain((await seller.post('/auth/mfa/setup')).status);
    expect((await new TestClient(ctx.app, 'admin').post('/auth/mfa/setup')).status).toBe(401);
  });

  it('el restablecimiento operativo borra el factor, cierra sesiones y queda auditado', async () => {
    const email = uniqueEmail('mfa-reset');
    const user = await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    const admin = await login(ctx, email, 'ADMIN');
    await enroll(admin);

    const service = ctx.app.get(MfaService);
    expect(await service.resetForOperator(email)).toBe(true);
    expect(await service.resetForOperator('nadie@example.test')).toBe(false);

    expect(await ctx.prisma.userMfa.count({ where: { userId: user.id } })).toBe(0);
    expect(await ctx.prisma.userRecoveryCode.count({ where: { userId: user.id } })).toBe(0);
    expect((await admin.get('/me')).status).toBe(401);
    const audit = await ctx.prisma.auditLog.findFirst({
      where: { resourceId: user.id, action: 'auth.mfa_reset_by_operator' },
    });
    expect(audit?.actorId).toBeNull();
  });
});

describe('MFA del backoffice — política obligatoria', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    // Multiplicador 1: aquí se prueba el límite real de intentos por cuenta.
    ctx = await startTestApp({ ADMIN_MFA: 'required', RATE_LIMIT_MULTIPLIER: '1' });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('sin MFA la sesión solo puede configurarlo; al terminar queda operativa y no se puede desactivar', async () => {
    const email = uniqueEmail('req-enroll');
    await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    const { client: admin, res } = await freshLogin(ctx, email);
    expect(res.body.mfaState).toBe('enroll');

    const blocked = await admin.get('/admin/dashboard');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('MFA_ENROLLMENT_REQUIRED');
    expect((await admin.get('/auth/mfa')).body).toMatchObject({
      required: true,
      enrolled: false,
      state: 'enroll',
    });
    expect((await admin.post('/auth/mfa/verify', { code: '123456' })).status).toBe(403);

    const { secret } = await enroll(admin);
    expect((await admin.get('/admin/dashboard')).status).toBe(200);

    const off = await admin.post('/auth/mfa/disable', {
      password: PASSWORD,
      code: codeFor(secret, 1),
    });
    expect(off.status).toBe(403);
  });

  it('una sesión pendiente caduca a los 15 minutos', async () => {
    const email = uniqueEmail('req-expire');
    const user = await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    const admin = await login(ctx, email, 'ADMIN');
    expect((await admin.get('/me')).status).toBe(200);
    await ctx.prisma.session.updateMany({
      where: { userId: user.id },
      data: { createdAt: new Date(Date.now() - 16 * 60_000) },
    });
    expect((await admin.get('/me')).status).toBe(401);
  });

  it('frena la fuerza bruta por cuenta', async () => {
    const email = uniqueEmail('req-brute');
    await createPlatformUser(ctx, email, 'SUPER_ADMIN');
    await enroll(await login(ctx, email, 'ADMIN'));

    const { client: admin } = await freshLogin(ctx, email);
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      statuses.push((await admin.post('/auth/mfa/verify', { code: '000000' })).status);
    }
    expect(statuses.slice(0, 6).every((s) => s === 401)).toBe(true);
    expect(statuses).toContain(429);
    expect((await admin.get('/admin/dashboard')).status).toBe(403);
  });
});
