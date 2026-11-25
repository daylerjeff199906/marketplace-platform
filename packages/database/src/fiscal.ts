import { createHash } from 'node:crypto';
import {
  DEFAULT_SERIES,
  FISCAL_LIMITS,
  INVOICE_ISSUED_STATUSES,
  buildInvoiceLines,
  creditNoteSeriesFor,
  documentTypeFor,
  type BuyerDocType,
  type FiscalDocType,
} from '@marketplace/contracts';
import { Prisma } from './generated/client.js';
import type { PrismaClient } from './generated/client.js';

/* =====================================================================================================
 * Puerto fiscal (docs/09). Los adaptadores reales (PSE/SUNAT) construyen el UBL y la firma; aquí solo viaja
 * el documento ya determinado (emisor, receptor, series, líneas) con su clave de idempotencia.
 * ===================================================================================================== */

export interface FiscalDocument {
  invoiceId: string;
  type: FiscalDocType;
  series: string;
  number: number;
  idempotencyKey: string;
  issuer: { ruc: string; legalName: string; address: string };
  recipient: { docType: BuyerDocType; docNumber: string; name: string };
  currency: string;
  subtotalMinor: bigint;
  taxMinor: bigint;
  totalMinor: bigint;
  items: {
    description: string;
    quantity: number;
    unitPriceMinor: bigint;
    taxableBaseMinor: bigint;
    taxMinor: bigint;
    totalMinor: bigint;
  }[];
  /** Solo notas de crédito. */
  related?: { type: FiscalDocType; series: string; number: number } | undefined;
  reasonCode?: string | null | undefined;
  reasonText?: string | null | undefined;
}

export interface FiscalResult {
  externalId: string;
  /** PENDING = el proveedor procesa de forma asíncrona (se consulta luego). */
  status: 'PENDING' | 'SIMULATED' | 'ACCEPTED' | 'OBSERVED' | 'REJECTED';
  code?: string | undefined;
  message?: string | undefined;
  artifacts?: { kind: 'XML' | 'PDF' | 'CDR'; contentType: string; content: Buffer }[] | undefined;
}

export interface FiscalProvider {
  readonly name: 'fake' | 'pse';
  /** Los resultados SIMULATED nunca se presentan como aceptación de SUNAT. */
  readonly simulated: boolean;
  issue(doc: FiscalDocument): Promise<FiscalResult>;
  /** Busca por clave de idempotencia/serie+número: se usa tras un timeout ANTES de reemitir. */
  lookup(doc: FiscalDocument): Promise<FiscalResult | null>;
  getStatus(externalId: string, doc: FiscalDocument): Promise<FiscalResult>;
}

const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const money = (m: bigint) => `${m / 100n}.${(m % 100n).toString().padStart(2, '0')}`;
const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Proveedor SIMULADO (solo DEV/TEST). Devuelve `SIMULATED` —nunca `ACCEPTED`— y un XML que se declara simulado: no es
 * un comprobante válido ante SUNAT ni se parece a un CDR. Guarda las respuestas en memoria para poder consultarlas.
 */
export class FakeFiscalProvider implements FiscalProvider {
  readonly name = 'fake' as const;
  readonly simulated = true;
  private readonly sent = new Map<string, FiscalResult>();

  async issue(doc: FiscalDocument): Promise<FiscalResult> {
    const existing = this.sent.get(doc.idempotencyKey);
    if (existing) return existing;
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!-- DOCUMENTO SIMULADO (DEV): NO es un comprobante electrónico válido ni fue enviado a SUNAT -->',
      `<SimulatedDocument type="${doc.type}" number="${doc.series}-${String(doc.number).padStart(8, '0')}">`,
      `  <Issuer ruc="${xmlEscape(doc.issuer.ruc)}">${xmlEscape(doc.issuer.legalName)}</Issuer>`,
      `  <Recipient docType="${doc.recipient.docType}" docNumber="${xmlEscape(doc.recipient.docNumber)}">${xmlEscape(doc.recipient.name)}</Recipient>`,
      doc.related
        ? `  <Related type="${doc.related.type}" number="${doc.related.series}-${String(doc.related.number).padStart(8, '0')}" reason="${xmlEscape(doc.reasonCode ?? '')}"/>`
        : '',
      ...doc.items.map(
        (i) =>
          `  <Line qty="${i.quantity}" base="${money(i.taxableBaseMinor)}" igv="${money(i.taxMinor)}" total="${money(i.totalMinor)}">${xmlEscape(i.description)}</Line>`,
      ),
      `  <Totals currency="${doc.currency}" base="${money(doc.subtotalMinor)}" igv="${money(doc.taxMinor)}" total="${money(doc.totalMinor)}"/>`,
      '</SimulatedDocument>',
    ]
      .filter(Boolean)
      .join('\n');
    const res: FiscalResult = {
      externalId: `sim_${sha256(doc.idempotencyKey).slice(0, 24)}`,
      status: 'SIMULATED',
      code: 'SIMULATED',
      message: 'Emitido por el proveedor simulado (DEV). No fue enviado a SUNAT.',
      artifacts: [
        { kind: 'XML', contentType: 'application/xml', content: Buffer.from(xml, 'utf8') },
      ],
    };
    this.sent.set(doc.idempotencyKey, res);
    return res;
  }

  async lookup(doc: FiscalDocument): Promise<FiscalResult | null> {
    return this.sent.get(doc.idempotencyKey) ?? null;
  }

  async getStatus(_externalId: string, doc: FiscalDocument): Promise<FiscalResult> {
    return (await this.lookup(doc)) ?? this.issue(doc);
  }
}

export class FiscalProviderError extends Error {}

/**
 * Puerto listo para un PSE autorizado (docs/09): NO implementado. Mientras no haya convenio y credenciales por
 * contribuyente, los comprobantes quedan pendientes con un error claro; nada se marca como emitido.
 */
export class PseApiFiscalProvider implements FiscalProvider {
  readonly name = 'pse' as const;
  readonly simulated = false;
  private fail(): never {
    throw new FiscalProviderError(
      'El proveedor PSE no está configurado: falta convenio, credenciales por emisor y pruebas de interoperabilidad.',
    );
  }
  async issue(): Promise<FiscalResult> {
    return this.fail();
  }
  async lookup(): Promise<FiscalResult | null> {
    return this.fail();
  }
  async getStatus(): Promise<FiscalResult> {
    return this.fail();
  }
}

/* =====================================================================================================
 * Alta del emisor: conexión + series propias del RUC
 * ===================================================================================================== */

export async function setupIssuer(
  prisma: PrismaClient | Prisma.TransactionClient,
  taxProfileId: string,
  provider: { name: 'fake' | 'pse'; simulated: boolean },
): Promise<void> {
  await prisma.fiscalConnection.upsert({
    where: {
      merchantTaxProfileId_provider: {
        merchantTaxProfileId: taxProfileId,
        provider: provider.name,
      },
    },
    create: {
      merchantTaxProfileId: taxProfileId,
      provider: provider.name,
      simulated: provider.simulated,
    },
    update: { status: 'CONNECTED' },
  });
  for (const s of DEFAULT_SERIES) {
    await prisma.invoiceSeries.upsert({
      where: {
        merchantTaxProfileId_documentType_series: {
          merchantTaxProfileId: taxProfileId,
          documentType: s.documentType,
          series: s.series,
        },
      },
      create: {
        merchantTaxProfileId: taxProfileId,
        documentType: s.documentType,
        series: s.series,
      },
      update: {},
    });
  }
}

/* =====================================================================================================
 * Encolado (misma transacción que el pago/reembolso)
 * ===================================================================================================== */

const NONE_RECIPIENT = { docType: 'NONE' as const, docNumber: '00000000', name: 'CLIENTES VARIOS' };

/** Emisor VIGENTE del comercio: perfil verificado con conexión fiscal activa (snapshot al asignarlo). */
async function currentIssuer(tx: Prisma.TransactionClient, merchantId: string) {
  return tx.merchantTaxProfile.findFirst({
    where: { merchantId, status: 'VERIFIED', fiscalConnections: { some: { status: 'CONNECTED' } } },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Solicitud fiscal del pedido recién pagado. Crea el comprobante con snapshot de receptor y líneas; si el comercio
 * aún no tiene un emisor verificado queda `ON_HOLD` (nunca se emite con el RUC de otro). Idempotente por pedido.
 */
export async function enqueueInvoiceForOrder(
  tx: Prisma.TransactionClient,
  sellerOrderId: string,
): Promise<string> {
  const key = `order:${sellerOrderId}:main`;
  const existing = await tx.invoice.findUnique({
    where: { idempotencyKey: key },
    select: { id: true },
  });
  if (existing) return existing.id;
  const order = await tx.sellerOrder.findUniqueOrThrow({
    where: { id: sellerOrderId },
    include: { items: { orderBy: { createdAt: 'asc' } }, checkout: true },
  });
  const billingType = order.checkout.billingDocType as BuyerDocType | null;
  const recipient =
    billingType && order.checkout.billingDocNumber && order.checkout.billingName
      ? {
          docType: billingType,
          docNumber: order.checkout.billingDocNumber,
          name: order.checkout.billingName,
        }
      : NONE_RECIPIENT;
  const type = documentTypeFor(recipient.docType);
  const built = buildInvoiceLines([
    ...order.items.map((i) => ({
      description: String((i.snapshot as { productName?: string }).productName ?? 'Producto').slice(
        0,
        200,
      ),
      quantity: i.quantity,
      unitPriceMinor: i.unitPriceMinor,
    })),
    ...(order.shippingMinor > 0n
      ? [{ description: 'Servicio de envío', quantity: 1, unitPriceMinor: order.shippingMinor }]
      : []),
  ]);
  if (built.totalMinor !== order.totalMinor) {
    throw new Error('El comprobante no cuadra con el total del pedido');
  }
  const issuer = await currentIssuer(tx, order.merchantId);
  try {
    const invoice = await tx.invoice.create({
      data: {
        merchantId: order.merchantId,
        sellerOrderId,
        type,
        idempotencyKey: key,
        status: issuer ? 'PENDING' : 'ON_HOLD',
        ...(issuer
          ? {
              merchantTaxProfileId: issuer.id,
              issuerRuc: issuer.ruc,
              issuerLegalName: issuer.legalName,
              issuerAddress: issuer.fiscalAddress,
            }
          : {}),
        recipientDocType: recipient.docType,
        recipientDocNumber: recipient.docNumber,
        recipientName: recipient.name,
        subtotalMinor: built.subtotalMinor,
        taxMinor: built.taxMinor,
        totalMinor: built.totalMinor,
        items: {
          create: built.lines.map((l) => ({
            description: l.description,
            quantity: l.quantity,
            unitPriceMinor: l.unitPriceMinor,
            taxableBaseMinor: l.taxableBaseMinor,
            taxMinor: l.taxMinor,
            totalMinor: l.totalMinor,
          })),
        },
      },
    });
    return invoice.id;
  } catch (e) {
    // Dos confirmaciones simultáneas del mismo pedido: gana la primera.
    if ((e as { code?: string }).code === 'P2002') {
      return (
        await tx.invoice.findUniqueOrThrow({ where: { idempotencyKey: key }, select: { id: true } })
      ).id;
    }
    throw e;
  }
}

/**
 * Nota de crédito por un reembolso. El comprobante original se conserva intacto; la nota queda `ON_HOLD` hasta que el
 * original tenga numeración. Devuelve null si el pedido nunca se facturó (p. ej. pago tardío sin venta).
 */
export async function enqueueCreditNoteForRefund(
  tx: Prisma.TransactionClient,
  refundId: string,
): Promise<string | null> {
  const key = `refund:${refundId}:nc`;
  const existing = await tx.invoice.findUnique({
    where: { idempotencyKey: key },
    select: { id: true },
  });
  if (existing) return existing.id;
  const refund = await tx.refund.findUniqueOrThrow({
    where: { id: refundId },
    include: { sellerOrder: true },
  });
  const original = await tx.invoice.findUnique({
    where: { idempotencyKey: `order:${refund.sellerOrderId}:main` },
  });
  if (!original || original.type === 'NOTA_CREDITO') return null;
  const built = buildInvoiceLines([
    {
      description: `Devolución del importe del pedido #${refund.sellerOrder.number}`,
      quantity: 1,
      unitPriceMinor: refund.amountMinor,
    },
  ]);
  const full = refund.amountMinor >= original.totalMinor;
  const invoice = await tx.invoice.create({
    data: {
      merchantId: original.merchantId,
      sellerOrderId: original.sellerOrderId,
      relatedInvoiceId: original.id,
      refundId,
      type: 'NOTA_CREDITO',
      idempotencyKey: key,
      status: 'ON_HOLD',
      recipientDocType: original.recipientDocType,
      recipientDocNumber: original.recipientDocNumber,
      recipientName: original.recipientName,
      subtotalMinor: built.subtotalMinor,
      taxMinor: built.taxMinor,
      totalMinor: built.totalMinor,
      // Catálogo SUNAT 09: 06 devolución total, 07 devolución por ítem. A validar con un contador.
      reasonCode: full ? '06' : '07',
      reasonText: refund.reason.slice(0, 250),
      items: {
        create: built.lines.map((l) => ({
          description: l.description,
          quantity: l.quantity,
          unitPriceMinor: l.unitPriceMinor,
          taxableBaseMinor: l.taxableBaseMinor,
          taxMinor: l.taxMinor,
          totalMinor: l.totalMinor,
        })),
      },
    },
  });
  return invoice.id;
}

/* =====================================================================================================
 * Procesamiento (worker): promoción, numeración atómica, emisión con recuperación ante timeout
 * ===================================================================================================== */

const backoffMs = (attempts: number) =>
  Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 3_600_000);

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new FiscalProviderError('El proveedor fiscal no respondió a tiempo')),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

/** Saca de ON_HOLD lo que ya puede emitirse (emisor verificado; nota con original numerado). */
export async function promoteOnHoldInvoices(prisma: PrismaClient, limit = 100): Promise<number> {
  const held = await prisma.invoice.findMany({
    where: { status: 'ON_HOLD' },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });
  let promoted = 0;
  for (const { id } of held) {
    const ok = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>(
        Prisma.sql`SELECT id FROM "Invoice" WHERE id = ${id}::uuid AND status = 'ON_HOLD' FOR UPDATE SKIP LOCKED`,
      );
      if (rows.length === 0) return false;
      const inv = await tx.invoice.findUniqueOrThrow({
        where: { id },
        include: { relatedInvoice: true },
      });
      let profileId: string | null = null;
      if (inv.type === 'NOTA_CREDITO') {
        const o = inv.relatedInvoice;
        if (
          !o ||
          o.number === null ||
          !(INVOICE_ISSUED_STATUSES as readonly string[]).includes(o.status)
        )
          return false;
        profileId = o.merchantTaxProfileId; // la nota la emite el MISMO emisor del original
      } else {
        profileId = (await currentIssuer(tx, inv.merchantId))?.id ?? null;
      }
      if (!profileId) return false;
      const profile = await tx.merchantTaxProfile.findUniqueOrThrow({ where: { id: profileId } });
      await tx.invoice.update({
        where: { id },
        data: {
          merchantTaxProfileId: profile.id,
          issuerRuc: profile.ruc,
          issuerLegalName: profile.legalName,
          issuerAddress: profile.fiscalAddress,
          status: 'PENDING',
        },
      });
      return true;
    });
    if (ok) promoted++;
  }
  return promoted;
}

type InvoiceForDoc = Prisma.InvoiceGetPayload<{ include: { items: true; relatedInvoice: true } }>;

function toDocument(inv: InvoiceForDoc, series: string, number: number): FiscalDocument {
  return {
    invoiceId: inv.id,
    type: inv.type,
    series,
    number,
    idempotencyKey: inv.idempotencyKey,
    issuer: { ruc: inv.issuerRuc!, legalName: inv.issuerLegalName!, address: inv.issuerAddress! },
    recipient: {
      docType: inv.recipientDocType as BuyerDocType,
      docNumber: inv.recipientDocNumber,
      name: inv.recipientName,
    },
    currency: inv.currency,
    subtotalMinor: inv.subtotalMinor,
    taxMinor: inv.taxMinor,
    totalMinor: inv.totalMinor,
    items: inv.items.map((i) => ({
      description: i.description,
      quantity: i.quantity,
      unitPriceMinor: i.unitPriceMinor,
      taxableBaseMinor: i.taxableBaseMinor,
      taxMinor: i.taxMinor,
      totalMinor: i.totalMinor,
    })),
    related:
      inv.relatedInvoice && inv.relatedInvoice.series && inv.relatedInvoice.number
        ? {
            type: inv.relatedInvoice.type,
            series: inv.relatedInvoice.series,
            number: inv.relatedInvoice.number,
          }
        : undefined,
    reasonCode: inv.reasonCode,
    reasonText: inv.reasonText,
  };
}

/**
 * Reclama un comprobante y le asigna numeración UNA sola vez, en una transacción que se confirma ANTES de contactar al
 * proveedor. Si el proceso cae o hay timeout, el reintento reutiliza el mismo número (jamás se reasigna).
 */
async function claimAndNumber(
  prisma: PrismaClient,
  id: string,
  now: Date,
): Promise<{ doc: FiscalDocument; attempts: number; externalId: string | null } | null> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>(
      Prisma.sql`SELECT id FROM "Invoice" WHERE id = ${id}::uuid AND status IN ('PENDING','ISSUING') AND "availableAt" <= ${now} FOR UPDATE SKIP LOCKED`,
    );
    if (rows.length === 0) return null;
    const inv = await tx.invoice.findUniqueOrThrow({
      where: { id },
      include: { items: true, relatedInvoice: true },
    });
    if (!inv.merchantTaxProfileId) return null;
    let series = inv.series;
    let number = inv.number;
    if (number === null || series === null) {
      series =
        inv.type === 'NOTA_CREDITO'
          ? creditNoteSeriesFor(inv.relatedInvoice!.type as 'FACTURA' | 'BOLETA')
          : (
              await tx.invoiceSeries.findFirstOrThrow({
                where: { merchantTaxProfileId: inv.merchantTaxProfileId, documentType: inv.type },
                orderBy: { series: 'asc' },
              })
            ).series;
      const next = await tx.$queryRaw<{ n: number }[]>(Prisma.sql`
        UPDATE "InvoiceSeries" SET "nextCorrelative" = "nextCorrelative" + 1
        WHERE "merchantTaxProfileId" = ${inv.merchantTaxProfileId}::uuid
          AND "documentType" = ${inv.type}::"FiscalDocType" AND series = ${series}
        RETURNING "nextCorrelative" - 1 AS n`);
      if (next.length === 0) throw new Error(`El emisor no tiene la serie ${series} configurada`);
      number = Number(next[0]!.n);
    }
    const attempts = inv.attempts + 1;
    await tx.invoice.update({
      where: { id },
      data: {
        series,
        number,
        status: 'ISSUING',
        attempts,
        // Arrendamiento: si este proceso muere, otro lo retoma después del backoff (con el mismo número).
        availableAt: new Date(now.getTime() + backoffMs(attempts)),
      },
    });
    return { doc: toDocument(inv, series, number), attempts, externalId: inv.externalId };
  });
}

async function recordResult(
  prisma: PrismaClient,
  id: string,
  res: FiscalResult,
  provider: FiscalProvider,
  now: Date,
): Promise<'issued' | 'rejected' | 'pending'> {
  return prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.findUniqueOrThrow({
      where: { id },
      include: { sellerOrder: { include: { checkout: { select: { buyerId: true } } } } },
    });
    const finalStatus = res.status === 'PENDING' ? 'ISSUING' : res.status;
    await tx.invoice.update({
      where: { id },
      data: {
        status: finalStatus,
        externalId: res.externalId,
        simulated: provider.simulated,
        lastError: null,
        ...(res.status === 'PENDING'
          ? { availableAt: new Date(now.getTime() + 30_000) }
          : { issuedAt: res.status === 'REJECTED' ? null : now }),
      },
    });
    await tx.fiscalEvent.create({
      data: {
        invoiceId: id,
        status: res.status,
        code: res.code ?? null,
        message: res.message?.slice(0, 300) ?? null,
      },
    });
    for (const a of res.artifacts ?? []) {
      const hash = sha256(a.content);
      const last = await tx.invoiceAsset.findFirst({
        where: { invoiceId: id, kind: a.kind },
        orderBy: { revision: 'desc' },
      });
      if (last?.sha256 === hash) continue;
      await tx.invoiceAsset.create({
        data: {
          invoiceId: id,
          kind: a.kind,
          revision: (last?.revision ?? 0) + 1,
          contentType: a.contentType,
          sha256: hash,
          size: a.content.length,
          content: new Uint8Array(a.content),
          simulated: provider.simulated,
        },
      });
    }
    if ((INVOICE_ISSUED_STATUSES as readonly string[]).includes(res.status)) {
      await tx.outboxEvent.create({
        data: {
          eventType: 'InvoiceIssued',
          aggregateType: 'Invoice',
          aggregateId: id,
          payload: {
            invoiceId: id,
            buyerId: inv.sellerOrder.checkout.buyerId,
            orderNumber: inv.sellerOrder.number,
            type: inv.type,
            simulated: provider.simulated,
          },
          dedupeKey: `invoice-issued:${id}`,
        },
      });
    }
    return res.status === 'REJECTED' ? 'rejected' : res.status === 'PENDING' ? 'pending' : 'issued';
  });
}

export interface FiscalRunResult {
  promoted: number;
  issued: number;
  rejected: number;
  pending: number;
  failed: number;
}

/**
 * Un ciclo del worker fiscal. Un rechazo o un error del proveedor NO toca el pago ni el pedido (docs/09):
 * solo deja el comprobante en la cola operativa del backoffice, con su causa.
 */
export async function processPendingInvoices(
  prisma: PrismaClient,
  provider: FiscalProvider,
  opts: { limit?: number; now?: Date; timeoutMs?: number } = {},
): Promise<FiscalRunResult> {
  const now = opts.now ?? new Date();
  const out: FiscalRunResult = {
    promoted: await promoteOnHoldInvoices(prisma),
    issued: 0,
    rejected: 0,
    pending: 0,
    failed: 0,
  };
  const due = await prisma.invoice.findMany({
    where: {
      status: { in: ['PENDING', 'ISSUING'] },
      availableAt: { lte: now },
      merchantTaxProfileId: { not: null },
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
    take: opts.limit ?? 20,
  });
  for (const { id } of due) {
    let claimed;
    try {
      claimed = await claimAndNumber(prisma, id, now);
    } catch (e) {
      await prisma.invoice.update({
        where: { id },
        data: { lastError: (e instanceof Error ? e.message : 'error').slice(0, 200) },
      });
      out.failed++;
      continue;
    }
    if (!claimed) continue;
    const { doc, attempts, externalId } = claimed;
    try {
      let res: FiscalResult | null = null;
      if (externalId) {
        res = await withTimeout(provider.getStatus(externalId, doc), opts.timeoutMs ?? 15_000);
      } else {
        // Tras un intento previo que pudo haber llegado al proveedor: se CONSULTA antes de reemitir.
        if (attempts > 1) res = await withTimeout(provider.lookup(doc), opts.timeoutMs ?? 15_000);
        res ??= await withTimeout(provider.issue(doc), opts.timeoutMs ?? 15_000);
      }
      const r = await recordResult(prisma, id, res, provider, now);
      out[r === 'issued' ? 'issued' : r === 'rejected' ? 'rejected' : 'pending']++;
    } catch (e) {
      const stuck = attempts >= FISCAL_LIMITS.maxAttempts;
      await prisma.invoice.update({
        where: { id },
        data: {
          lastError: (e instanceof Error ? e.message : 'error').slice(0, 200),
          availableAt: new Date(now.getTime() + (stuck ? 3_600_000 : backoffMs(attempts))),
        },
      });
      await prisma.fiscalEvent.create({
        data: {
          invoiceId: id,
          status: 'ERROR',
          message: (e instanceof Error ? e.message : 'error').slice(0, 300),
        },
      });
      out.failed++;
    }
  }
  return out;
}
