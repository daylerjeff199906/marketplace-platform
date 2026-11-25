import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import { ErrorCode, type SupplierDto, type SupplierListDto } from '@marketplace/contracts';
import type {
  suppliersQuerySchema,
  supplierSchema,
  updateSupplierSchema,
  z,
} from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { conflict, notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';

type Totals = { count: number; totalMinor: bigint; last: Date | null };

/** Libreta de proveedores de UN comercio: todo acotado por el `merchantId` del contexto, nunca del cliente. */
@Injectable()
export class SuppliersService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  private toDto(
    s: Prisma.SupplierGetPayload<Record<string, never>>,
    t: Totals | undefined,
  ): SupplierDto {
    return {
      id: s.id,
      name: s.name,
      taxId: s.taxId,
      contactName: s.contactName,
      phone: s.phone,
      email: s.email,
      address: s.address,
      notes: s.notes,
      archived: s.archivedAt !== null,
      purchaseCount: t?.count ?? 0,
      totalPurchasedMinor: (t?.totalMinor ?? 0n).toString(),
      lastPurchaseOn: t?.last?.toISOString().slice(0, 10) ?? null,
      createdAt: s.createdAt.toISOString(),
    };
  }

  /** Compras vigentes (las anuladas no cuentan) por proveedor. */
  private async totalsFor(merchantId: string, ids: string[]): Promise<Map<string, Totals>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.purchase.groupBy({
      by: ['supplierId'],
      where: { merchantId, status: 'RECEIVED', supplierId: { in: ids } },
      _count: { _all: true },
      _sum: { totalMinor: true },
      _max: { purchasedOn: true },
    });
    return new Map(
      rows.map((r) => [
        r.supplierId!,
        { count: r._count._all, totalMinor: r._sum.totalMinor ?? 0n, last: r._max.purchasedOn },
      ]),
    );
  }

  async list(
    ctx: MerchantContext,
    query: z.infer<typeof suppliersQuerySchema>,
  ): Promise<SupplierListDto> {
    const where: Prisma.SupplierWhereInput = {
      merchantId: ctx.merchantId,
      archivedAt: query.archived === 'true' ? { not: null } : null,
    };
    const q = query.q?.trim();
    if (q) {
      const digits = q.replace(/\D/g, '');
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { contactName: { contains: q, mode: 'insensitive' } },
        { taxId: { contains: q, mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
      ];
    }
    const [total, rows, active, archived] = await Promise.all([
      this.prisma.supplier.count({ where }),
      this.prisma.supplier.findMany({
        where,
        orderBy: { name: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.supplier.count({ where: { merchantId: ctx.merchantId, archivedAt: null } }),
      this.prisma.supplier.count({
        where: { merchantId: ctx.merchantId, archivedAt: { not: null } },
      }),
    ]);
    const totals = await this.totalsFor(
      ctx.merchantId,
      rows.map((r) => r.id),
    );
    return {
      data: rows.map((r) => this.toDto(r, totals.get(r.id))),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
      totals: { active, archived },
    };
  }

  async get(ctx: MerchantContext, id: string): Promise<SupplierDto> {
    const s = await this.prisma.supplier.findFirst({ where: { id, merchantId: ctx.merchantId } });
    if (!s) throw notFound('Proveedor no encontrado');
    return this.toDto(s, (await this.totalsFor(ctx.merchantId, [id])).get(id));
  }

  private duplicate(): never {
    throw conflict('Ya tienes un proveedor con ese nombre', ErrorCode.CONFLICT);
  }

  async create(
    auth: AuthContext,
    ctx: MerchantContext,
    input: z.infer<typeof supplierSchema>,
    meta: RequestMeta,
  ): Promise<SupplierDto> {
    try {
      const s = await this.prisma.supplier.create({
        data: { merchantId: ctx.merchantId, ...input },
      });
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'supplier.create',
        resourceType: 'Supplier',
        resourceId: s.id,
        meta,
      });
      return this.toDto(s, undefined);
    } catch (e) {
      if (isUniqueViolation(e)) this.duplicate();
      throw e;
    }
  }

  async update(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    input: z.infer<typeof updateSupplierSchema>,
    meta: RequestMeta,
  ): Promise<SupplierDto> {
    const current = await this.prisma.supplier.findFirst({
      where: { id, merchantId: ctx.merchantId },
    });
    if (!current) throw notFound('Proveedor no encontrado');
    const { archived, ...fields } = input;
    try {
      const s = await this.prisma.supplier.update({
        where: { id },
        data: {
          ...fields,
          ...(archived === undefined
            ? {}
            : { archivedAt: archived ? (current.archivedAt ?? new Date()) : null }),
        },
      });
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action:
          archived === undefined
            ? 'supplier.update'
            : `supplier.${archived ? 'archive' : 'restore'}`,
        resourceType: 'Supplier',
        resourceId: id,
        metadata: { fields: Object.keys(input) },
        meta,
      });
      return this.toDto(s, (await this.totalsFor(ctx.merchantId, [id])).get(id));
    } catch (e) {
      if (isUniqueViolation(e)) this.duplicate();
      throw e;
    }
  }
}
