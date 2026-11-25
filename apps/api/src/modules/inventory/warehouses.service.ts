import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import { ErrorCode, type WarehouseDto } from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { conflict, notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import { assertMerchantApproved } from '../catalog/catalog-common.js';

type WarehouseRow = {
  id: string;
  name: string;
  ubigeo: string;
  addressLine: string;
  isActive: boolean;
};

@Injectable()
export class WarehousesService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  private toDto(w: WarehouseRow, unitsOnHand: number): WarehouseDto {
    return {
      id: w.id,
      name: w.name,
      ubigeo: w.ubigeo,
      addressLine: w.addressLine,
      isActive: w.isActive,
      unitsOnHand,
    };
  }

  async list(ctx: MerchantContext): Promise<WarehouseDto[]> {
    const rows = await this.prisma.warehouse.findMany({
      where: { merchantId: ctx.merchantId },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    const sums = await this.prisma.inventoryBalance.groupBy({
      by: ['warehouseId'],
      where: { warehouse: { merchantId: ctx.merchantId } },
      _sum: { onHand: true },
    });
    const byId = new Map(sums.map((s) => [s.warehouseId, s._sum.onHand ?? 0]));
    return rows.map((w) => this.toDto(w, byId.get(w.id) ?? 0));
  }

  async create(
    auth: AuthContext,
    ctx: MerchantContext,
    input: { name: string; ubigeo: string; addressLine: string },
    meta: RequestMeta,
  ): Promise<WarehouseDto> {
    assertMerchantApproved(ctx);
    try {
      const w = await this.prisma.warehouse.create({
        data: { merchantId: ctx.merchantId, ...input },
      });
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'warehouse.create',
        resourceType: 'Warehouse',
        resourceId: w.id,
        metadata: { name: w.name },
        meta,
      });
      return this.toDto(w, 0);
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict('Ya tienes un almacén con ese nombre', ErrorCode.CONFLICT);
      throw e;
    }
  }

  async update(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    input: { name?: string; ubigeo?: string; addressLine?: string; isActive?: boolean },
    meta: RequestMeta,
  ): Promise<WarehouseDto> {
    const current = await this.prisma.warehouse.findFirst({
      where: { id, merchantId: ctx.merchantId },
    });
    if (!current) throw notFound('Almacén no encontrado');
    if (input.isActive === false && current.isActive) {
      const agg = await this.prisma.inventoryBalance.aggregate({
        where: { warehouseId: id },
        _sum: { onHand: true, reserved: true },
      });
      if ((agg._sum.onHand ?? 0) > 0) {
        throw conflict(
          'El almacén aún tiene unidades. Transfiérelas o ajústalas a cero antes de desactivarlo.',
          ErrorCode.IN_USE,
        );
      }
    }
    try {
      const w = await this.prisma.warehouse.update({ where: { id }, data: input });
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'warehouse.update',
        resourceType: 'Warehouse',
        resourceId: id,
        metadata: { fields: Object.keys(input) },
        meta,
      });
      const sum = await this.prisma.inventoryBalance.aggregate({
        where: { warehouseId: id },
        _sum: { onHand: true },
      });
      return this.toDto(w, sum._sum.onHand ?? 0);
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict('Ya tienes un almacén con ese nombre', ErrorCode.CONFLICT);
      throw e;
    }
  }
}
