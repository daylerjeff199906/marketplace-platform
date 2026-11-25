import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { maskRuc } from '@marketplace/validators';
import {
  TestClient,
  nextRuc,
  VALID_RUC,
  VALID_RUC_2,
  createPlatformUser,
  login,
  onboardToSubmit,
  registerVerified,
  startTestApp,
  uniqueEmail,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let readOnly: TestClient;

beforeAll(async () => {
  ctx = await startTestApp();
  const opsEmail = uniqueEmail('ops');
  const roEmail = uniqueEmail('ro');
  await createPlatformUser(ctx, opsEmail, 'OPERATIONS_ADMIN');
  await createPlatformUser(ctx, roEmail, 'READ_ONLY');
  ops = await login(ctx, opsEmail, 'ADMIN');
  readOnly = await login(ctx, roEmail, 'ADMIN');
});
afterAll(async () => {
  await ctx.close();
});

async function newSeller(slug: string) {
  const email = uniqueEmail(slug);
  const userId = await registerVerified(ctx, email, 'SELLER');
  const client = await login(ctx, email, 'SELLER');
  return { email, userId, client };
}

describe('onboarding de vendedor', () => {
  it('flujo completo: DRAFT -> IN_REVIEW -> APPROVED, y solo entonces puede publicar', async () => {
    const { client } = await newSeller('flujo');
    const { created, profile, tax } = await onboardToSubmit(client, 'tienda-flujo');
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('DRAFT');
    expect(profile.status).toBe(200);
    expect(tax.body.taxProfile.status).toBe('PENDING_VERIFICATION');

    // DRAFT: no puede publicar ni recibir pagos
    const capDraft = await client.get('/seller/merchants/current/capabilities');
    expect(capDraft.body).toMatchObject({
      canPublishListings: false,
      canReceivePayments: false,
      canSubmit: true,
    });

    const submit = await client.post('/seller/merchants/current/submit');
    expect(submit.status).toBe(200);
    expect(submit.body.status).toBe('IN_REVIEW');
    // Reintento: idempotente, sin segundo evento
    expect((await client.post('/seller/merchants/current/submit')).body.status).toBe('IN_REVIEW');
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'MerchantSubmitted', aggregateId: submit.body.id },
      }),
    ).toBe(1);

    // IN_REVIEW: perfil bloqueado y aún sin permiso de publicar
    expect((await client.patch('/seller/merchants/current', { description: 'x' })).status).toBe(
      409,
    );
    expect(
      (await client.get('/seller/merchants/current/capabilities')).body.canPublishListings,
    ).toBe(false);
    // Aún no es público
    expect(
      (await new TestClient(ctx.app, 'storefront').get('/merchants/tienda-flujo/public')).status,
    ).toBe(404);

    const approve = await ops.post(`/admin/merchants/${submit.body.id}/approve`);
    expect(approve.status).toBe(200);
    expect(approve.body.status).toBe('APPROVED');

    expect(
      (await client.get('/seller/merchants/current/capabilities')).body.canPublishListings,
    ).toBe(true);
    const pub = await new TestClient(ctx.app, 'storefront').get('/merchants/tienda-flujo/public');
    expect(pub.status).toBe(200);
    expect(JSON.stringify(pub.body)).not.toMatch(/contactEmail|ruc|legalName/);
  });

  it('un reintento con la misma Idempotency-Key no duplica el comercio', async () => {
    const { client, userId } = await newSeller('idem');
    const body = {
      name: 'Tienda Idem',
      slug: 'tienda-idem',
      contactEmail: 'a@example.test',
      contactPhone: '+51 999 888 777',
    };
    const a = await client.post('/seller/merchants', body, { 'idempotency-key': 'k-1' });
    const b = await client.post('/seller/merchants', body, { 'idempotency-key': 'k-1' });
    expect(b.body.id).toBe(a.body.id);
    expect(await ctx.prisma.merchant.count({ where: { createdById: userId } })).toBe(1);
  });

  it('el slug es único y el RUC no puede repetirse entre comercios', async () => {
    const one = await newSeller('uno');
    const two = await newSeller('dos');
    await onboardToSubmit(one.client, 'slug-compartido', VALID_RUC);
    const dup = await two.client.post('/seller/merchants', {
      name: 'Otra',
      slug: 'slug-compartido',
      contactEmail: 'b@example.test',
      contactPhone: '+51 999 888 777',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('SLUG_TAKEN');

    await two.client.post('/seller/merchants', {
      name: 'Otra',
      slug: 'slug-otro',
      contactEmail: 'b@example.test',
      contactPhone: '+51 999 888 777',
    });
    const sameRuc = await two.client.put('/seller/merchants/current/tax-profile', {
      ruc: VALID_RUC,
      legalName: 'Otra SAC',
      fiscalAddress: 'Calle 1 123',
      ubigeo: '150101',
    });
    expect(sameRuc.status).toBe(409);
  });

  it('valida el formato del RUC sin declararlo habilitado', async () => {
    const { client } = await newSeller('ruc');
    await client.post('/seller/merchants', {
      name: 'Ruc',
      slug: 'tienda-ruc',
      contactEmail: 'a@example.test',
      contactPhone: '+51 999 888 777',
    });
    const bad = await client.put('/seller/merchants/current/tax-profile', {
      ruc: '12345678901',
      legalName: 'X SAC',
      fiscalAddress: 'Calle 1 123',
      ubigeo: '150101',
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fields.ruc).toBeDefined();
    const ok = await client.put('/seller/merchants/current/tax-profile', {
      ruc: VALID_RUC_2,
      legalName: 'X SAC',
      fiscalAddress: 'Calle 1 123',
      ubigeo: '150101',
    });
    expect(ok.body.taxProfile.status).toBe('PENDING_VERIFICATION');
  });

  it('exige correo confirmado y datos completos para enviar a revisión', async () => {
    // Usuario sin verificar correo
    const email = uniqueEmail('noverif');
    const anon = new TestClient(ctx.app, 'seller');
    await anon.post('/auth/register', {
      email,
      password: 'Contraseña-de-prueba-1',
      displayName: 'Sin verificar',
      audience: 'SELLER',
    });
    const client = await login(ctx, email, 'SELLER');
    await onboardToSubmit(client, 'tienda-noverif');
    const res = await client.post('/seller/merchants/current/submit');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const complete = await newSeller('incompleto');
    await complete.client.post('/seller/merchants', {
      name: 'Inc',
      slug: 'tienda-inc',
      contactEmail: 'a@example.test',
      contactPhone: '+51 999 888 777',
    });
    const incomplete = await complete.client.post('/seller/merchants/current/submit');
    expect(incomplete.status).toBe(409);
    expect(incomplete.body.error.code).toBe('MERCHANT_INCOMPLETE');
  });
});

describe('aislamiento entre comercios (multi-tenant)', () => {
  it('el vendedor B no accede a datos ni acciones del comercio A', async () => {
    const a = await newSeller('tenant-a');
    const b = await newSeller('tenant-b');
    const { created } = await onboardToSubmit(a.client, 'tenant-a-shop');
    await onboardToSubmit(b.client, 'tenant-b-shop');
    const merchantA = created.body.id as string;

    // B no puede seleccionar el contexto de A (404, no 403: no revela existencia)
    expect(
      (await b.client.post('/seller/merchants/select', { merchantId: merchantA })).status,
    ).toBe(404);
    // /current siempre resuelve el comercio de B, jamás el de A
    expect((await b.client.get('/seller/merchants/current')).body.slug).not.toBe('tenant-a-shop');
    // Cliente que intenta forzar merchantId/status vía body: campos ignorados
    const patch = await b.client.patch('/seller/merchants/current', {
      description: 'hola',
      merchantId: merchantA,
      status: 'APPROVED',
    });
    expect(patch.status).toBe(200);
    expect(patch.body.status).toBe('DRAFT');
    expect(
      (await ctx.prisma.merchant.findUniqueOrThrow({ where: { id: merchantA } })).description,
    ).toBeNull();
    // Rutas de admin cerradas para vendedores
    expect((await b.client.get(`/admin/merchants/${merchantA}`)).status).toBe(401);
  });

  it('STAFF no puede cambiar datos fiscales ni enviar a revisión; MANAGER tampoco', async () => {
    const owner = await newSeller('roles-owner');
    await onboardToSubmit(owner.client, 'roles-shop');
    const merchantId = (await owner.client.get('/seller/merchants/current')).body.id as string;

    const staff = await newSeller('roles-staff');
    const manager = await newSeller('roles-manager');
    await ctx.prisma.merchantMember.createMany({
      data: [
        { merchantId, userId: staff.userId, role: 'STAFF' },
        { merchantId, userId: manager.userId, role: 'MANAGER' },
      ],
    });
    const staffTax = await staff.client.put('/seller/merchants/current/tax-profile', {
      ruc: VALID_RUC_2,
      legalName: 'Hack SAC',
      fiscalAddress: 'Calle 1 123',
      ubigeo: '150101',
    });
    expect(staffTax.status).toBe(403);
    expect(
      (await staff.client.patch('/seller/merchants/current', { description: 'x' })).status,
    ).toBe(403);
    expect(
      (
        await manager.client.put('/seller/merchants/current/tax-profile', {
          ruc: VALID_RUC_2,
          legalName: 'Hack SAC',
          fiscalAddress: 'Calle 1 123',
          ubigeo: '150101',
        })
      ).status,
    ).toBe(403);
    expect((await manager.client.post('/seller/merchants/current/submit')).status).toBe(403);
    expect((await staff.client.get('/seller/settings/team')).status).toBe(403);
    expect((await manager.client.get('/seller/settings/team')).status).toBe(200);
  });
});

describe('administración', () => {
  it('READ_ONLY puede ver pero no aprobar; exige motivo para rechazar', async () => {
    const { client } = await newSeller('admin-guard');
    const ruc = nextRuc();
    await onboardToSubmit(client, 'admin-guard-shop', ruc);
    const submit = await client.post('/seller/merchants/current/submit');
    const id = submit.body.id as string;

    expect((await readOnly.get(`/admin/merchants/${id}`)).status).toBe(200);
    expect((await readOnly.post(`/admin/merchants/${id}/approve`)).status).toBe(403);
    expect((await ops.post(`/admin/merchants/${id}/reject`, {})).status).toBe(400);
    expect((await ops.post(`/admin/merchants/${id}/reject`, { reason: 'no' })).status).toBe(400);
    // READ_ONLY ve el RUC enmascarado; OPERATIONS lo ve completo
    const ro = (await readOnly.get(`/admin/merchants/${id}`)).body;
    expect(ro.ruc).toBeNull();
    expect(ro.rucMasked).toBe(maskRuc(ruc));
    expect((await ops.get(`/admin/merchants/${id}`)).body.ruc).toBe(ruc);
    // La cola de solicitudes lo incluye
    const queue = await ops.get('/admin/merchants/applications?pageSize=100');
    expect(queue.body.data.some((m: { id: string }) => m.id === id)).toBe(true);
  });

  it('observar -> el vendedor corrige y reenvía -> rechazo definitivo queda en historial y auditoría', async () => {
    const { client } = await newSeller('ciclo');
    await onboardToSubmit(client, 'ciclo-shop');
    const id = (await client.post('/seller/merchants/current/submit')).body.id as string;

    const changes = await ops.post(`/admin/merchants/${id}/request-changes`, {
      reason: 'Falta adjuntar sustento del RUC',
    });
    expect(changes.body.status).toBe('NEEDS_INFO');
    const seller = await client.get('/seller/merchants/current');
    expect(seller.body.status).toBe('NEEDS_INFO');
    expect(seller.body.statusReason).toBe('Falta adjuntar sustento del RUC');
    // NEEDS_INFO permite editar y reenviar
    expect(
      (await client.patch('/seller/merchants/current', { description: 'Corregido' })).status,
    ).toBe(200);
    expect((await client.post('/seller/merchants/current/submit')).body.status).toBe('IN_REVIEW');

    const reject = await ops.post(`/admin/merchants/${id}/reject`, {
      reason: 'Documentación no válida',
    });
    expect(reject.body.status).toBe('REJECTED');
    // REJECTED es terminal: no se aprueba ni se reenvía
    expect((await ops.post(`/admin/merchants/${id}/approve`)).status).toBe(409);
    expect((await client.post('/seller/merchants/current/submit')).status).toBe(409);

    const timeline = (await client.get('/seller/merchants/current/timeline')).body as {
      toStatus: string;
      actorName: unknown;
    }[];
    expect(timeline.map((e) => e.toStatus)).toEqual([
      'REJECTED',
      'IN_REVIEW',
      'NEEDS_INFO',
      'IN_REVIEW',
      'DRAFT',
    ]);
    expect(timeline.every((e) => e.actorName === null)).toBe(true);

    const audits = await ctx.prisma.auditLog.findMany({
      where: { resourceId: id, action: { startsWith: 'merchant.' } },
    });
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining(['merchant.submit', 'merchant.request_changes', 'merchant.reject']),
    );
  });

  it('aprobaciones concurrentes: una sola transición, un solo evento', async () => {
    const { client } = await newSeller('carrera');
    await onboardToSubmit(client, 'carrera-shop');
    const id = (await client.post('/seller/merchants/current/submit')).body.id as string;
    const results = await Promise.all(
      [1, 2, 3, 4].map(() => ops.post(`/admin/merchants/${id}/approve`)),
    );
    expect(results.every((r) => r.status === 200 && r.body.status === 'APPROVED')).toBe(true);
    expect(
      await ctx.prisma.merchantStatusEvent.count({
        where: { merchantId: id, toStatus: 'APPROVED' },
      }),
    ).toBe(1);
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'MerchantApproved', aggregateId: id },
      }),
    ).toBe(1);
  });

  it('suspender oculta la tienda del público y conserva el histórico; reactivar la devuelve', async () => {
    const { client } = await newSeller('susp');
    await onboardToSubmit(client, 'susp-shop');
    const id = (await client.post('/seller/merchants/current/submit')).body.id as string;
    await ops.post(`/admin/merchants/${id}/approve`);
    const pub = new TestClient(ctx.app, 'storefront');
    expect((await pub.get('/merchants/susp-shop/public')).status).toBe(200);
    expect(
      (await ops.post(`/admin/merchants/${id}/suspend`, { reason: 'Reclamos reiterados' })).body
        .status,
    ).toBe('SUSPENDED');
    expect((await pub.get('/merchants/susp-shop/public')).status).toBe(404);
    expect(
      (await client.get('/seller/merchants/current/capabilities')).body.canPublishListings,
    ).toBe(false);
    expect(
      (await ops.post(`/admin/merchants/${id}/reactivate`, { reason: 'Caso resuelto' })).body
        .status,
    ).toBe('APPROVED');
    expect((await pub.get('/merchants/susp-shop/public')).status).toBe(200);
  });

  it('el dashboard muestra conteos reales y declara métricas pendientes', async () => {
    const res = await ops.get('/admin/dashboard');
    expect(res.status).toBe(200);
    const total = Object.values(res.body.merchantsByStatus as Record<string, number>).reduce(
      (a, b) => a + b,
      0,
    );
    expect(total).toBe(res.body.totals.merchants);
    expect(res.body.pendingMetrics.length).toBeGreaterThan(0);
  });

  it('la auditoría y el historial son append-only a nivel de base de datos', async () => {
    const log = await ctx.prisma.auditLog.findFirstOrThrow();
    await expect(
      ctx.prisma.auditLog.update({ where: { id: log.id }, data: { action: 'x' } }),
    ).rejects.toThrow();
    await expect(ctx.prisma.auditLog.delete({ where: { id: log.id } })).rejects.toThrow();
    const ev = await ctx.prisma.merchantStatusEvent.findFirstOrThrow();
    await expect(ctx.prisma.merchantStatusEvent.delete({ where: { id: ev.id } })).rejects.toThrow();
  });
});

describe('salud y configuración pública', () => {
  it('health/live, health/ready y public/config responden', async () => {
    const http = new TestClient(ctx.app, 'storefront');
    const { default: request } = await import('supertest');
    expect((await request(ctx.app.getHttpServer()).get('/health/live')).status).toBe(200);
    const ready = await request(ctx.app.getHttpServer()).get('/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.checks).toEqual({ database: 'up', redis: 'up', storage: 'up' });
    const cfg = await http.get('/public/config');
    expect(cfg.body).toMatchObject({ currency: 'PEN', testMode: true });
  });
});
