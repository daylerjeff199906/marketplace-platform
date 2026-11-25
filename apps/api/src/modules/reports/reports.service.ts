import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import type { MerchantContext } from '../../shared/http/request-context.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { minorToDecimal, toCsv } from './csv.js';

export interface CsvFile {
  filename: string;
  csv: string;
}

export interface ReportRange {
  from?: string | undefined;
  to?: string | undefined;
}

const MAX_ROWS = 20_000;
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : '');
/** Hora de Lima (UTC−5), formato legible para Excel: AAAA-MM-DD HH:mm. */
const lima = (d: Date | null | undefined) =>
  d ? new Date(d.getTime() - 5 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ') : '';

const SALES_HEADERS = [
  'Pedido',
  'Fecha (Lima)',
  'Fecha de pago (Lima)',
  'Estado',
  'Unidades',
  'Subtotal (S/)',
  'Envío (S/)',
  'Total (S/)',
  'Comisión (S/)',
  'Reembolsado (S/)',
  'Estimado neto (S/)',
] as const;

/**
 * Reportes CSV del comercio activo (V17). Todo sale de pedidos, comisiones y devoluciones reales; el neto es una
 * ESTIMACIÓN (total − comisión − reembolsos), no una liquidación confirmada. No incluyen datos personales del
 * comprador. Cada exportación queda auditada.
 */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  private createdRange(range: ReportRange): Prisma.DateTimeFilter | undefined {
    if (!range.from && !range.to) return undefined;
    return {
      ...(range.from ? { gte: new Date(`${range.from}T00:00:00-05:00`) } : {}),
      ...(range.to ? { lte: new Date(`${range.to}T23:59:59.999-05:00`) } : {}),
    };
  }

  private async audited(
    auth: AuthContext,
    ctx: MerchantContext,
    kind: string,
    rows: number,
    range: ReportRange,
    meta: RequestMeta,
  ): Promise<void> {
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'report.export',
      resourceType: 'Merchant',
      resourceId: ctx.merchantId,
      metadata: { kind, rows, from: range.from ?? null, to: range.to ?? null },
      meta,
    });
  }

  async sales(
    auth: AuthContext,
    ctx: MerchantContext,
    range: ReportRange,
    meta: RequestMeta,
  ): Promise<CsvFile> {
    const createdAt = this.createdRange(range);
    const orders = await this.prisma.sellerOrder.findMany({
      where: { merchantId: ctx.merchantId, ...(createdAt ? { createdAt } : {}) },
      include: {
        items: { select: { quantity: true } },
        commission: { select: { feeMinor: true, reversedMinor: true } },
        refunds: { where: { status: 'COMPLETED' }, select: { amountMinor: true } },
        history: { where: { toStatus: 'PAID' }, select: { createdAt: true }, take: 1 },
      },
      orderBy: { number: 'asc' },
      take: MAX_ROWS,
    });
    const rows = orders.map((o) => {
      const refunded = o.refunds.reduce((s, r) => s + r.amountMinor, 0n);
      const fee = o.commission ? o.commission.feeMinor - o.commission.reversedMinor : 0n;
      const paid = o.history[0]?.createdAt;
      const counted = !['PENDING_PAYMENT', 'CANCELED', 'EXPIRED'].includes(o.status);
      return [
        o.number,
        lima(o.createdAt),
        lima(paid),
        o.status,
        o.items.reduce((s, i) => s + i.quantity, 0),
        minorToDecimal(o.subtotalMinor),
        minorToDecimal(o.shippingMinor),
        minorToDecimal(o.totalMinor),
        counted ? minorToDecimal(fee) : '',
        minorToDecimal(refunded),
        counted ? minorToDecimal(o.totalMinor - fee - refunded) : '',
      ];
    });
    await this.audited(auth, ctx, 'sales', rows.length, range, meta);
    return { filename: `ventas-${stamp(range)}.csv`, csv: toCsv(SALES_HEADERS, rows) };
  }

  async commissions(
    auth: AuthContext,
    ctx: MerchantContext,
    range: ReportRange,
    meta: RequestMeta,
  ): Promise<CsvFile> {
    const createdAt = this.createdRange(range);
    const list = await this.prisma.commission.findMany({
      where: { sellerOrder: { merchantId: ctx.merchantId, ...(createdAt ? { createdAt } : {}) } },
      include: { sellerOrder: { select: { number: true, totalMinor: true, createdAt: true } } },
      orderBy: { sellerOrder: { number: 'asc' } },
      take: MAX_ROWS,
    });
    const rows = list.map((c) => [
      c.sellerOrder.number,
      lima(c.sellerOrder.createdAt),
      c.status,
      minorToDecimal(c.baseMinor),
      (c.rateBps / 100).toFixed(2),
      minorToDecimal(c.fixedFeeMinor),
      minorToDecimal(c.feeMinor),
      minorToDecimal(c.reversedMinor),
      minorToDecimal(c.feeMinor - c.reversedMinor),
    ]);
    await this.audited(auth, ctx, 'commissions', rows.length, range, meta);
    return {
      filename: `comisiones-${stamp(range)}.csv`,
      csv: toCsv(
        [
          'Pedido',
          'Fecha (Lima)',
          'Estado',
          'Base (S/)',
          'Tasa (%)',
          'Fijo (S/)',
          'Comisión (S/)',
          'Revertida (S/)',
          'Comisión neta (S/)',
        ],
        rows,
      ),
    };
  }

  async returns(
    auth: AuthContext,
    ctx: MerchantContext,
    range: ReportRange,
    meta: RequestMeta,
  ): Promise<CsvFile> {
    const createdAt = this.createdRange(range);
    const list = await this.prisma.return.findMany({
      where: { sellerOrder: { merchantId: ctx.merchantId }, ...(createdAt ? { createdAt } : {}) },
      include: {
        sellerOrder: { select: { number: true } },
        items: { select: { quantity: true } },
        refunds: { where: { status: 'COMPLETED' }, select: { amountMinor: true } },
      },
      orderBy: { number: 'asc' },
      take: MAX_ROWS,
    });
    const rows = list.map((r) => [
      r.number,
      r.sellerOrder.number,
      lima(r.createdAt),
      r.status,
      r.reason,
      r.items.reduce((s, i) => s + i.quantity, 0),
      minorToDecimal(r.refunds.reduce((s, x) => s + x.amountMinor, 0n)),
    ]);
    await this.audited(auth, ctx, 'returns', rows.length, range, meta);
    return {
      filename: `devoluciones-${stamp(range)}.csv`,
      csv: toCsv(
        [
          'Devolución',
          'Pedido',
          'Fecha (Lima)',
          'Estado',
          'Motivo',
          'Unidades',
          'Reembolsado (S/)',
        ],
        rows,
      ),
    };
  }
}

function stamp(range: ReportRange): string {
  if (range.from || range.to) return `${range.from ?? 'inicio'}_${range.to ?? 'hoy'}`;
  return iso(new Date()).slice(0, 10);
}
