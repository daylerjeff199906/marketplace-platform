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
  nextRuc,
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
let finance: TestClient;
let readOnly: TestClient;
let categoryId: string;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  finance = await adminClient(ctx, 'FINANCE_ADMIN');
  readOnly = await adminClient(ctx, 'READ_ONLY');
  categoryId = await makeCategory(ops, 'Cambios');
});
afterAll(async () => {
  await ctx.close();
});

const taxBody = (over: Record<string, unknown> = {}) => ({
  ruc: nextRuc(),
  legalName: 'Nueva Razón Social SAC',
  fiscalAddress: 'Av. Nueva 456, Lima',
  ubigeo: '150101',
  reason: 'Cambiamos de razón social por reorganización',
  password: PASSWORD,
  ...over,
});

async function addMember(s: Seller, role: 'MANAGER' | 'STAFF' = 'MANAGER') {
  const email = uniqueEmail('mem');
  const userId = await registerVerified(ctx, email, 'SELLER');
  await ctx.prisma.merchantMember.create({ data: { merchantId: s.merchantId, userId, role } });
  return { userId, email };
}

const taxProfileOf = (s: Seller) =>
  ctx.prisma.merchantTaxProfile.findMany({
    where: { merchantId: s.merchantId },
    orderBy: { createdAt: 'asc' },
  });
const merchantOf = (s: Seller) =>
  ctx.prisma.merchant.findUniqueOrThrow({ where: { id: s.merchantId } });

async function paidInvoiceStatus(s: Seller): Promise<string> {
  await setShippingRate(s, '15', '1000');
  const item = await approvedProduct(ops, s, categoryId, `Item ${uniqueSlug('p')}`);
  const { listingId } = await activeListing(ops, s, item, { priceMinor: '10000', stock: 5 });
  const buyer = await quickBuyer(ctx, 'chg');
  await addToCart(buyer, listingId, 1);
  const co = await placeCheckout(buyer, await makeAddress(buyer));
  const orderId = co.body.orders[0].id as string;
  await payOrder(buyer, orderId);
  return (await ctx.prisma.invoice.findFirstOrThrow({ where: { sellerOrderId: orderId } })).status;
}

describe('cambio de RUC o datos tributarios', () => {
  it('solo el titular lo pide, con contraseña, y solo un comercio aprobado; una pendiente por tipo', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ch-a'));
    const path = '/seller/merchant-changes/tax-profile';
    // Sin contraseña / contraseña incorrecta.
    const noPass = await seller.client.post(path, taxBody({ password: undefined }));
    expect(noPass.status).toBe(400);
    expect(noPass.body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await seller.client.post(path, taxBody({ password: 'otra-cosa-1234' }))).status).toBe(
      400,
    );
    // Validación.
    expect((await seller.client.post(path, taxBody({ ruc: '12345678901' }))).status).toBe(400);
    expect((await seller.client.post(path, taxBody({ reason: 'corto' }))).status).toBe(400);
    // Un gerente no puede pedirlo (solo el titular).
    const mgr = await addMember(seller, 'MANAGER');
    const mgrClient = await login(ctx, mgr.email, 'SELLER');
    await mgrClient.post('/seller/merchants/select', { merchantId: seller.merchantId });
    expect((await mgrClient.post(path, taxBody())).status).toBe(403);
    // El titular sí.
    const ok = await seller.client.post(path, taxBody());
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ kind: 'TAX_PROFILE', status: 'PENDING' });
    expect(ok.body.tax.currentRucMasked).toBeTruthy();
    // Nada cambió todavía.
    expect(await taxProfileOf(seller)).toHaveLength(1);
    // Una sola pendiente por tipo.
    expect((await seller.client.post(path, taxBody())).status).toBe(409);
    // El gerente puede VER el estado (no crear ni cancelar).
    expect((await mgrClient.get('/seller/merchant-changes')).body).toHaveLength(1);
    expect((await mgrClient.post(`/seller/merchant-changes/${ok.body.id}/cancel`)).status).toBe(
      403,
    );
    // Cancelar libera el cupo.
    const cancel = await seller.client.post(`/seller/merchant-changes/${ok.body.id}/cancel`);
    expect(cancel.status).toBe(200);
    expect(cancel.body[0].status).toBe('CANCELED');
    expect((await seller.client.post(path, taxBody())).status).toBe(201);
  });

  it('un comercio que aún no está aprobado no usa este trámite; un RUC ajeno es 409', async () => {
    const email = uniqueEmail('ch-draft');
    await registerVerified(ctx, email, 'SELLER');
    const client = await login(ctx, email, 'SELLER');
    await client.post(
      '/seller/merchants',
      {
        name: 'Borrador',
        slug: uniqueSlug('ch-draft'),
        contactEmail: 'c@example.test',
        contactPhone: '+51 999 888 777',
      },
      { 'idempotency-key': uniqueSlug('k') },
    );
    expect((await client.post('/seller/merchant-changes/tax-profile', taxBody())).status).toBe(409);

    const seller = await approvedSeller(ctx, ops, uniqueSlug('ch-b'));
    const other = await approvedSeller(ctx, ops, uniqueSlug('ch-c'));
    const otherRuc = (await taxProfileOf(other))[0]!.ruc;
    const dup = await seller.client.post(
      '/seller/merchant-changes/tax-profile',
      taxBody({ ruc: otherRuc }),
    );
    expect(dup.status).toBe(409);
    // Los mismos datos que ya tiene: nada que cambiar.
    const mine = (await taxProfileOf(seller))[0]!;
    expect(
      (
        await seller.client.post(
          '/seller/merchant-changes/tax-profile',
          taxBody({
            ruc: mine.ruc,
            legalName: mine.legalName,
            fiscalAddress: mine.fiscalAddress,
            ubigeo: mine.ubigeo,
          }),
        )
      ).status,
    ).toBe(409);
    // El alta directa de datos tributarios sigue bloqueada para un comercio aprobado y apunta al trámite.
    const direct = await seller.client.put('/seller/merchants/current/tax-profile', {
      ruc: nextRuc(),
      legalName: 'Directo SAC',
      fiscalAddress: 'Av. Directa 1',
      ubigeo: '150101',
    });
    expect(direct.status).toBe(409);
    expect(direct.body.error.message).toMatch(/Titular y RUC/);
  });

  it('aprobar con RUC distinto: el anterior queda SUPERSEDED, el nuevo «por verificar», baja el nivel y los comprobantes quedan en espera', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ch-d'), { verify: false });
    const [oldProfile] = await taxProfileOf(seller);
    expect((await finance.post(`/admin/billing/issuers/${oldProfile!.id}/verify`, {})).status).toBe(
      200,
    );
    expect(await merchantOf(seller)).toMatchObject({ verificationLevel: 'BUSINESS_VERIFIED' });
    // Con RUC verificado el comprobante se encola normalmente (no queda en espera).
    expect(await paidInvoiceStatus(seller)).not.toBe('ON_HOLD');

    const evidence = await seller.client.upload(
      '/seller/documents',
      PDF,
      'ficha.pdf',
      'application/pdf',
      'post',
      {
        kind: 'RUC_FICHA',
      },
    );
    expect(evidence.status).toBe(201);
    const docId = evidence.body.documents[0].id as string;
    const body = taxBody({ documentIds: [docId] });
    const req = await seller.client.post('/seller/merchant-changes/tax-profile', body);
    expect(req.status).toBe(201);
    expect(req.body.documents).toHaveLength(1);
    // Documentos ajenos no se aceptan.
    const other = await approvedSeller(ctx, ops, uniqueSlug('ch-e'));
    expect(
      (
        await other.client.post(
          '/seller/merchant-changes/tax-profile',
          taxBody({ documentIds: [docId] }),
        )
      ).status,
    ).toBe(404);

    // El admin ve la cola; sin permiso sensible el RUC nuevo va enmascarado.
    const queue = await readOnly.get('/admin/merchant-changes?status=PENDING&pageSize=100');
    const row = queue.body.data.find((c: { id: string }) => c.id === req.body.id);
    expect(row.tax.ruc).toBeNull();
    expect(row.tax.rucMasked).toMatch(/\*/);
    expect(
      (await ops.get('/admin/merchant-changes?status=PENDING&pageSize=100')).body.data.find(
        (c: { id: string }) => c.id === req.body.id,
      ).tax.ruc,
    ).toBe(body.ruc);
    // READ_ONLY no decide; el vendedor no entra al backoffice.
    expect((await readOnly.post(`/admin/merchant-changes/${req.body.id}/approve`, {})).status).toBe(
      403,
    );
    expect(
      (await seller.client.post(`/admin/merchant-changes/${req.body.id}/approve`, {})).status,
    ).toBeGreaterThanOrEqual(401);

    const approve = await ops.post(`/admin/merchant-changes/${req.body.id}/approve`, {
      note: 'Documentación conforme',
    });
    expect(approve.status).toBe(200);
    expect(approve.body).toMatchObject({
      status: 'APPROVED',
      decisionNote: 'Documentación conforme',
    });
    const profiles = await taxProfileOf(seller);
    expect(profiles).toHaveLength(2);
    expect(profiles[0]).toMatchObject({ id: oldProfile!.id, status: 'SUPERSEDED' });
    expect(profiles[1]).toMatchObject({
      ruc: body.ruc,
      legalName: body.legalName,
      status: 'PENDING_VERIFICATION',
    });
    // Sin identidad verificada, el RUC pendiente deja al comercio sin habilitación para vender.
    expect(await merchantOf(seller)).toMatchObject({ verificationLevel: 'UNVERIFIED' });
    expect((await seller.client.get('/seller/merchants/current')).body.canSell).toBe(false);
    // Los comprobantes nuevos quedan EN ESPERA hasta verificar el nuevo emisor (invariante 9).
    // (El comercio ya no puede recibir pedidos: se comprueba el emisor directamente.)
    expect(
      await ctx.prisma.merchantTaxProfile.count({
        where: { merchantId: seller.merchantId, status: 'VERIFIED' },
      }),
    ).toBe(0);
    // Verificar el nuevo RUC lo habilita de nuevo.
    expect(
      (await finance.post(`/admin/billing/issuers/${profiles[1]!.id}/verify`, {})).status,
    ).toBe(200);
    expect(await merchantOf(seller)).toMatchObject({ verificationLevel: 'BUSINESS_VERIFIED' });
    // Doble decisión: ya decidida.
    expect((await ops.post(`/admin/merchant-changes/${req.body.id}/approve`, {})).status).toBe(409);
    expect(
      (await ops.post(`/admin/merchant-changes/${req.body.id}/reject`, { note: 'tarde ya' }))
        .status,
    ).toBe(409);
    // Auditoría.
    expect(
      await ctx.prisma.auditLog.count({
        where: { merchantId: seller.merchantId, action: 'merchant.change_approved' },
      }),
    ).toBe(1);
  });

  it('con identidad verificada, cambiar el RUC solo reemplaza al emisor; los comprobantes nuevos quedan en espera', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ch-f'));
    const [oldProfile] = await taxProfileOf(seller);
    await finance.post(`/admin/billing/issuers/${oldProfile!.id}/verify`, {});
    const req = await seller.client.post('/seller/merchant-changes/tax-profile', taxBody());
    expect((await ops.post(`/admin/merchant-changes/${req.body.id}/approve`, {})).status).toBe(200);
    // Identidad verificada: sigue vendiendo (nivel «Identidad verificada»)...
    expect(await merchantOf(seller)).toMatchObject({ verificationLevel: 'IDENTITY_VERIFIED' });
    // ...pero sin emisor verificado el comprobante se retiene (nunca se emite con el RUC viejo).
    expect(await paidInvoiceStatus(seller)).toBe('ON_HOLD');
  });

  it('con el mismo RUC corrige razón social y domicilio sin crear otro perfil', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ch-g'));
    const [profile] = await taxProfileOf(seller);
    const req = await seller.client.post(
      '/seller/merchant-changes/tax-profile',
      taxBody({
        ruc: profile!.ruc,
        legalName: 'Razón Social Corregida SAC',
        fiscalAddress: 'Calle Corregida 77',
      }),
    );
    expect(req.status).toBe(201);
    expect((await ops.post(`/admin/merchant-changes/${req.body.id}/approve`, {})).status).toBe(200);
    const after = await taxProfileOf(seller);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      id: profile!.id,
      legalName: 'Razón Social Corregida SAC',
      fiscalAddress: 'Calle Corregida 77',
      status: 'PENDING_VERIFICATION',
    });
  });

  it('rechazar exige motivo, no cambia nada y deja la solicitud inmutable (también en la base)', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ch-h'));
    const req = await seller.client.post('/seller/merchant-changes/tax-profile', taxBody());
    expect((await ops.post(`/admin/merchant-changes/${req.body.id}/reject`, {})).status).toBe(409);
    expect(
      (await ops.post(`/admin/merchant-changes/${req.body.id}/reject`, { note: 'ok' })).status,
    ).toBe(409);
    const rejected = await ops.post(`/admin/merchant-changes/${req.body.id}/reject`, {
      note: 'La ficha RUC no coincide',
    });
    expect(rejected.body).toMatchObject({
      status: 'REJECTED',
      decisionNote: 'La ficha RUC no coincide',
    });
    expect(await taxProfileOf(seller)).toHaveLength(1);
    expect((await seller.client.get('/seller/merchant-changes')).body[0]).toMatchObject({
      status: 'REJECTED',
      decisionNote: 'La ficha RUC no coincide',
    });
    // Lo decidido no se puede cambiar ni borrar.
    await expect(
      ctx.prisma.merchantChangeRequest.update({
        where: { id: req.body.id },
        data: { status: 'APPROVED' },
      }),
    ).rejects.toThrow();
    await expect(
      ctx.prisma.merchantChangeRequest.delete({ where: { id: req.body.id } }),
    ).rejects.toThrow();
    // Tras un rechazo se puede volver a pedir.
    expect(
      (await seller.client.post('/seller/merchant-changes/tax-profile', taxBody())).status,
    ).toBe(201);
  });

  it('la cola filtra por estado y tipo; cada comercio solo ve lo suyo', async () => {
    const a = await approvedSeller(ctx, ops, uniqueSlug('ch-i'));
    const b = await approvedSeller(ctx, ops, uniqueSlug('ch-j'));
    const ra = await a.client.post('/seller/merchant-changes/tax-profile', taxBody());
    expect((await b.client.get('/seller/merchant-changes')).body).toEqual([]);
    expect((await b.client.post(`/seller/merchant-changes/${ra.body.id}/cancel`)).status).toBe(404);
    const list = await ops.get(
      '/admin/merchant-changes?status=PENDING&kind=TAX_PROFILE&pageSize=100',
    );
    expect(list.body.data.some((c: { id: string }) => c.id === ra.body.id)).toBe(true);
    const wrong = await ops.get(
      '/admin/merchant-changes?status=APPROVED&kind=OWNERSHIP&pageSize=100',
    );
    expect(wrong.body.data.some((c: { id: string }) => c.id === ra.body.id)).toBe(false);
    expect((await ops.get('/admin/merchant-changes?status=LOQUESEA')).status).toBe(400);
    const dash = await ops.get('/admin/dashboard');
    expect(
      dash.body.alerts.find((x: { key: string }) => x.key === 'merchant_changes_pending').count,
    ).toBeGreaterThanOrEqual(1);
  });
});

describe('cambio de titular', () => {
  it('el nuevo titular debe ser un miembro activo con correo confirmado; no puedes elegirte a ti', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ow-a'));
    const path = '/seller/merchant-changes/ownership';
    const body = (id: string) => ({
      newOwnerUserId: id,
      reason: 'Traspaso del negocio a mi socia',
      password: PASSWORD,
    });
    expect((await seller.client.post(path, body(seller.userId))).status).toBe(409);
    // Alguien que no es del equipo.
    const stranger = await registerVerified(ctx, uniqueEmail('ow-x'), 'SELLER');
    expect((await seller.client.post(path, body(stranger))).status).toBe(404);
    // Miembro con el correo sin confirmar.
    const email = uniqueEmail('ow-unv');
    await new TestClient(ctx.app, 'seller').post('/auth/register', {
      email,
      password: PASSWORD,
      displayName: 'Sin confirmar',
      audience: 'SELLER',
    });
    const unv = await ctx.prisma.user.findUniqueOrThrow({ where: { emailNormalized: email } });
    await ctx.prisma.merchantMember.create({
      data: { merchantId: seller.merchantId, userId: unv.id, role: 'STAFF' },
    });
    expect((await seller.client.post(path, body(unv.id))).status).toBe(409);
    // Sin contraseña.
    const good = await addMember(seller);
    expect(
      (await seller.client.post(path, { ...body(good.userId), password: undefined })).status,
    ).toBe(400);
    expect((await seller.client.post(path, body(good.userId))).status).toBe(201);
    expect((await seller.client.post(path, body(good.userId))).status).toBe(409); // una pendiente
  });

  it('aprobar intercambia roles (un solo titular), revoca la cuenta de cobro y reinicia la identidad', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ow-b'));
    expect(
      await ctx.prisma.providerConnection.count({
        where: { merchantId: seller.merchantId, status: 'CONNECTED' },
      }),
    ).toBe(1);
    expect(await merchantOf(seller)).toMatchObject({
      identityDocStatus: 'VERIFIED',
      verificationLevel: 'IDENTITY_VERIFIED',
    });
    const next = await addMember(seller, 'STAFF');
    const req = await seller.client.post('/seller/merchant-changes/ownership', {
      newOwnerUserId: next.userId,
      reason: 'Traspaso a la nueva administradora',
      password: PASSWORD,
    });
    expect(req.status).toBe(201);
    expect(req.body.newOwner).toMatchObject({ userId: next.userId, email: next.email });

    const approve = await ops.post(`/admin/merchant-changes/${req.body.id}/approve`, {});
    expect(approve.status).toBe(200);
    const members = await ctx.prisma.merchantMember.findMany({
      where: { merchantId: seller.merchantId },
    });
    expect(members.filter((m) => m.role === 'OWNER' && m.status === 'ACTIVE')).toHaveLength(1);
    expect(members.find((m) => m.userId === next.userId)!.role).toBe('OWNER');
    expect(members.find((m) => m.userId === seller.userId)!.role).toBe('MANAGER');
    // Cuenta de cobro revocada; identidad reiniciada (era de otra persona).
    expect(
      await ctx.prisma.providerConnection.count({
        where: { merchantId: seller.merchantId, status: 'CONNECTED' },
      }),
    ).toBe(0);
    expect(await merchantOf(seller)).toMatchObject({
      identityDocStatus: 'NOT_PROVIDED',
      identityDocType: null,
      identityDocNumber: null,
      verificationLevel: 'UNVERIFIED',
    });
    // El nuevo titular opera y puede pedir nuevos trámites; el anterior ya no.
    const nextClient = await login(ctx, next.email, 'SELLER');
    await nextClient.post('/seller/merchants/select', { merchantId: seller.merchantId });
    const me = (await nextClient.get('/seller/merchants/current')).body;
    expect(me).toMatchObject({ myRole: 'OWNER', canSell: false });
    expect((await seller.client.get('/seller/merchants/current')).body.myRole).toBe('MANAGER');
    expect(
      (await seller.client.post('/seller/merchant-changes/tax-profile', taxBody())).status,
    ).toBe(403);
    // Sin cuenta de cobro, no se puede comprar a este comercio hasta que el nuevo titular conecte la suya.
    expect(
      (await nextClient.get('/seller/merchants/current/capabilities')).body.canReceivePayments,
    ).toBe(false);
    // Correo al solicitante y al nuevo titular.
    const events = await ctx.prisma.outboxEvent.findMany({
      where: { eventType: 'MerchantChangeDecided', aggregateId: req.body.id },
    });
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({
      approved: true,
      kind: 'OWNERSHIP',
      newOwnerUserId: next.userId,
    });
  });

  it('si el titular cambió antes de decidir la solicitud queda vieja (409) y la base no la modifica', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ow-c'));
    const a = await addMember(seller);
    const b = await addMember(seller);
    const reqA = await seller.client.post('/seller/merchant-changes/ownership', {
      newOwnerUserId: a.userId,
      reason: 'Primer traspaso solicitado',
      password: PASSWORD,
    });
    // Otro camino cambia al titular (p. ej. soporte) antes de decidir.
    const owner = await ctx.prisma.merchantMember.findFirstOrThrow({
      where: { merchantId: seller.merchantId, role: 'OWNER' },
    });
    await ctx.prisma.merchantMember.update({ where: { id: owner.id }, data: { role: 'MANAGER' } });
    await ctx.prisma.merchantMember.updateMany({
      where: { merchantId: seller.merchantId, userId: b.userId },
      data: { role: 'OWNER' },
    });
    const res = await ops.post(`/admin/merchant-changes/${reqA.body.id}/approve`, {});
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/titular actual cambió/);
    // Nada se aplicó y la solicitud sigue pendiente (la transacción revirtió el reclamo).
    const row = await ctx.prisma.merchantChangeRequest.findUniqueOrThrow({
      where: { id: reqA.body.id },
    });
    expect(row.status).toBe('PENDING');
    expect(
      await ctx.prisma.merchantMember.count({
        where: { merchantId: seller.merchantId, role: 'OWNER', status: 'ACTIVE' },
      }),
    ).toBe(1);
    // Se puede rechazar con motivo.
    expect(
      (
        await ops.post(`/admin/merchant-changes/${reqA.body.id}/reject`, {
          note: 'Quedó desactualizada',
        })
      ).status,
    ).toBe(200);
  });

  it('decisiones simultáneas: solo una gana y el traspaso se aplica una vez', async () => {
    const seller = await approvedSeller(ctx, ops, uniqueSlug('ow-d'));
    const next = await addMember(seller);
    const req = await seller.client.post('/seller/merchant-changes/ownership', {
      newOwnerUserId: next.userId,
      reason: 'Traspaso concurrente de prueba',
      password: PASSWORD,
    });
    const other = await adminClient(ctx, 'OPERATIONS_ADMIN');
    const results = await Promise.all([
      ops.post(`/admin/merchant-changes/${req.body.id}/approve`, {}),
      other.post(`/admin/merchant-changes/${req.body.id}/approve`, {}),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await ctx.prisma.merchantMember.count({
        where: { merchantId: seller.merchantId, role: 'OWNER', status: 'ACTIVE' },
      }),
    ).toBe(1);
    expect(
      await ctx.prisma.auditLog.count({
        where: { merchantId: seller.merchantId, action: 'merchant.change_approved' },
      }),
    ).toBe(1);
  });
});
