import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FakeFiscalProvider,
  PseApiFiscalProvider,
  processPendingInvoices,
  type FiscalDocument,
  type FiscalProvider,
  type FiscalResult,
} from '@marketplace/database';
import {
  TestClient,
  activeListing,
  addToCart,
  adminClient,
  approvedProduct,
  approvedSeller,
  makeAddress,
  makeCategory,
  payOrder,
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
let finance: TestClient;
let readOnly: TestClient;
let categoryId: string;
let sellerA: Seller;
let sellerB: Seller;
const RUC_COMPRADOR = '20131312955';

beforeAll(async () => {
  ctx = await startTestApp();
  ops = await adminClient(ctx, 'OPERATIONS_ADMIN');
  finance = await adminClient(ctx, 'FINANCE_ADMIN');
  readOnly = await adminClient(ctx, 'READ_ONLY');
  categoryId = await makeCategory(ops, 'Fiscal');
  sellerA = await approvedSeller(ctx, ops, 'fis-a');
  sellerB = await approvedSeller(ctx, ops, 'fis-b');
  await setShippingRate(sellerA, '15', '1500');
  await setShippingRate(sellerB, '15', '1000');
});
afterAll(async () => {
  await ctx.close();
});

async function verifyIssuer(seller: Seller) {
  const p = await ctx.prisma.merchantTaxProfile.findFirstOrThrow({
    where: { merchantId: seller.merchantId },
  });
  const res = await ops.post(`/admin/billing/issuers/${p.id}/verify`);
  expect(res.status).toBe(200);
  return p;
}

async function paidOrder(
  seller: Seller,
  opts: { price?: string; qty?: number; billing?: Record<string, string> } = {},
): Promise<{ buyer: Buyer; orderId: string; intentId: string; invoiceId: string }> {
  const buyer = await quickBuyer(ctx, 'fis');
  const item = await approvedProduct(ops, seller, categoryId, `Item ${uniqueSlug('p')}`);
  const { listingId } = await activeListing(ops, seller, item, {
    priceMinor: opts.price ?? '10000',
    stock: 20,
  });
  await addToCart(buyer, listingId, opts.qty ?? 2);
  const addressId = await makeAddress(buyer);
  const co = await buyer.client.post(
    '/checkouts',
    { addressId, ...(opts.billing ? { billing: opts.billing } : {}) },
    { 'idempotency-key': randomUUID() },
  );
  if (co.status !== 201) throw new Error(`checkout falló: ${co.status} ${JSON.stringify(co.body)}`);
  const orderId = co.body.orders[0].id as string;
  const intentId = await payOrder(buyer, orderId);
  const invoice = await ctx.prisma.invoice.findFirstOrThrow({
    where: { sellerOrderId: orderId, type: { not: 'NOTA_CREDITO' } },
  });
  return { buyer, orderId, intentId, invoiceId: invoice.id };
}

const run = (provider: FiscalProvider = new FakeFiscalProvider(), now?: Date) =>
  processPendingInvoices(ctx.prisma, provider, now ? { now } : {});

describe('solicitud fiscal al pagar y emisión asíncrona', () => {
  it('sin emisor verificado queda en espera; al verificarlo se numera, se emite (SIMULADO) y se avisa una vez', async () => {
    const o = await paidOrder(sellerA);
    let inv = await ctx.prisma.invoice.findUniqueOrThrow({
      where: { id: o.invoiceId },
      include: { items: true },
    });
    expect(inv).toMatchObject({
      status: 'ON_HOLD',
      type: 'BOLETA',
      number: null,
      series: null,
      merchantTaxProfileId: null,
    });
    expect(inv.recipientName).toBe('CLIENTES VARIOS');
    expect(inv.totalMinor).toBe(21500n); // 2 × S/ 100 + envío S/ 15
    expect(inv.subtotalMinor + inv.taxMinor).toBe(inv.totalMinor);
    expect(inv.items).toHaveLength(2); // producto + envío
    expect((await run()).issued).toBe(0); // sin emisor no se emite con el RUC de nadie

    const profile = await verifyIssuer(sellerA);
    const cycle = await run();
    expect(cycle.promoted).toBeGreaterThanOrEqual(1);
    inv = await ctx.prisma.invoice.findUniqueOrThrow({
      where: { id: o.invoiceId },
      include: { items: true },
    });
    expect(inv).toMatchObject({
      status: 'SIMULATED',
      series: 'B001',
      simulated: true,
      issuerRuc: profile.ruc,
      merchantTaxProfileId: profile.id,
    });
    expect(inv.number).toBeGreaterThanOrEqual(1);
    expect(inv.externalId).toMatch(/^sim_/);
    // Jamás se presenta como aceptado por SUNAT.
    expect(inv.status).not.toBe('ACCEPTED');
    const xml = await ctx.prisma.invoiceAsset.findFirstOrThrow({
      where: { invoiceId: o.invoiceId, kind: 'XML' },
    });
    expect(Buffer.from(xml.content).toString()).toContain('DOCUMENTO SIMULADO');
    expect(xml.simulated).toBe(true);
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { eventType: 'InvoiceIssued', aggregateId: o.invoiceId },
      }),
    ).toBe(1);
    // Otro ciclo no reemite.
    await run();
    expect(
      await ctx.prisma.fiscalEvent.count({
        where: { invoiceId: o.invoiceId, status: 'SIMULATED' },
      }),
    ).toBe(1);
  });

  it('con RUC del comprador emite FACTURA; con DNI, boleta nominativa; el pedido grande sin documento no se confirma', async () => {
    await verifyIssuer(sellerB);
    const f = await paidOrder(sellerB, {
      billing: { docType: 'RUC', docNumber: RUC_COMPRADOR, name: 'EMPRESA COMPRADORA SAC' },
    });
    const d = await paidOrder(sellerB, {
      billing: { docType: 'DNI', docNumber: '12345678', name: 'Ana Quispe' },
    });
    await run();
    const fi = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: f.invoiceId } });
    expect(fi).toMatchObject({
      type: 'FACTURA',
      series: 'F001',
      recipientDocType: 'RUC',
      recipientDocNumber: RUC_COMPRADOR,
      status: 'SIMULATED',
    });
    const di = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: d.invoiceId } });
    expect(di).toMatchObject({
      type: 'BOLETA',
      series: 'B001',
      recipientDocType: 'DNI',
      recipientName: 'Ana Quispe',
    });

    // > S/ 700 sin documento: el checkout lo informa y no confirma.
    const buyer = await quickBuyer(ctx, 'big');
    const item = await approvedProduct(ops, sellerB, categoryId, `Item ${uniqueSlug('p')}`);
    const { listingId } = await activeListing(ops, sellerB, item, {
      priceMinor: '90000',
      stock: 5,
    });
    await addToCart(buyer, listingId, 1);
    const addressId = await makeAddress(buyer);
    const quote = await buyer.client.post('/checkouts/quote', { addressId });
    expect(quote.body.problems.some((p: { message: string }) => /DNI o RUC/.test(p.message))).toBe(
      true,
    );
    expect(
      (await buyer.client.post('/checkouts', { addressId }, { 'idempotency-key': randomUUID() }))
        .status,
    ).toBe(409);
    expect(
      (
        await buyer.client.post(
          '/checkouts',
          { addressId, billing: { docType: 'RUC', docNumber: '20131312956', name: 'X SAC' } },
          { 'idempotency-key': randomUUID() },
        )
      ).status,
    ).toBe(400);
    const ok = await buyer.client.post(
      '/checkouts',
      { addressId, billing: { docType: 'DNI', docNumber: '87654321', name: 'Luis Ramos' } },
      { 'idempotency-key': randomUUID() },
    );
    expect(ok.status).toBe(201);
  });

  it('correlativos consecutivos por serie, también con ciclos concurrentes', async () => {
    const orders = await Promise.all([
      paidOrder(sellerA),
      paidOrder(sellerA),
      paidOrder(sellerA),
      paidOrder(sellerA),
    ]);
    await Promise.all([run(), run(), run()]);
    const rows = await ctx.prisma.invoice.findMany({
      where: { id: { in: orders.map((o) => o.invoiceId) } },
      orderBy: { number: 'asc' },
    });
    const numbers = rows.map((r) => r.number!);
    expect(numbers).toHaveLength(4);
    expect(new Set(numbers).size).toBe(4); // sin duplicados
    expect(numbers[3]! - numbers[0]!).toBe(3); // sin huecos
    expect(rows.every((r) => r.status === 'SIMULATED')).toBe(true);
  });

  it('el RUC de A nunca emite el pedido de B (snapshot propio y trigger de BD)', async () => {
    const pa = await ctx.prisma.merchantTaxProfile.findFirstOrThrow({
      where: { merchantId: sellerA.merchantId },
    });
    const pb = await ctx.prisma.merchantTaxProfile.findFirstOrThrow({
      where: { merchantId: sellerB.merchantId },
    });
    const o = await paidOrder(sellerB);
    await run();
    const inv = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    expect(inv.issuerRuc).toBe(pb.ruc);
    expect(inv.issuerRuc).not.toBe(pa.ruc);
    // Aunque alguien lo intente directo en la BD, el comprobante NO puede cambiar de emisor ni de comercio.
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "Invoice" SET "merchantTaxProfileId" = '${pa.id}' WHERE id = '${o.invoiceId}'`,
      ),
    ).rejects.toThrow();
    const pending = await paidOrder(sellerB);
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "Invoice" SET "merchantTaxProfileId" = '${pa.id}', "issuerRuc" = '${pa.ruc}', "issuerLegalName" = 'X', "issuerAddress" = 'Y', status = 'PENDING' WHERE id = '${pending.invoiceId}'`,
      ),
    ).rejects.toThrow(/no corresponde al comercio/);
  });

  it('un comprobante numerado es inmutable y sus historiales son append-only', async () => {
    const o = await paidOrder(sellerA);
    await run();
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "Invoice" SET "totalMinor" = 1, "subtotalMinor" = 1, "taxMinor" = 0 WHERE id = '${o.invoiceId}'`,
      ),
    ).rejects.toThrow(/inmutable/);
    await expect(
      ctx.prisma.$executeRawUnsafe(
        `UPDATE "Invoice" SET number = number + 100 WHERE id = '${o.invoiceId}'`,
      ),
    ).rejects.toThrow();
    const ev = await ctx.prisma.fiscalEvent.findFirstOrThrow({ where: { invoiceId: o.invoiceId } });
    await expect(ctx.prisma.fiscalEvent.delete({ where: { id: ev.id } })).rejects.toThrow();
    const asset = await ctx.prisma.invoiceAsset.findFirstOrThrow({
      where: { invoiceId: o.invoiceId },
    });
    await expect(
      ctx.prisma.invoiceAsset.update({ where: { id: asset.id }, data: { sha256: 'x' } }),
    ).rejects.toThrow();
  });

  it('el cambio de RUC del vendedor no altera comprobantes ya emitidos', async () => {
    const o = await paidOrder(sellerA);
    await run();
    const before = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    await ctx.prisma.merchantTaxProfile.updateMany({
      where: { merchantId: sellerA.merchantId },
      data: { legalName: 'NUEVA RAZON SOCIAL SAC' },
    });
    const after = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    expect(after.issuerLegalName).toBe(before.issuerLegalName);
    expect(after.issuerRuc).toBe(before.issuerRuc);
  });
});

/** Proveedor que ejecuta la emisión pero PIERDE la respuesta (timeout), como un PSE real cuya red cae. */
class LostResponseProvider extends FakeFiscalProvider {
  issues = 0;
  override async issue(doc: FiscalDocument): Promise<FiscalResult> {
    this.issues++;
    await super.issue(doc); // el proveedor SÍ registra el documento...
    throw new Error('timeout de red (la respuesta se perdió)'); // ...pero la respuesta no llega
  }
}

describe('fallos del proveedor: timeout y rechazo', () => {
  it('un timeout NO repite la numeración: se consulta antes de reemitir y se conserva el mismo número', async () => {
    const provider = new LostResponseProvider();
    const o = await paidOrder(sellerA);
    const t0 = new Date();
    await run(provider, t0);
    let inv = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    expect(inv).toMatchObject({ status: 'ISSUING', attempts: 1 });
    expect(inv.number).not.toBeNull();
    expect(inv.lastError).toMatch(/timeout/);
    const numberAssigned = inv.number;
    // Aún dentro del backoff no se reintenta.
    await run(provider, new Date(t0.getTime() + 1000));
    expect(provider.issues).toBe(1);
    // Pasado el backoff: consulta por idempotencia (lookup) y adopta lo emitido, sin llamar a issue de nuevo.
    await run(provider, new Date(t0.getTime() + 120_000));
    inv = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    expect(inv.status).toBe('SIMULATED');
    expect(inv.number).toBe(numberAssigned);
    expect(provider.issues).toBe(1);
    // El siguiente comprobante continúa la serie (no se gastó ni se reutilizó un número).
    const next = await paidOrder(sellerA);
    await run();
    expect(
      (await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: next.invoiceId } })).number,
    ).toBe(numberAssigned! + 1);
  });

  it('un rechazo fiscal NO deshace el pago ni el pedido; el reintento del admin conserva el número', async () => {
    const o = await paidOrder(sellerA);
    const rejecting: FiscalProvider = {
      name: 'fake',
      simulated: false,
      issue: async () => ({
        externalId: 'ext-1',
        status: 'REJECTED',
        code: '2335',
        message: 'El documento ya existe',
      }),
      lookup: async () => null,
      getStatus: async () => ({ externalId: 'ext-1', status: 'REJECTED' }),
    };
    await run(rejecting);
    let inv = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    expect(inv.status).toBe('REJECTED');
    const number = inv.number;
    // El dinero y el pedido siguen intactos.
    expect(
      (await ctx.prisma.sellerOrder.findUniqueOrThrow({ where: { id: o.orderId } })).status,
    ).toBe('PAID');
    expect(
      (await ctx.prisma.paymentIntent.findUniqueOrThrow({ where: { id: o.intentId } })).status,
    ).toBe('APPROVED');
    expect(
      (await ops.get('/admin/billing/invoices?status=REJECTED')).body.data.some(
        (i: { id: string }) => i.id === o.invoiceId,
      ),
    ).toBe(true);
    // La alerta del dashboard lo cuenta.
    const dash = await ops.get('/admin/dashboard');
    expect(
      dash.body.alerts.find((a: { key: string }) => a.key === 'invoices_attention').count,
    ).toBeGreaterThanOrEqual(1);

    // Quien solo lee no reintenta; finanzas sí.
    expect((await readOnly.post(`/admin/billing/invoices/${o.invoiceId}/retry`)).status).toBe(403);
    const retry = await finance.post(`/admin/billing/invoices/${o.invoiceId}/retry`);
    expect(retry.status).toBe(200);
    const accepting: FiscalProvider = {
      name: 'fake',
      simulated: false,
      issue: async () => ({
        externalId: 'ext-2',
        status: 'ACCEPTED',
        code: '0',
        message: 'Aceptado (prueba)',
        artifacts: [
          { kind: 'CDR', contentType: 'application/xml', content: Buffer.from('<cdr/>') },
        ],
      }),
      lookup: async () => null,
      getStatus: async () => ({ externalId: 'ext-2', status: 'ACCEPTED' }),
    };
    await run(accepting);
    inv = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    expect(inv).toMatchObject({ status: 'ACCEPTED', number, simulated: false });
    expect(
      (
        await ctx.prisma.fiscalEvent.findMany({
          where: { invoiceId: o.invoiceId },
          orderBy: { createdAt: 'asc' },
        })
      ).map((e) => e.status),
    ).toEqual(['REJECTED', 'ACCEPTED']);
    // Un comprobante emitido no se reintenta (se corrige con nota de crédito).
    expect((await finance.post(`/admin/billing/invoices/${o.invoiceId}/retry`)).status).toBe(409);
  });

  it('con un PSE sin configurar nada se marca como emitido: queda pendiente con su error', async () => {
    const o = await paidOrder(sellerA);
    await run(new PseApiFiscalProvider());
    const inv = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    expect(inv.status).toBe('ISSUING');
    expect(inv.lastError).toMatch(/PSE no está configurado/);
    expect(inv.issuedAt).toBeNull();
    expect(await ctx.prisma.invoiceAsset.count({ where: { invoiceId: o.invoiceId } })).toBe(0);
    const prov = await ops.get('/admin/billing/providers');
    expect(prov.body).toMatchObject({ provider: 'fake', simulated: true });
    await run(); // el proveedor simulado lo resuelve cuando vence el backoff
  });
});

describe('notas de crédito por reembolso', () => {
  it('el reembolso crea una nota del MISMO emisor ligada al original, que se conserva intacto', async () => {
    const o = await paidOrder(sellerA);
    await run();
    const original = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    const refund = await finance.post(
      `/admin/payments/${o.intentId}/refunds`,
      { amountMinor: '5000', reason: 'Producto con defecto' },
      { 'idempotency-key': randomUUID() },
    );
    expect(refund.status).toBe(200);
    const nc = await ctx.prisma.invoice.findFirstOrThrow({
      where: { sellerOrderId: o.orderId, type: 'NOTA_CREDITO' },
    });
    expect(nc).toMatchObject({
      status: 'ON_HOLD',
      relatedInvoiceId: original.id,
      totalMinor: 5000n,
      reasonCode: '07',
    });
    await run();
    const issued = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: nc.id } });
    expect(issued).toMatchObject({
      status: 'SIMULATED',
      series: 'BC01',
      issuerRuc: original.issuerRuc,
      merchantTaxProfileId: original.merchantTaxProfileId,
    });
    expect(issued.subtotalMinor + issued.taxMinor).toBe(5000n);
    const stillOriginal = await ctx.prisma.invoice.findUniqueOrThrow({
      where: { id: o.invoiceId },
    });
    expect(stillOriginal).toMatchObject({
      status: original.status,
      number: original.number,
      totalMinor: original.totalMinor,
    });
    // El reintento del mismo reembolso no genera otra nota.
    expect(
      await ctx.prisma.invoice.count({ where: { sellerOrderId: o.orderId, type: 'NOTA_CREDITO' } }),
    ).toBe(1);
    // El detalle expone la referencia al original.
    const detail = await ops.get(`/admin/billing/invoices/${nc.id}`);
    expect(detail.body.relatedNumber).toMatch(/^B001-\d{8}$/);
  });

  it('si el original aún no está emitido, la nota espera y luego se emite en orden', async () => {
    const o = await paidOrder(sellerA);
    const refund = await finance.post(
      `/admin/payments/${o.intentId}/refunds`,
      { reason: 'Reembolso total antes de emitir' },
      { 'idempotency-key': randomUUID() },
    );
    expect(refund.status).toBe(200);
    await run(new PseApiFiscalProvider()); // el original queda sin emitir
    const nc = await ctx.prisma.invoice.findFirstOrThrow({
      where: { sellerOrderId: o.orderId, type: 'NOTA_CREDITO' },
    });
    expect(nc.status).toBe('ON_HOLD');
    expect(nc.reasonCode).toBe('06'); // devolución total
    await run(new FakeFiscalProvider(), new Date(Date.now() + 3_700_000));
    const original = await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: o.invoiceId } });
    expect(original.status).toBe('SIMULATED');
    await run();
    expect((await ctx.prisma.invoice.findUniqueOrThrow({ where: { id: nc.id } })).status).toBe(
      'SIMULATED',
    );
  });
});

describe('acceso a comprobantes y archivos', () => {
  it('cada actor ve y descarga solo lo suyo; ajeno = 404; sin sesión = 401', async () => {
    const o = await paidOrder(sellerA);
    await run();
    const intruder = await quickBuyer(ctx, 'intruso');
    const xmlPath = `/invoices/${o.invoiceId}/assets/xml`;

    const list = await o.buyer.client.get(`/orders/${o.orderId}/invoices`);
    expect(list.status).toBe(200);
    expect(list.body[0]).toMatchObject({ id: o.invoiceId, type: 'BOLETA', simulated: true });
    expect(list.body[0].assets[0]).toMatchObject({ kind: 'XML', simulated: true });
    const file = await o.buyer.client.get(xmlPath);
    expect(file.status).toBe(200);
    expect(file.headers['content-disposition']).toMatch(/attachment; filename="SIMULADO-B001-/);
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['cache-control']).toMatch(/no-store/);
    expect(file.text).toContain('DOCUMENTO SIMULADO');

    expect((await intruder.client.get(`/orders/${o.orderId}/invoices`)).status).toBe(404);
    expect((await intruder.client.get(xmlPath)).status).toBe(404);
    expect((await new TestClient(ctx.app, 'storefront').get(xmlPath)).status).toBe(401);
    expect((await o.buyer.client.get(`/invoices/${o.invoiceId}/assets/pdf`)).status).toBe(404); // no existe PDF: no se inventa

    // Vendedor: el emisor sí; el otro comercio, no.
    expect((await sellerA.client.get(`/seller/billing/invoices/${o.invoiceId}`)).status).toBe(200);
    expect(
      (await sellerA.client.get(`/seller/billing/invoices/${o.invoiceId}/assets/xml`)).status,
    ).toBe(200);
    expect((await sellerB.client.get(`/seller/billing/invoices/${o.invoiceId}`)).status).toBe(404);
    expect(
      (await sellerB.client.get(`/seller/billing/invoices/${o.invoiceId}/assets/xml`)).status,
    ).toBe(404);
    const mine = await sellerA.client.get('/seller/billing/invoices');
    expect(mine.body.data.some((i: { id: string }) => i.id === o.invoiceId)).toBe(true);
    const theirs = await sellerB.client.get('/seller/billing/invoices');
    expect(theirs.body.data.some((i: { id: string }) => i.id === o.invoiceId)).toBe(false);

    // Backoffice con permiso; el comprador no entra.
    expect((await readOnly.get(`/admin/billing/invoices/${o.invoiceId}/assets/xml`)).status).toBe(
      200,
    );
    expect((await o.buyer.client.get('/admin/billing/invoices')).status).toBeGreaterThanOrEqual(
      401,
    );
    expect((await sellerA.client.get('/admin/billing/invoices')).status).toBeGreaterThanOrEqual(
      401,
    );
  });

  it('solo administración verifica emisores y la verificación crea conexión y series propias del RUC', async () => {
    const seller = await approvedSeller(ctx, ops, 'fis-c');
    const profile = await ctx.prisma.merchantTaxProfile.findFirstOrThrow({
      where: { merchantId: seller.merchantId },
    });
    expect(profile.status).toBe('PENDING_VERIFICATION');
    expect((await readOnly.post(`/admin/billing/issuers/${profile.id}/verify`)).status).toBe(403);
    expect(
      (await seller.client.post(`/admin/billing/issuers/${profile.id}/verify`)).status,
    ).toBeGreaterThanOrEqual(401);
    const res = await ops.post(`/admin/billing/issuers/${profile.id}/verify`);
    expect(res.body).toMatchObject({
      status: 'VERIFIED',
      connection: { provider: 'fake', simulated: true },
    });
    expect(res.body.series.map((s: { series: string }) => s.series).sort()).toEqual([
      'B001',
      'BC01',
      'F001',
      'FC01',
    ]);
    // Cada emisor lleva su propia numeración desde 1.
    expect(res.body.series.every((s: { nextCorrelative: number }) => s.nextCorrelative === 1)).toBe(
      true,
    );
    const mineIssuer = await seller.client.get('/seller/billing/issuer');
    expect(mineIssuer.body.issuers[0]).toMatchObject({ ruc: profile.ruc, status: 'VERIFIED' });
    const reject = await ops.post(`/admin/billing/issuers/${profile.id}/reject`, {});
    expect(reject.status).toBe(409);
  });
});
