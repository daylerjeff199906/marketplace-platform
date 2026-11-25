import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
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
let readOnly: TestClient;
let categoryId: string;
let owner: Seller;
let other: Seller;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  readOnly = await adminClient(ctx, 'READ_ONLY');
  categoryId = await makeCategory(ops, 'Ola1b');
  owner = await approvedSeller(ctx, ops, 'o1b-own');
  other = await approvedSeller(ctx, ops, 'o1b-oth');
  await setShippingRate(owner, '15', '1500');
});
afterAll(async () => {
  await ctx.close();
});

describe('documentos del vendedor', () => {
  it('rechaza archivos falsos, vacíos o sin tipo y los demasiado grandes', async () => {
    const up = (file: Buffer, kind = 'RUC_FICHA', name = 'x.pdf', mime = 'application/pdf') =>
      owner.client.upload('/seller/documents', file, name, mime, 'post', { kind });
    expect((await up(Buffer.from('<html>x</html>'))).status).toBe(400); // HTML disfrazado de PDF
    expect((await up(Buffer.alloc(5_300_000, 1))).status).toBeGreaterThanOrEqual(400);
    expect((await up(PDF, 'INVENTADO')).status).toBe(400);
    expect(
      (await owner.client.upload('/seller/documents', PDF, 'x.pdf', 'application/pdf')).status,
    ).toBe(400); // sin tipo
  });

  it('flujo completo: subir → revisar (rechazo con motivo) → corregir → aceptar → aviso por correo', async () => {
    const upload = (
      client: TestClient,
      kind: string,
      file = PDF,
      name = 'doc.pdf',
      mime = 'application/pdf',
    ) => client.upload('/seller/documents', file, name, mime, 'post', { kind });
    const first = await upload(owner.client, 'RUC_FICHA');
    expect(first.status).toBe(201);
    expect(first.body.checklist.find((c: { kind: string }) => c.kind === 'RUC_FICHA').status).toBe(
      'PENDING',
    );
    expect(
      first.body.checklist.find((c: { kind: string }) => c.kind === 'DNI_REPRESENTANTE').status,
    ).toBe('MISSING');
    expect(
      (await upload(owner.client, 'DNI_REPRESENTANTE', PNG, 'dni.png', 'image/png')).status,
    ).toBe(201);
    expect(
      (await upload(owner.client, 'OTRO', Buffer.from('<script>'), 'a.png', 'image/png')).status,
    ).toBe(400);
    const doc = first.body.documents[0];
    expect(doc).toMatchObject({ kind: 'RUC_FICHA', mime: 'application/pdf', status: 'PENDING' });

    // Descarga: el dueño sí, con cabeceras seguras; otro comercio y anónimo no.
    const own = await owner.client.get(`/seller/documents/${doc.id}/file`);
    expect(own.status).toBe(200);
    expect(own.headers['content-disposition']).toMatch(/attachment/);
    expect(own.headers['x-content-type-options']).toBe('nosniff');
    expect(own.headers['cache-control']).toMatch(/no-store/);
    expect((await other.client.get(`/seller/documents/${doc.id}/file`)).status).toBe(404);
    expect(
      (await new TestClient(ctx.app, 'seller').get(`/seller/documents/${doc.id}/file`)).status,
    ).toBe(401);
    expect((await other.client.get('/seller/documents')).body.documents).toHaveLength(0);
    expect((await other.client.delete(`/seller/documents/${doc.id}`)).status).toBe(404);

    // Backoffice: lectura sensible y decisión con permisos distintos.
    expect(
      (await ops.get(`/admin/merchants/${owner.merchantId}/documents`)).body.documents,
    ).toHaveLength(2);
    expect((await ops.get(`/admin/documents/${doc.id}/file`)).status).toBe(200);
    expect((await readOnly.get(`/admin/documents/${doc.id}/file`)).status).toBe(403); // sin lectura sensible
    expect((await readOnly.post(`/admin/documents/${doc.id}/accept`, {})).status).toBe(403);
    expect(
      (await owner.client.get(`/admin/documents/${doc.id}/file`)).status,
    ).toBeGreaterThanOrEqual(401);

    expect((await ops.post(`/admin/documents/${doc.id}/reject`, {})).status).toBe(400); // el rechazo exige motivo
    const rejected = await ops.post(`/admin/documents/${doc.id}/reject`, {
      note: 'La imagen está ilegible',
    });
    expect(rejected.status).toBe(200);
    expect(
      rejected.body.checklist.find((c: { kind: string }) => c.kind === 'RUC_FICHA').status,
    ).toBe('REJECTED');
    expect((await ops.post(`/admin/documents/${doc.id}/accept`, {})).status).toBe(409); // ya revisado
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'DocumentReviewed', aggregateId: doc.id },
      }),
    ).toBe(1);

    // Corrige: retira el rechazado y sube otro; lo aceptado ya no se puede retirar.
    expect((await owner.client.delete(`/seller/documents/${doc.id}`)).status).toBe(200);
    const again = await upload(owner.client, 'RUC_FICHA');
    const newDoc = again.body.documents.find(
      (d: { kind: string; status: string }) => d.kind === 'RUC_FICHA' && d.status === 'PENDING',
    );
    expect(
      (
        await ops.post(`/admin/documents/${newDoc.id}/accept`, { note: 'Conforme' })
      ).body.checklist.find((c: { kind: string }) => c.kind === 'RUC_FICHA').status,
    ).toBe('ACCEPTED');
    expect((await owner.client.delete(`/seller/documents/${newDoc.id}`)).status).toBe(409);
    expect(
      await ctx.prisma.auditLog.count({
        where: { action: 'document.accepted', resourceId: newDoc.id },
      }),
    ).toBe(1);
  });

  it('el personal de bodega no accede a documentos del comercio', async () => {
    const email = uniqueEmail('docstaff');
    await registerVerified(ctx, email, 'SELLER');
    const staff = await login(ctx, email, 'SELLER');
    const inv = await owner.client.post('/seller/settings/team/invitations', {
      email,
      role: 'STAFF',
    });
    const ev = await ctx.prisma.outboxEvent.findFirstOrThrow({
      where: { eventType: 'TeamInvitationCreated', aggregateId: inv.body.id },
    });
    const token = ctx.secretBox.decrypt((ev.payload as { tokenEnc: string }).tokenEnc);
    await staff.post('/seller/invitations/accept', { token });
    await staff.post('/seller/merchants/select', { merchantId: owner.merchantId });
    expect((await staff.get('/seller/documents')).status).toBe(403);
  });
});

describe('equipo desde el backoffice', () => {
  it('soporte lista, invita y quita miembros con auditoría; sin permiso no puede', async () => {
    const email = uniqueEmail('adm-inv');
    await registerVerified(ctx, email, 'SELLER');
    const base = `/admin/merchants/${other.merchantId}/team`;
    const team = await ops.get(base);
    expect(team.status).toBe(200);
    expect(team.body.members).toHaveLength(1);
    expect((await readOnly.post(`${base}/invitations`, { email, role: 'STAFF' })).status).toBe(403);
    const inv = await ops.post(`${base}/invitations`, { email, role: 'STAFF' });
    expect(inv.status).toBe(201);
    expect((await ops.get(base)).body.invitations).toHaveLength(1);
    expect((await ops.delete(`${base}/invitations/${inv.body.id}`)).status).toBe(204);
    expect(
      await ctx.prisma.auditLog.count({
        where: { action: 'team.invite', merchantId: other.merchantId },
      }),
    ).toBe(1);
    // No se quita al propietario; un comercio ajeno al id usado → 404.
    const ownerRow = await ctx.prisma.merchantMember.findFirstOrThrow({
      where: { merchantId: other.merchantId, role: 'OWNER' },
    });
    expect((await ops.delete(`${base}/${ownerRow.userId}`)).status).toBe(409);
    expect((await ops.delete(`${base}/${randomUUID()}`)).status).toBe(404);
    expect((await owner.client.get(base)).status).toBeGreaterThanOrEqual(401);
  });
});

describe('umbral de stock, duplicar y filtros de pedidos', () => {
  it('el umbral de stock bajo es configurable y se aplica al inventario y al dashboard', async () => {
    const item = await approvedProduct(ops, owner, categoryId, `Item ${uniqueSlug('p')}`);
    const { listingId } = await activeListing(ops, owner, item, { priceMinor: '5000', stock: 8 });
    const inv = async () =>
      (await owner.client.get('/seller/inventory')).body.data.find(
        (r: { listingId: string }) => r.listingId === listingId,
      );
    expect((await inv()).lowStock).toBe(false); // 8 > 5 (por defecto)
    const before = (await owner.client.get('/seller/dashboard')).body.metrics.criticalStock;

    expect(
      (await owner.client.patch('/seller/store', { lowStockThreshold: 10 })).body.lowStockThreshold,
    ).toBe(10);
    expect((await inv()).lowStock).toBe(true); // 8 ≤ 10
    expect((await owner.client.get('/seller/dashboard')).body.metrics.criticalStock).toBe(
      before + 1,
    );
    expect((await owner.client.patch('/seller/store', { lowStockThreshold: -1 })).status).toBe(400);
    expect((await owner.client.patch('/seller/store', { lowStockThreshold: 5000 })).status).toBe(
      400,
    );
    expect((await other.client.get('/seller/store')).body.lowStockThreshold).toBe(5); // no afecta a otro comercio
    await owner.client.patch('/seller/store', { lowStockThreshold: 5 });
  });

  it('duplicar una ficha propia crea un borrador con las variantes y sin imágenes ni ofertas; no se duplica lo ajeno', async () => {
    const item = await approvedProduct(ops, owner, categoryId, `Original ${uniqueSlug('p')}`);
    const dup = await owner.client.post(`/seller/products/${item.productId}/duplicate`);
    expect(dup.status).toBe(201);
    expect(dup.body.name).toMatch(/\(copia\)$/);
    expect(dup.body.status).toBe('DRAFT');
    expect(dup.body.media).toHaveLength(0);
    expect(dup.body.id).not.toBe(item.productId);
    expect((await other.client.post(`/seller/products/${item.productId}/duplicate`)).status).toBe(
      404,
    );
    expect((await owner.client.post(`/seller/products/${randomUUID()}/duplicate`)).status).toBe(
      404,
    );
  });

  it('filtra pedidos por rango de fechas (hora de Lima) y rechaza fechas inválidas', async () => {
    const buyer = await quickBuyer(ctx, 'rng');
    const item = await approvedProduct(ops, owner, categoryId, `Item ${uniqueSlug('p')}`);
    const { listingId } = await activeListing(ops, owner, item, { priceMinor: '10000', stock: 5 });
    await addToCart(buyer, listingId, 1);
    const co = await placeCheckout(buyer, await makeAddress(buyer));
    const orderId = co.body.orders[0].id as string;
    await payOrder(buyer, orderId);
    const ids = async (qs: string) =>
      (await owner.client.get(`/seller/orders${qs}`)).body.data.map((o: { id: string }) => o.id);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', {
      timeZone: 'America/Lima',
    });
    const lastWeek = new Date(Date.now() - 7 * 86_400_000).toLocaleDateString('en-CA', {
      timeZone: 'America/Lima',
    });
    expect(await ids(`?from=${today}&to=${today}`)).toContain(orderId);
    expect(await ids(`?from=${tomorrow}`)).not.toContain(orderId);
    expect(await ids(`?to=${lastWeek}`)).not.toContain(orderId);
    expect((await owner.client.get('/seller/orders?from=ayer')).status).toBe(400);
    expect(
      (await other.client.get(`/seller/orders?from=${today}`)).body.data.map(
        (o: { id: string }) => o.id,
      ),
    ).not.toContain(orderId);
  });
});

describe('centro de notificaciones', () => {
  it('deriva el feed de hechos reales, cuenta lo no leído y se marca como visto', async () => {
    const buyer = await quickBuyer(ctx, 'ntf');
    const item = await approvedProduct(ops, owner, categoryId, `Item ${uniqueSlug('p')}`);
    const { listingId } = await activeListing(ops, owner, item, { priceMinor: '10000', stock: 5 });
    await addToCart(buyer, listingId, 1);
    const co = await placeCheckout(buyer, await makeAddress(buyer));
    const orderId = co.body.orders[0].id as string;
    await payOrder(buyer, orderId);

    const feed = await owner.client.get('/seller/notifications');
    expect(feed.status).toBe(200);
    const paid = feed.body.items.find((i: { id: string }) => i.id === `order-paid:${orderId}`);
    expect(paid).toMatchObject({ tone: 'ok', href: `/orders/${orderId}` });
    expect(feed.body.unreadCount).toBeGreaterThanOrEqual(1);

    expect((await owner.client.post('/seller/notifications/seen')).status).toBe(204);
    const after = await owner.client.get('/seller/notifications');
    expect(after.body.unreadCount).toBe(0);
    expect(after.body.items.length).toBe(feed.body.items.length); // el historial se conserva
    // El otro comercio no ve estos eventos y su contador es independiente.
    expect(
      (await other.client.get('/seller/notifications')).body.items.some(
        (i: { id: string }) => i.id === `order-paid:${orderId}`,
      ),
    ).toBe(false);
    expect((await new TestClient(ctx.app, 'seller').get('/seller/notifications')).status).toBe(401);
  });
});
