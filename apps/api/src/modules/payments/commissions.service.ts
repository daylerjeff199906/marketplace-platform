import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  computeCommissionMinor,
  type CommissionDto,
  type CommissionRuleDto,
  type CommissionSimulationDto,
  type Paginated,
} from '@marketplace/contracts';
import type { CommissionRuleInput } from '@marketplace/validators';
import { PRISMA, type DbClient } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { conflict, notFound } from '../../shared/http/app-error.js';
import { paginated } from '../../shared/http/pagination.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';

interface ResolvedRule {
  ruleId: string | null;
  rateBps: number;
  fixedFeeMinor: bigint;
  scope: string;
}

const SCOPE_LABEL = (r: { merchantId: string | null; categoryId: string | null }) =>
  r.merchantId && r.categoryId
    ? 'COMERCIO+CATEGORIA'
    : r.merchantId
      ? 'COMERCIO'
      : r.categoryId
        ? 'CATEGORIA'
        : 'GLOBAL';
const SPECIFICITY = (r: { merchantId: string | null; categoryId: string | null }) =>
  (r.merchantId ? 2 : 0) + (r.categoryId ? 1 : 0);

const toRuleDto = (
  r: Prisma.CommissionRuleGetPayload<{
    include: { merchant: { select: { name: true } }; category: { select: { name: true } } };
  }>,
): CommissionRuleDto => ({
  id: r.id,
  merchantId: r.merchantId,
  merchantName: r.merchant?.name ?? null,
  categoryId: r.categoryId,
  categoryName: r.category?.name ?? null,
  rateBps: r.rateBps,
  fixedFeeMinor: r.fixedFeeMinor.toString(),
  priority: r.priority,
  validFrom: r.validFrom.toISOString(),
  validTo: r.validTo?.toISOString() ?? null,
  isActive: r.isActive,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Comisión del marketplace (docs/08): reglas versionadas global/comercio/categoría, tasa en puntos básicos y
 * cargo fijo. Aplica SOLO a ventas de terceros. Cada comisión CONGELA la regla aplicada: cambiar la tasa
 * después no altera ventas históricas.
 *
 * Política de base (documentada en ADR-0007): el porcentaje se calcula sobre el SUBTOTAL de productos de cada
 * línea (sin envío) y el cargo fijo se aplica una vez por pedido con la regla de nivel comercio/global.
 */
@Injectable()
export class CommissionsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  /**
   * Regla vigente más específica. Precedencia: comercio+categoría > comercio > categoría > global; a igual
   * especificidad gana mayor `priority` y luego la vigencia más reciente.
   */
  async resolveRule(
    db: DbClient,
    merchant: { id: string; type: 'PLATFORM' | 'THIRD_PARTY' },
    categoryId: string | null,
    at: Date,
  ): Promise<ResolvedRule> {
    if (merchant.type === 'PLATFORM') {
      // Venta propia del operador: sin comisión de intermediación (docs/08).
      return { ruleId: null, rateBps: 0, fixedFeeMinor: 0n, scope: 'VENTA_PROPIA' };
    }
    const candidates = await db.commissionRule.findMany({
      where: {
        isActive: true,
        validFrom: { lte: at },
        OR: [{ validTo: null }, { validTo: { gt: at } }],
        AND: [
          { OR: [{ merchantId: merchant.id }, { merchantId: null }] },
          { OR: categoryId ? [{ categoryId }, { categoryId: null }] : [{ categoryId: null }] },
        ],
      },
    });
    if (candidates.length === 0)
      return { ruleId: null, rateBps: 0, fixedFeeMinor: 0n, scope: 'SIN_REGLA' };
    candidates.sort(
      (a, b) =>
        SPECIFICITY(b) - SPECIFICITY(a) ||
        b.priority - a.priority ||
        b.validFrom.getTime() - a.validFrom.getTime(),
    );
    const best = candidates[0]!;
    return {
      ruleId: best.id,
      rateBps: best.rateBps,
      fixedFeeMinor: best.fixedFeeMinor,
      scope: SCOPE_LABEL(best),
    };
  }

  /**
   * Calcula y CONGELA la comisión de un pedido (idempotente: la primera vez gana). Se invoca al iniciar el primer
   * cobro, porque el proveedor necesita el `marketplace_fee` antes de cobrar.
   */
  async ensureForOrder(db: DbClient, sellerOrderId: string, at: Date = new Date()) {
    const existing = await db.commission.findUnique({ where: { sellerOrderId } });
    if (existing) return existing;
    const order = await db.sellerOrder.findUniqueOrThrow({
      where: { id: sellerOrderId },
      include: {
        merchant: { select: { id: true, type: true } },
        items: {
          select: {
            listingId: true,
            totalMinor: true,
            listing: {
              select: { variant: { select: { product: { select: { categoryId: true } } } } },
            },
          },
        },
      },
    });
    const orderLevel = await this.resolveRule(db, order.merchant, null, at);
    const lines: {
      listingId: string;
      categoryId: string;
      ruleId: string | null;
      scope: string;
      rateBps: number;
      baseMinor: string;
      feeMinor: string;
    }[] = [];
    let pctFee = 0n;
    for (const item of order.items) {
      const categoryId = item.listing.variant.product.categoryId;
      const rule = await this.resolveRule(db, order.merchant, categoryId, at);
      const fee = computeCommissionMinor(item.totalMinor, rule.rateBps, 0n);
      pctFee += fee;
      lines.push({
        listingId: item.listingId,
        categoryId,
        ruleId: rule.ruleId,
        scope: rule.scope,
        rateBps: rule.rateBps,
        baseMinor: item.totalMinor.toString(),
        feeMinor: fee.toString(),
      });
    }
    const base = order.subtotalMinor;
    let fee = pctFee + (base > 0n ? orderLevel.fixedFeeMinor : 0n);
    if (fee > base) fee = base; // nunca supera lo vendido
    const effectiveBps = base > 0n ? Number((fee * 10_000n) / base) : 0;
    try {
      return await db.commission.create({
        data: {
          sellerOrderId,
          ruleId: orderLevel.ruleId,
          ruleSnapshot: {
            computedAt: at.toISOString(),
            policy: 'PCT_POR_LINEA_SOBRE_SUBTOTAL_SIN_ENVIO+FIJO_POR_PEDIDO',
            orderLevel: {
              ruleId: orderLevel.ruleId,
              scope: orderLevel.scope,
              fixedFeeMinor: orderLevel.fixedFeeMinor.toString(),
            },
            lines,
          },
          baseMinor: base,
          rateBps: Math.min(effectiveBps, 5000),
          fixedFeeMinor: base > 0n ? orderLevel.fixedFeeMinor : 0n,
          feeMinor: fee,
        },
      });
    } catch (e) {
      // Dos intentos simultáneos: gana el primero.
      if ((e as { code?: string }).code === 'P2002') {
        return db.commission.findUniqueOrThrow({ where: { sellerOrderId } });
      }
      throw e;
    }
  }

  /* ---------------- Reglas (backoffice) ---------------- */

  async listRules(): Promise<CommissionRuleDto[]> {
    const rows = await this.prisma.commissionRule.findMany({
      include: { merchant: { select: { name: true } }, category: { select: { name: true } } },
      orderBy: [{ isActive: 'desc' }, { validFrom: 'desc' }],
    });
    return rows.map(toRuleDto);
  }

  /** Dos reglas activas con el mismo alcance y prioridad no pueden solaparse en el tiempo (sería ambiguo). */
  private async assertNoOverlap(
    input: {
      merchantId: string | null;
      categoryId: string | null;
      priority: number;
      validFrom: Date;
      validTo: Date | null;
    },
    ignoreId?: string,
  ) {
    const clash = await this.prisma.commissionRule.findFirst({
      where: {
        isActive: true,
        merchantId: input.merchantId,
        categoryId: input.categoryId,
        priority: input.priority,
        ...(ignoreId ? { NOT: { id: ignoreId } } : {}),
        AND: [
          { OR: [{ validTo: null }, { validTo: { gt: input.validFrom } }] },
          input.validTo ? { validFrom: { lt: input.validTo } } : {},
        ],
      },
      select: { id: true },
    });
    if (clash) {
      throw conflict(
        'Ya existe una regla activa con el mismo alcance y prioridad que se solapa en el tiempo. Cambia la prioridad o la vigencia.',
        ErrorCode.CONFLICT,
      );
    }
  }

  async createRule(
    auth: AuthContext,
    input: CommissionRuleInput,
    meta: RequestMeta,
  ): Promise<CommissionRuleDto> {
    const data = {
      merchantId: input.merchantId,
      categoryId: input.categoryId,
      priority: input.priority,
      validFrom: new Date(input.validFrom),
      validTo: input.validTo ? new Date(input.validTo) : null,
    };
    if (input.isActive) await this.assertNoOverlap(data);
    try {
      const row = await this.prisma.commissionRule.create({
        data: {
          ...data,
          rateBps: input.rateBps,
          fixedFeeMinor: BigInt(input.fixedFeeMinor),
          isActive: input.isActive,
          createdById: auth.user.id,
        },
        include: { merchant: { select: { name: true } }, category: { select: { name: true } } },
      });
      await this.audit.record({
        actorId: auth.user.id,
        action: 'commission_rule.create',
        resourceType: 'CommissionRule',
        resourceId: row.id,
        metadata: { rateBps: row.rateBps, scope: SCOPE_LABEL(row) },
        meta,
      });
      return toRuleDto(row);
    } catch (e) {
      if ((e as { code?: string }).code === 'P2003')
        throw conflict('Comercio o categoría no válidos', ErrorCode.VALIDATION_FAILED);
      throw e;
    }
  }

  async updateRule(
    auth: AuthContext,
    id: string,
    input: Partial<Omit<CommissionRuleInput, never>>,
    meta: RequestMeta,
  ): Promise<CommissionRuleDto> {
    const current = await this.prisma.commissionRule.findUnique({ where: { id } });
    if (!current) throw notFound('Regla no encontrada');
    const next = {
      merchantId: input.merchantId !== undefined ? input.merchantId : current.merchantId,
      categoryId: input.categoryId !== undefined ? input.categoryId : current.categoryId,
      priority: input.priority ?? current.priority,
      validFrom: input.validFrom ? new Date(input.validFrom) : current.validFrom,
      validTo:
        input.validTo !== undefined
          ? input.validTo
            ? new Date(input.validTo)
            : null
          : current.validTo,
    };
    const active = input.isActive ?? current.isActive;
    if (active) await this.assertNoOverlap(next, id);
    const row = await this.prisma.commissionRule.update({
      where: { id },
      data: {
        ...next,
        ...(input.rateBps !== undefined ? { rateBps: input.rateBps } : {}),
        ...(input.fixedFeeMinor !== undefined
          ? { fixedFeeMinor: BigInt(input.fixedFeeMinor) }
          : {}),
        isActive: active,
      },
      include: { merchant: { select: { name: true } }, category: { select: { name: true } } },
    });
    await this.audit.record({
      actorId: auth.user.id,
      action: 'commission_rule.update',
      resourceType: 'CommissionRule',
      resourceId: id,
      // El cambio de tasa NO altera ventas históricas: cada Commission conserva su snapshot.
      metadata: {
        fields: Object.keys(input),
        fromRateBps: current.rateBps,
        toRateBps: row.rateBps,
      },
      meta,
    });
    return toRuleDto(row);
  }

  async simulate(input: {
    merchantId: string;
    categoryId: string | null;
    baseMinor: string;
  }): Promise<CommissionSimulationDto> {
    const merchant = await this.prisma.merchant.findUnique({
      where: { id: input.merchantId },
      select: { id: true, type: true },
    });
    if (!merchant) throw notFound('Comercio no encontrado');
    const base = BigInt(input.baseMinor);
    const rule = await this.resolveRule(this.prisma, merchant, input.categoryId, new Date());
    const orderLevel = await this.resolveRule(this.prisma, merchant, null, new Date());
    const fee = computeCommissionMinor(base, rule.rateBps, orderLevel.fixedFeeMinor);
    return {
      merchantId: merchant.id,
      categoryId: input.categoryId,
      baseMinor: base.toString(),
      rateBps: rule.rateBps,
      fixedFeeMinor: orderLevel.fixedFeeMinor.toString(),
      feeMinor: fee.toString(),
      ruleId: rule.ruleId,
      ruleScope: rule.scope,
      note:
        merchant.type === 'PLATFORM'
          ? 'Venta propia del operador: sin comisión de intermediación.'
          : 'Cálculo ANTES de comisiones del proveedor de pagos, impuestos y retenciones: no implica lo que recibirá el vendedor.',
    };
  }

  /* ---------------- Comisiones generadas ---------------- */

  private toDto(
    c: Prisma.CommissionGetPayload<{
      include: { sellerOrder: { select: { number: true; merchant: { select: { name: true } } } } };
    }>,
  ): CommissionDto {
    const snap = c.ruleSnapshot as { orderLevel?: { scope?: string } };
    return {
      id: c.id,
      sellerOrderId: c.sellerOrderId,
      orderNumber: c.sellerOrder.number,
      merchantName: c.sellerOrder.merchant.name,
      status: c.status,
      baseMinor: c.baseMinor.toString(),
      rateBps: c.rateBps,
      fixedFeeMinor: c.fixedFeeMinor.toString(),
      feeMinor: c.feeMinor.toString(),
      reversedMinor: c.reversedMinor.toString(),
      ruleId: c.ruleId,
      ruleScope: snap.orderLevel?.scope ?? 'SIN_REGLA',
      createdAt: c.createdAt.toISOString(),
    };
  }

  private readonly commissionInclude = {
    sellerOrder: { select: { number: true, merchant: { select: { name: true } } } },
  } as const;

  async listForMerchant(
    merchantId: string,
    query: { page: number; pageSize: number },
  ): Promise<Paginated<CommissionDto>> {
    const where = { sellerOrder: { merchantId }, status: { not: 'PENDING' as const } };
    const [total, rows] = await Promise.all([
      this.prisma.commission.count({ where }),
      this.prisma.commission.findMany({
        where,
        include: this.commissionInclude,
        orderBy: { id: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((c) => this.toDto(c)),
      query.page,
      query.pageSize,
      total,
    );
  }

  async listAll(query: {
    page: number;
    pageSize: number;
    merchantId?: string | undefined;
  }): Promise<Paginated<CommissionDto>> {
    const where = query.merchantId ? { sellerOrder: { merchantId: query.merchantId } } : {};
    const [total, rows] = await Promise.all([
      this.prisma.commission.count({ where }),
      this.prisma.commission.findMany({
        where,
        include: this.commissionInclude,
        orderBy: { id: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((c) => this.toDto(c)),
      query.page,
      query.pageSize,
      total,
    );
  }

  commissionDto(c: Parameters<CommissionsService['toDto']>[0]): CommissionDto {
    return this.toDto(c);
  }
}
