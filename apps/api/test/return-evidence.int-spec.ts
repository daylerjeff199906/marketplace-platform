import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PNG,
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
  setShippingRate,
  startTestApp,
  uniqueSlug,
  type Buyer,
  type Seller,
  type TestContext,
} from './helpers.js';

let ctx: TestContext;
let ops: TestClient;
let readOnly: TestClient;
let categoryId: string;
let seller: Seller;
let other: Seller;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  readOnly = await adminClient(ctx, 'READ_ONLY');
  categoryId = await makeCategory(ops, 'Evidencia');
  seller = await approvedSeller(ctx, ops, uniqueSlug('ev-a'));
  other = await approvedSeller(ctx, ops, uniqueSlug('ev-b'));
  await setShippingRate(seller, '15', '1500');
});
afterAll(async () => {
  await ctx.close();
});

/** Pedido entregado de 2 unidades y una devolución solicitada por el comprador. */
async function requestedReturn(): Promise<{ buyer: Buyer; returnId: string; orderId: string }> {
  const buyer = await quickBuyer(ctx, 'ev');
  const item = await approvedProduct(ops, seller, categoryId, `Item ${uniqueSlug('p')}`);
  const { listingId } = await activeListing(ops, seller, item, { priceMinor: '10000', stock: 10 });
  await addToCart(buyer, listingId, 2);
  const co = await placeCheckout(buyer, await makeAddress(buyer));
  const orderId = co.body.orders[0].id as string;
  await payOrder(buyer, orderId);
  await seller.client.post(`/seller/orders/${orderId}/prepare`);
  await seller.client.post(`/seller/orders/${orderId}/ship`, {
    carrier: 'Olva',
    trackingCode: 'T1',
  });
  await seller.client.post(`/seller/orders/${orderId}/deliver`);
  const orderItem = await ctx.prisma.orderItem.findFirstOrThrow({
    where: { sellerOrderId: orderId },
  });
  const r = await buyer.client.post(`/orders/${orderId}/returns`, {
    reason: 'DEFECTIVE',
    note: 'Llegó roto',
    items: [{ orderItemId: orderItem.id, quantity: 1 }],
  });
  expect(r.status).toBe(201);
  return { buyer, returnId: r.body.id as string, orderId };
}

const upload = (
  c: TestClient,
  path: string,
  file: Buffer = PNG,
  name = 'foto.png',
  type = 'image/png',
) => c.upload(path, file, name, type);

describe('evidencia de devoluciones', () => {
  it('el comprador adjunta fotos; la devolución las lista y la API las entrega con sesión', async () => {
    const { buyer, returnId } = await requestedReturn();
    const add = await upload(buyer.client, `/returns/${returnId}/evidence`);
    expect(add.status).toBe(201);
    expect(add.body).toHaveLength(1);
    expect(add.body[0]).toMatchObject({ side: 'BUYER', mime: 'image/png', filename: 'foto.png' });
    expect(
      (
        await upload(
          buyer.client,
          `/returns/${returnId}/evidence`,
          PDF,
          'factura.pdf',
          'application/pdf',
        )
      ).body,
    ).toHaveLength(2);
    const detail = (await buyer.client.get(`/returns/${returnId}`)).body;
    expect(detail.evidence).toHaveLength(2);
    // La descarga: imagen inline con cabeceras seguras; PDF como adjunto.
    const id = detail.evidence[0].id as string;
    const file = await buyer.client.download(`/returns/${returnId}/evidence/${id}/file`);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('image/png');
    expect(file.headers['content-disposition']).toContain('inline');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['cache-control']).toContain('no-store');
    const pdfId = detail.evidence[1].id as string;
    const pdf = await buyer.client.download(`/returns/${returnId}/evidence/${pdfId}/file`);
    expect(pdf.headers['content-disposition']).toContain('attachment');
  });

  it('rechaza archivos falsos, vacíos o demasiado grandes, y limita a 6 por parte', async () => {
    const { buyer, returnId } = await requestedReturn();
    const p = `/returns/${returnId}/evidence`;
    expect((await upload(buyer.client, p, Buffer.from('MZ-ejecutable'), 'foto.png')).status).toBe(
      400,
    );
    expect((await upload(buyer.client, p, Buffer.alloc(0))).status).toBe(400);
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    expect((await upload(buyer.client, p, big)).status).toBeGreaterThanOrEqual(400);
    // Un .png que en realidad es un PDF se guarda con su tipo REAL.
    const disguised = await upload(buyer.client, p, PDF, 'foto.png', 'image/png');
    expect(disguised.body[0].mime).toBe('application/pdf');
    for (let i = 0; i < 5; i++) expect((await upload(buyer.client, p)).status).toBe(201);
    const seventh = await upload(buyer.client, p);
    expect(seventh.status).toBe(409);
    expect(
      await ctx.prisma.returnEvidence.count({
        where: { returnId, side: 'BUYER', removedAt: null },
      }),
    ).toBe(6);
  });

  it('aislamiento: ni otro comprador ni otro comercio ven o suben archivos ajenos', async () => {
    const { buyer, returnId } = await requestedReturn();
    const add = await upload(buyer.client, `/returns/${returnId}/evidence`);
    const evId = add.body[0].id as string;
    const stranger = await quickBuyer(ctx, 'ev-x');
    expect((await upload(stranger.client, `/returns/${returnId}/evidence`)).status).toBe(404);
    expect(
      (await stranger.client.download(`/returns/${returnId}/evidence/${evId}/file`)).status,
    ).toBe(404);
    expect((await stranger.client.get(`/returns/${returnId}/evidence`)).status).toBe(404);
    // Otro comercio.
    expect((await upload(other.client, `/seller/returns/${returnId}/evidence`)).status).toBe(404);
    expect(
      (await other.client.download(`/seller/returns/${returnId}/evidence/${evId}/file`)).status,
    ).toBe(404);
    // Sin sesión.
    const anon = new TestClient(ctx.app, 'storefront');
    expect((await anon.download(`/returns/${returnId}/evidence/${evId}/file`)).status).toBe(401);
    // El comercio dueño sí la ve (en la devolución y descargando), y el backoffice también.
    expect((await seller.client.get(`/seller/returns/${returnId}`)).body.evidence).toHaveLength(1);
    expect(
      (await seller.client.download(`/seller/returns/${returnId}/evidence/${evId}/file`)).status,
    ).toBe(200);
    expect((await ops.download(`/admin/returns/${returnId}/evidence/${evId}/file`)).status).toBe(
      200,
    );
    expect(
      (await readOnly.download(`/admin/returns/${returnId}/evidence/${evId}/file`)).status,
    ).toBe(200);
    // La evidencia de un id de otra devolución no se puede pedir por la ruta de ésta.
    const second = await requestedReturn();
    expect(
      (await second.buyer.client.download(`/returns/${second.returnId}/evidence/${evId}/file`))
        .status,
    ).toBe(404);
  });

  it('el comprador solo retira mientras está sin responder; nada se borra de verdad', async () => {
    const { buyer, returnId } = await requestedReturn();
    const add = await upload(buyer.client, `/returns/${returnId}/evidence`);
    const keep = await upload(buyer.client, `/returns/${returnId}/evidence`);
    expect(keep.body).toHaveLength(2);
    const evId = add.body[0].id as string;
    const removed = await buyer.client.delete(`/returns/${returnId}/evidence/${evId}`);
    expect(removed.status).toBe(200);
    expect(removed.body).toHaveLength(1);
    expect((await buyer.client.download(`/returns/${returnId}/evidence/${evId}/file`)).status).toBe(
      404,
    );
    // La fila y el archivo se conservan (solo quedan ocultos).
    const row = await ctx.prisma.returnEvidence.findUniqueOrThrow({ where: { id: evId } });
    expect(row.removedAt).not.toBeNull();
    // La base impide borrar, reescribir o «restaurar».
    await expect(ctx.prisma.returnEvidence.delete({ where: { id: evId } })).rejects.toThrow();
    await expect(
      ctx.prisma.returnEvidence.update({ where: { id: evId }, data: { filename: 'otro.png' } }),
    ).rejects.toThrow();
    await expect(
      ctx.prisma.returnEvidence.update({ where: { id: evId }, data: { removedAt: null } }),
    ).rejects.toThrow();
    // Ya aprobada la devolución, el comprador no puede retirar lo que quedó en el expediente.
    expect(
      (
        await seller.client.post(`/seller/returns/${returnId}/approve`, {
          note: 'Envíalo a Av. Prueba 123',
        })
      ).status,
    ).toBe(200);
    const keepId = keep.body[0].id as string;
    expect((await buyer.client.delete(`/returns/${returnId}/evidence/${keepId}`)).status).toBe(409);
    // Auditoría de altas y bajas, sin contenido.
    expect(
      await ctx.prisma.auditLog.count({
        where: {
          action: 'return.evidence_add',
          metadata: { path: ['returnId'], equals: returnId },
        },
      }),
    ).toBe(2);
    expect(
      await ctx.prisma.auditLog.count({
        where: {
          action: 'return.evidence_remove',
          metadata: { path: ['returnId'], equals: returnId },
        },
      }),
    ).toBe(1);
  });

  it('el vendedor documenta lo recibido solo cuando corresponde y no puede borrar la evidencia del comprador', async () => {
    const { buyer, returnId } = await requestedReturn();
    const p = `/seller/returns/${returnId}/evidence`;
    // Todavía sin aprobar: el vendedor no adjunta.
    expect((await upload(seller.client, p)).status).toBe(409);
    await upload(buyer.client, `/returns/${returnId}/evidence`);
    await seller.client.post(`/seller/returns/${returnId}/approve`, {
      note: 'Envíalo a Av. Prueba 123, Lima',
    });
    const add = await upload(seller.client, p);
    expect(add.status).toBe(201);
    expect(add.body.map((e: { side: string }) => e.side)).toEqual(['BUYER', 'SELLER']);
    // El comprador ve las del vendedor (misma devolución) y ya no puede adjuntar si la devolución se cierra.
    const detail = (await buyer.client.get(`/returns/${returnId}`)).body;
    expect(detail.evidence).toHaveLength(2);
    expect(detail.decisionNote).toBe('Envíalo a Av. Prueba 123, Lima');
    // Recepción: el vendedor aún puede documentar; luego cerrar el expediente.
    const item = await ctx.prisma.orderItem.findFirstOrThrow({
      where: { returnItems: { some: { returnId } } },
    });
    const recv = await seller.client.post(`/seller/returns/${returnId}/receive`, {
      note: 'Recibido con golpes',
      items: [{ orderItemId: item.id, restock: false }],
    });
    expect(recv.status).toBe(200);
    expect((await upload(seller.client, p)).status).toBe(201);
    // El comprador ya no adjunta tras la recepción.
    expect((await upload(buyer.client, `/returns/${returnId}/evidence`)).status).toBe(409);
    // El vendedor no tiene ruta para retirar evidencia.
    const sellerEvId = add.body[1].id as string;
    expect((await seller.client.delete(`${p}/${sellerEvId}`)).status).toBeGreaterThanOrEqual(404);
  });
});
