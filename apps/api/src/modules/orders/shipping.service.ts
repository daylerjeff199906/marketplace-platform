import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import {
  PERU_DEPARTMENTS,
  type PublicShippingDto,
  type RateRule,
  type ShippingRateDto,
} from '@marketplace/contracts';
import type { ShippingRateInput } from '@marketplace/validators';
import { PRISMA, type DbClient } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';

const toDto = (r: {
  id: string;
  department: string;
  priceMinor: bigint;
  freeOverMinor: bigint | null;
  baseWeightGrams: number | null;
  extraPerKgMinor: bigint;
  maxWeightGrams: number | null;
  isActive: boolean;
}): ShippingRateDto => ({
  id: r.id,
  department: r.department,
  departmentName:
    r.department === '*' ? 'Resto del país' : (PERU_DEPARTMENTS[r.department] ?? r.department),
  priceMinor: r.priceMinor.toString(),
  freeOverMinor: r.freeOverMinor?.toString() ?? null,
  baseWeightGrams: r.baseWeightGrams,
  extraPerKgMinor: r.extraPerKgMinor.toString(),
  maxWeightGrams: r.maxWeightGrams,
  isActive: r.isActive,
});

/**
 * Tarifas de envío manuales del MVP (docs/05, docs/07): cada comercio define su costo por departamento.
 * Sin tarifa aplicable el comercio NO despacha a ese destino y el checkout lo informa.
 */
@Injectable()
export class ShippingService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  /** Tarifa aplicable de un comercio a un departamento (la del departamento o, si no, «resto del país»); null si no despacha. */
  async ruleFor(db: DbClient, merchantId: string, department: string): Promise<RateRule | null> {
    const rates = await db.shippingRate.findMany({
      where: { merchantId, isActive: true, department: { in: [department, '*'] } },
    });
    const rate =
      rates.find((r) => r.department === department) ?? rates.find((r) => r.department === '*');
    if (!rate) return null;
    return {
      priceMinor: rate.priceMinor,
      freeOverMinor: rate.freeOverMinor,
      baseWeightGrams: rate.baseWeightGrams,
      extraPerKgMinor: rate.extraPerKgMinor,
      maxWeightGrams: rate.maxWeightGrams,
    };
  }

  /** Tarifas visibles al público de una tienda APROBADA (las inactivas no se publican). */
  async publicInfo(slug: string): Promise<PublicShippingDto> {
    const m = await this.prisma.merchant.findFirst({
      where: { slug, status: 'APPROVED', publicStoreEnabled: true },
      select: {
        id: true,
        pickupEnabled: true,
        businessHours: true,
        addresses: { where: { kind: 'STORE' }, take: 1, select: { id: true } },
      },
    });
    if (!m) throw notFound('Tienda no encontrada');
    const rates = await this.prisma.shippingRate.findMany({
      where: { merchantId: m.id, isActive: true },
      orderBy: { department: 'asc' },
    });
    return {
      rates: rates
        .map(toDto)
        .map((r) => ({
          department: r.department,
          departmentName: r.departmentName,
          priceMinor: r.priceMinor,
          freeOverMinor: r.freeOverMinor,
          baseWeightGrams: r.baseWeightGrams,
          extraPerKgMinor: r.extraPerKgMinor,
          maxWeightGrams: r.maxWeightGrams,
        }))
        // «Resto del país» al final; los departamentos por nombre.
        .sort((a, b) =>
          a.department === '*'
            ? 1
            : b.department === '*'
              ? -1
              : a.departmentName.localeCompare(b.departmentName, 'es'),
        ),
      pickup: m.pickupEnabled && m.addresses.length > 0,
      pickupHours: m.pickupEnabled ? m.businessHours : null,
    };
  }

  async list(ctx: MerchantContext): Promise<ShippingRateDto[]> {
    const rows = await this.prisma.shippingRate.findMany({
      where: { merchantId: ctx.merchantId },
      orderBy: { department: 'asc' },
    });
    return rows.map(toDto);
  }

  /** Crea o actualiza la tarifa del departamento (idempotente por comercio+departamento). */
  async upsert(
    auth: AuthContext,
    ctx: MerchantContext,
    input: ShippingRateInput,
    meta: RequestMeta,
  ): Promise<ShippingRateDto> {
    const data = {
      priceMinor: BigInt(input.priceMinor),
      freeOverMinor: input.freeOverMinor ? BigInt(input.freeOverMinor) : null,
      baseWeightGrams: input.baseWeightGrams,
      extraPerKgMinor: BigInt(input.extraPerKgMinor),
      maxWeightGrams: input.maxWeightGrams,
      isActive: input.isActive,
    };
    const row = await this.prisma.shippingRate.upsert({
      where: {
        merchantId_department: { merchantId: ctx.merchantId, department: input.department },
      },
      create: { merchantId: ctx.merchantId, department: input.department, ...data },
      update: data,
    });
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'shipping_rate.upsert',
      resourceType: 'ShippingRate',
      resourceId: row.id,
      metadata: { department: input.department, priceMinor: input.priceMinor },
      meta,
    });
    return toDto(row);
  }

  async remove(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    meta: RequestMeta,
  ): Promise<void> {
    const res = await this.prisma.shippingRate.deleteMany({
      where: { id, merchantId: ctx.merchantId },
    });
    if (res.count !== 1) throw notFound('Tarifa no encontrada');
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'shipping_rate.delete',
      resourceType: 'ShippingRate',
      resourceId: id,
      meta,
    });
  }
}
