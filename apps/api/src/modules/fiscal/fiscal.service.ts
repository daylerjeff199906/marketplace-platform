import { Inject, Injectable } from '@nestjs/common';
import { Prisma as P, recomputeVerification, setupIssuer } from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  formatInvoiceNumber,
  type AdminInvoiceDto,
  type BuyerDocType,
  type FiscalProviderStatusDto,
  type InvoiceDto,
  type IssuerDto,
  type Paginated,
} from '@marketplace/contracts';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { conflict, notFound } from '../../shared/http/app-error.js';
import { paginated } from '../../shared/http/pagination.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';

const invoiceInclude = {
  items: { orderBy: { id: 'asc' as const } },
  assets: {
    orderBy: { revision: 'desc' as const },
    select: { kind: true, revision: true, size: true, sha256: true, simulated: true },
  },
  sellerOrder: { select: { number: true } },
  relatedInvoice: { select: { series: true, number: true } },
  merchant: { select: { name: true } },
} satisfies P.InvoiceInclude;
type InvoiceRow = P.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

@Injectable()
export class FiscalService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
  ) {}

  private toDto(i: InvoiceRow): InvoiceDto {
    // Solo la última revisión de cada archivo.
    const seen = new Set<string>();
    const assets = i.assets.filter((a) => (seen.has(a.kind) ? false : (seen.add(a.kind), true)));
    return {
      id: i.id,
      sellerOrderId: i.sellerOrderId,
      orderNumber: i.sellerOrder.number,
      type: i.type,
      number: formatInvoiceNumber(i.series, i.number),
      status: i.status,
      simulated: i.simulated,
      issuer:
        i.issuerRuc && i.issuerLegalName
          ? { ruc: i.issuerRuc, legalName: i.issuerLegalName }
          : null,
      recipient: {
        docType: i.recipientDocType as BuyerDocType,
        docNumber: i.recipientDocNumber,
        name: i.recipientName,
      },
      subtotalMinor: i.subtotalMinor.toString(),
      taxMinor: i.taxMinor.toString(),
      totalMinor: i.totalMinor.toString(),
      reasonText: i.reasonText,
      relatedNumber: i.relatedInvoice
        ? formatInvoiceNumber(i.relatedInvoice.series, i.relatedInvoice.number)
        : null,
      createdAt: i.createdAt.toISOString(),
      issuedAt: i.issuedAt?.toISOString() ?? null,
      assets: assets.map((a) => ({
        kind: a.kind as 'XML' | 'PDF' | 'CDR',
        size: a.size,
        sha256: a.sha256,
        simulated: a.simulated,
      })),
      items: i.items.map((x) => ({
        description: x.description,
        quantity: x.quantity,
        unitPriceMinor: x.unitPriceMinor.toString(),
        taxableBaseMinor: x.taxableBaseMinor.toString(),
        taxMinor: x.taxMinor.toString(),
        totalMinor: x.totalMinor.toString(),
      })),
    };
  }

  /* ---------------- Comprador ---------------- */

  async listForBuyerOrder(userId: string, sellerOrderId: string): Promise<InvoiceDto[]> {
    const order = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, checkout: { buyerId: userId } },
      select: { id: true },
    });
    if (!order) throw notFound('Pedido no encontrado');
    const rows = await this.prisma.invoice.findMany({
      where: { sellerOrderId },
      include: invoiceInclude,
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => this.toDto(r));
  }

  /* ---------------- Vendedor ---------------- */

  async listForSeller(
    ctx: MerchantContext,
    query: {
      page: number;
      pageSize: number;
      status?: string | undefined;
      type?: string | undefined;
      q?: string | undefined;
    },
  ): Promise<Paginated<InvoiceDto>> {
    const where = this.where(query, { merchantId: ctx.merchantId });
    const [total, rows] = await Promise.all([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({
        where,
        include: invoiceInclude,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((r) => this.toDto(r)),
      query.page,
      query.pageSize,
      total,
    );
  }

  async getForSeller(ctx: MerchantContext, id: string): Promise<InvoiceDto> {
    const row = await this.prisma.invoice.findFirst({
      where: { id, merchantId: ctx.merchantId },
      include: invoiceInclude,
    });
    if (!row) throw notFound('Comprobante no encontrado');
    return this.toDto(row);
  }

  async issuerForSeller(
    ctx: MerchantContext,
  ): Promise<{ issuers: IssuerDto[]; provider: FiscalProviderStatusDto }> {
    const profiles = await this.prisma.merchantTaxProfile.findMany({
      where: { merchantId: ctx.merchantId },
      include: {
        merchant: { select: { name: true } },
        fiscalConnections: true,
        invoiceSeries: { orderBy: [{ documentType: 'asc' }, { series: 'asc' }] },
      },
      orderBy: { createdAt: 'desc' },
    });
    return { issuers: profiles.map((p) => this.issuerDto(p)), provider: this.providerStatus() };
  }

  /* ---------------- Descargas (control de acceso por dueño) ---------------- */

  /** `scope` decide quién puede leer: comprador del pedido, comercio emisor o backoffice. */
  async asset(
    scope: { buyerId: string } | { merchantId: string } | { admin: true },
    invoiceId: string,
    kind: string,
  ): Promise<{ filename: string; contentType: string; content: Buffer }> {
    if (!['XML', 'PDF', 'CDR'].includes(kind)) throw notFound('Archivo no encontrado');
    const where: P.InvoiceWhereInput = { id: invoiceId };
    if ('buyerId' in scope) where.sellerOrder = { checkout: { buyerId: scope.buyerId } };
    if ('merchantId' in scope) where.merchantId = scope.merchantId;
    const inv = await this.prisma.invoice.findFirst({
      where,
      select: { id: true, series: true, number: true },
    });
    if (!inv) throw notFound('Comprobante no encontrado'); // ajeno = inexistente (sin pistas)
    const asset = await this.prisma.invoiceAsset.findFirst({
      where: { invoiceId: inv.id, kind },
      orderBy: { revision: 'desc' },
    });
    if (!asset) throw notFound('Ese archivo no existe para este comprobante');
    const number = formatInvoiceNumber(inv.series, inv.number) ?? inv.id;
    return {
      filename: `${asset.simulated ? 'SIMULADO-' : ''}${number}.${kind.toLowerCase()}`,
      contentType: asset.contentType,
      content: Buffer.from(asset.content),
    };
  }

  /* ---------------- Administración ---------------- */

  private where(
    query: { status?: string | undefined; type?: string | undefined; q?: string | undefined },
    base: P.InvoiceWhereInput = {},
  ): P.InvoiceWhereInput {
    const q = query.q?.trim();
    const num = q && /^#?\d{1,9}$/.test(q) ? Number(q.replace('#', '')) : undefined;
    return {
      ...base,
      ...(query.status ? { status: query.status as never } : {}),
      ...(query.type ? { type: query.type as never } : {}),
      ...(num !== undefined
        ? { OR: [{ sellerOrder: { number: num } }, { number: num }] }
        : q
          ? {
              OR: [
                { recipientName: { contains: q, mode: 'insensitive' } },
                { recipientDocNumber: { contains: q } },
                { issuerRuc: { contains: q } },
              ],
            }
          : {}),
    };
  }

  async listAdmin(query: {
    page: number;
    pageSize: number;
    status?: string | undefined;
    type?: string | undefined;
    q?: string | undefined;
  }): Promise<Paginated<AdminInvoiceDto>> {
    const where = this.where(query);
    const [total, rows] = await Promise.all([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({
        where,
        include: invoiceInclude,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((r) => this.toAdminDto(r, [])),
      query.page,
      query.pageSize,
      total,
    );
  }

  private toAdminDto(
    i: InvoiceRow,
    events: { status: string; code: string | null; message: string | null; createdAt: Date }[],
  ): AdminInvoiceDto {
    return {
      ...this.toDto(i),
      merchantName: i.merchant.name,
      externalId: i.externalId,
      attempts: i.attempts,
      lastError: i.lastError,
      events: events.map((e) => ({
        status: e.status,
        code: e.code,
        message: e.message,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  async detailAdmin(id: string): Promise<AdminInvoiceDto> {
    const row = await this.prisma.invoice.findUnique({ where: { id }, include: invoiceInclude });
    if (!row) throw notFound('Comprobante no encontrado');
    const events = await this.prisma.fiscalEvent.findMany({
      where: { invoiceId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return this.toAdminDto(row, events);
  }

  /**
   * Reintento idempotente: solo reabre la emisión (conserva serie y número ya asignados). Un comprobante emitido
   * (aceptado/observado/simulado) no se reintenta: se corrige con una nota de crédito.
   */
  async retry(auth: AuthContext, id: string, meta: RequestMeta): Promise<AdminInvoiceDto> {
    const res = await this.prisma.invoice.updateMany({
      where: {
        id,
        status: { in: ['REJECTED', 'ISSUING', 'PENDING'] },
        merchantTaxProfileId: { not: null },
      },
      data: { status: 'PENDING', availableAt: new Date(), lastError: null },
    });
    if (res.count !== 1) {
      if (!(await this.prisma.invoice.findUnique({ where: { id }, select: { id: true } })))
        throw notFound('Comprobante no encontrado');
      throw conflict(
        'Este comprobante no admite reintento en su estado actual.',
        ErrorCode.INVALID_STATE,
      );
    }
    await this.audit.record({
      actorId: auth.user.id,
      action: 'invoice.retry',
      resourceType: 'Invoice',
      resourceId: id,
      meta,
    });
    return this.detailAdmin(id);
  }

  private issuerDto(p: {
    id: string;
    merchantId: string;
    merchant: { name: string };
    ruc: string;
    legalName: string;
    fiscalAddress: string;
    status: IssuerDto['status'];
    fiscalConnections: {
      provider: string;
      status: 'CONNECTED' | 'REVOKED' | 'EXPIRED';
      simulated: boolean;
    }[];
    invoiceSeries: {
      documentType: 'FACTURA' | 'BOLETA' | 'NOTA_CREDITO';
      series: string;
      nextCorrelative: number;
    }[];
  }): IssuerDto {
    const c = p.fiscalConnections[0];
    return {
      taxProfileId: p.id,
      merchantId: p.merchantId,
      merchantName: p.merchant.name,
      ruc: p.ruc,
      legalName: p.legalName,
      fiscalAddress: p.fiscalAddress,
      status: p.status,
      connection: c ? { provider: c.provider, status: c.status, simulated: c.simulated } : null,
      series: p.invoiceSeries.map((s) => ({
        documentType: s.documentType,
        series: s.series,
        nextCorrelative: s.nextCorrelative,
      })),
    };
  }

  async listIssuers(query: { page: number; pageSize: number }): Promise<Paginated<IssuerDto>> {
    const [total, rows] = await Promise.all([
      this.prisma.merchantTaxProfile.count(),
      this.prisma.merchantTaxProfile.findMany({
        include: {
          merchant: { select: { name: true } },
          fiscalConnections: true,
          invoiceSeries: { orderBy: [{ documentType: 'asc' }, { series: 'asc' }] },
        },
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((r) => this.issuerDto(r)),
      query.page,
      query.pageSize,
      total,
    );
  }

  /** Verificación del RUC por un administrador (el formato por sí solo no implica habilitación). Crea conexión y series. */
  async decideIssuer(
    auth: AuthContext,
    taxProfileId: string,
    decision: 'VERIFIED' | 'REJECTED',
    reason: string | undefined,
    meta: RequestMeta,
  ): Promise<IssuerDto> {
    const profile = await this.prisma.merchantTaxProfile.findUnique({
      where: { id: taxProfileId },
      select: { id: true, merchantId: true, status: true },
    });
    if (!profile) throw notFound('Perfil tributario no encontrado');
    if (decision === 'REJECTED' && !reason)
      throw conflict('Indica el motivo del rechazo.', ErrorCode.VALIDATION_FAILED);
    await this.prisma.$transaction(async (tx) => {
      await tx.merchantTaxProfile.update({
        where: { id: taxProfileId },
        data: { status: decision },
      });
      // Un RUC verificado sube el nivel a «Negocio verificado»; rechazarlo lo recalcula.
      await recomputeVerification(tx, profile.merchantId);
      if (decision === 'VERIFIED') {
        await setupIssuer(tx, taxProfileId, {
          // Con «none» (modo vitrina) se registra como PSE sin configurar: los comprobantes quedan pendientes.
          name: this.config.FISCAL_PROVIDER === 'fake' ? 'fake' : 'pse',
          simulated: this.config.FISCAL_PROVIDER === 'fake',
        });
      }
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: profile.merchantId,
          action: decision === 'VERIFIED' ? 'tax_profile.verify' : 'tax_profile.reject',
          resourceType: 'MerchantTaxProfile',
          resourceId: taxProfileId,
          metadata: { from: profile.status, ...(reason ? { reason } : {}) },
          meta,
        },
        tx,
      );
    });
    const row = await this.prisma.merchantTaxProfile.findUniqueOrThrow({
      where: { id: taxProfileId },
      include: {
        merchant: { select: { name: true } },
        fiscalConnections: true,
        invoiceSeries: { orderBy: [{ documentType: 'asc' }, { series: 'asc' }] },
      },
    });
    return this.issuerDto(row);
  }

  providerStatus(): FiscalProviderStatusDto {
    if (this.config.FISCAL_PROVIDER === 'none') {
      return {
        provider: 'none',
        configured: false,
        simulated: false,
        note: 'Facturación desactivada: la plataforma está en modo vitrina (sin ventas en línea).',
      };
    }
    return this.config.FISCAL_PROVIDER === 'fake'
      ? {
          provider: 'fake',
          configured: true,
          simulated: true,
          note: 'Proveedor SIMULADO (solo desarrollo): los comprobantes quedan «Emitido (SIMULADO)», nunca aceptados por SUNAT.',
        }
      : {
          provider: 'pse',
          configured: false,
          simulated: false,
          note: 'PSE no configurado: falta convenio, credenciales por emisor y pruebas de interoperabilidad. Los comprobantes quedan pendientes.',
        };
  }
}
