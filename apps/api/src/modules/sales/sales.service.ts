import { Inject, Injectable } from '@nestjs/common';
import { Prisma as P } from '@marketplace/database';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  describeAttributes,
  type SaleDetailDto,
  type SaleDto,
  type SaleListDto,
  type SalePaymentMethodValue,
} from '@marketplace/contracts';
import type { cancelSaleSchema, saleSchema, salesQuerySchema, z } from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, conflict, notFound, validationFailed } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { paginated } from '../../shared/http/pagination.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import { attributesOf } from '../catalog/catalog.mappers.js';
import { InventoryService } from '../inventory/inventory.service.js';

const LIST_INCLUDE = {
  customer: { select: { id: true, name: true } },
  createdBy: { select: { displayName: true } },
  _count: { select: { items: true } },
} as const;

type SaleRow = Prisma.SaleGetPayload<{ include: typeof LIST_INCLUDE }>;

const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * Ventas directas del negocio (mostrador, WhatsApp, redes). Registrar una venta DESCUENTA stock en la misma transacción
 * (movimiento inmutable `SALE`); anularla lo repone (`RETURN`). No es un pedido de la plataforma: sin pasarela, comisión
 * ni comprobante fiscal (ADR 0014). El medio de pago es solo una etiqueta informativa.
 */
@Injectable()
export class SalesService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly inventory: InventoryService,
  ) {}

  private toDto(s: SaleRow): SaleDto {
    return {
      id: s.id,
      number: s.number,
      customer: s.customer,
      soldOn: s.soldOn.toISOString().slice(0, 10),
      status: s.status,
      paymentMethod: s.paymentMethod,
      currency: 'PEN',
      subtotalMinor: s.subtotalMinor.toString(),
      discountMinor: s.discountMinor.toString(),
      totalMinor: s.totalMinor.toString(),
      itemCount: s._count.items,
      notes: s.notes,
      cancelReason: s.cancelReason,
      canceledAt: s.canceledAt?.toISOString() ?? null,
      createdByName: s.createdBy.displayName,
      createdAt: s.createdAt.toISOString(),
    };
  }

  async list(ctx: MerchantContext, query: z.infer<typeof salesQuerySchema>): Promise<SaleListDto> {
    const range: Prisma.SaleWhereInput['soldOn'] = {
      ...(query.from ? { gte: dayOf(query.from) } : {}),
      ...(query.to ? { lte: dayOf(query.to) } : {}),
    };
    const base: Prisma.SaleWhereInput = {
      merchantId: ctx.merchantId,
      ...(query.method ? { paymentMethod: query.method } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(Object.keys(range).length ? { soldOn: range } : {}),
    };
    const where: Prisma.SaleWhereInput = {
      ...base,
      ...(query.status ? { status: query.status } : {}),
    };
    const [total, rows, groups] = await Promise.all([
      this.prisma.sale.count({ where }),
      this.prisma.sale.findMany({
        where,
        include: LIST_INCLUDE,
        orderBy: [{ soldOn: 'desc' }, { number: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      // El resumen cuenta solo ventas vigentes; las anuladas no suman.
      this.prisma.sale.groupBy({
        by: ['paymentMethod'],
        where: { ...base, status: 'COMPLETED' },
        _count: { _all: true },
        _sum: { totalMinor: true },
      }),
    ]);
    const byMethod = groups
      .map((g) => ({
        method: g.paymentMethod as SalePaymentMethodValue,
        count: g._count._all,
        total: g._sum.totalMinor ?? 0n,
      }))
      .sort((a, b) => (a.total < b.total ? 1 : a.total > b.total ? -1 : 0));
    return {
      ...paginated(
        rows.map((r) => this.toDto(r)),
        query.page,
        query.pageSize,
        total,
      ),
      summary: {
        count: byMethod.reduce((n, g) => n + g.count, 0),
        totalMinor: byMethod.reduce((sum, g) => sum + g.total, 0n).toString(),
        byMethod: byMethod.map((g) => ({
          method: g.method,
          count: g.count,
          totalMinor: g.total.toString(),
        })),
      },
    };
  }

  async get(ctx: MerchantContext, id: string): Promise<SaleDetailDto> {
    const s = await this.prisma.sale.findFirst({
      where: { id, merchantId: ctx.merchantId },
      include: {
        ...LIST_INCLUDE,
        items: { include: { warehouse: { select: { name: true } } }, orderBy: { id: 'asc' } },
      },
    });
    if (!s) throw notFound('Venta no encontrada');
    return {
      ...this.toDto(s),
      items: s.items.map((i) => ({
        id: i.id,
        listingId: i.listingId,
        warehouseId: i.warehouseId,
        warehouseName: i.warehouse.name,
        productName: i.productName,
        variantLabel: i.variantLabel,
        sellerSku: i.sellerSku,
        quantity: i.quantity,
        unitPriceMinor: i.unitPriceMinor.toString(),
        lineTotalMinor: (BigInt(i.quantity) * i.unitPriceMinor).toString(),
      })),
    };
  }

  async create(
    auth: AuthContext,
    ctx: MerchantContext,
    input: z.infer<typeof saleSchema>,
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<SaleDetailDto> {
    const existing = async () =>
      idempotencyKey
        ? this.prisma.sale.findUnique({
            where: { merchantId_idempotencyKey: { merchantId: ctx.merchantId, idempotencyKey } },
            select: { id: true },
          })
        : null;
    // Reintento del mismo envío: devuelve la venta ya registrada, sin descontar el stock otra vez.
    const prev = await existing();
    if (prev) return this.get(ctx, prev.id);

    const subtotal = input.items.reduce(
      (sum, i) => sum + BigInt(i.quantity) * BigInt(i.unitPriceMinor),
      0n,
    );
    const discount = BigInt(input.discountMinor);
    if (discount > subtotal) {
      throw validationFailed('El descuento no puede ser mayor que el subtotal', {
        fields: { discountMinor: ['Mayor que el subtotal'] },
      });
    }

    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        if (input.customerId) {
          const customer = await tx.customer.findFirst({
            where: { id: input.customerId, merchantId: ctx.merchantId, archivedAt: null },
            select: { id: true },
          });
          if (!customer) throw notFound('Cliente no encontrado');
        }
        const listingIds = [...new Set(input.items.map((i) => i.listingId))];
        const listings = await tx.listing.findMany({
          where: { id: { in: listingIds }, merchantId: ctx.merchantId },
          select: {
            id: true,
            sellerSku: true,
            variant: { select: { attributes: true, product: { select: { name: true } } } },
          },
        });
        const byId = new Map(listings.map((l) => [l.id, l]));
        // 404 aunque la oferta exista en otro comercio: no se revela su existencia (IDOR).
        if (byId.size !== listingIds.length) throw notFound('Oferta no encontrada');

        // Correlativo por comercio: el UPDATE bloquea la fila del comercio y serializa las ventas simultáneas.
        const numbered = await tx.$queryRaw<{ n: number }[]>(
          P.sql`UPDATE "Merchant" SET "nextSaleNumber" = "nextSaleNumber" + 1
                WHERE id = ${ctx.merchantId}::uuid RETURNING "nextSaleNumber" - 1 AS n`,
        );
        const n = numbered[0]!.n;
        const sale = await tx.sale.create({
          data: {
            merchantId: ctx.merchantId,
            number: n,
            customerId: input.customerId,
            soldOn: dayOf(input.soldOn),
            paymentMethod: input.paymentMethod,
            subtotalMinor: subtotal,
            discountMinor: discount,
            totalMinor: subtotal - discount,
            notes: input.notes,
            idempotencyKey: idempotencyKey ?? null,
            createdById: auth.user.id,
            items: {
              create: input.items.map((i) => {
                const l = byId.get(i.listingId)!;
                return {
                  listingId: i.listingId,
                  warehouseId: i.warehouseId,
                  quantity: i.quantity,
                  unitPriceMinor: BigInt(i.unitPriceMinor),
                  productName: l.variant.product.name,
                  variantLabel: describeAttributes(attributesOf(l.variant.attributes)),
                  sellerSku: l.sellerSku,
                };
              }),
            },
          },
          select: { id: true },
        });
        // Orden estable por oferta y almacén: evita interbloqueos entre ventas simultáneas.
        const ordered = [...input.items].sort(
          (a, b) =>
            a.listingId.localeCompare(b.listingId) || a.warehouseId.localeCompare(b.warehouseId),
        );
        for (const [k, item] of ordered.entries()) {
          try {
            await this.inventory.applyMovement(tx, ctx, {
              listingId: item.listingId,
              warehouseId: item.warehouseId,
              type: 'SALE',
              quantity: -item.quantity,
              reason: `Venta N.° ${n}`,
              idempotencyKey: `sale:${sale.id}:${k}`,
              sourceType: 'SALE',
              sourceId: sale.id,
              actorId: auth.user.id,
            });
          } catch (e) {
            if (e instanceof AppError && e.getStatus() === 409) {
              const have = (e.details as { onHand?: number } | undefined)?.onHand;
              throw conflict(
                `No hay stock suficiente de «${byId.get(item.listingId)!.variant.product.name}»${
                  have === undefined ? '' : ` (hay ${have} en ese almacén)`
                }. Registra primero una compra o ajusta el inventario.`,
                ErrorCode.STOCK_INSUFFICIENT,
              );
            }
            throw e;
          }
        }
        if (input.customerId) {
          await tx.customer.update({
            where: { id: input.customerId },
            data: { lastContactAt: new Date() },
          });
        }
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: ctx.merchantId,
            action: 'sale.create',
            resourceType: 'Sale',
            resourceId: sale.id,
            metadata: {
              number: n,
              items: input.items.length,
              totalMinor: (subtotal - discount).toString(),
              paymentMethod: input.paymentMethod,
            },
            meta,
          },
          tx,
        );
        return sale.id;
      });
    } catch (e) {
      // Dos envíos simultáneos con la misma clave: gana uno; el otro devuelve la venta ganadora.
      if (idempotencyKey && isUniqueViolation(e)) {
        const won = await existing();
        if (won) return this.get(ctx, won.id);
      }
      throw e;
    }
    return this.get(ctx, id);
  }

  async cancel(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    input: z.infer<typeof cancelSaleSchema>,
    meta: RequestMeta,
  ): Promise<SaleDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      // Reclamo atómico: dos anulaciones a la vez no reponen el stock dos veces.
      const claimed = await tx.sale.updateMany({
        where: { id, merchantId: ctx.merchantId, status: 'COMPLETED' },
        data: { status: 'CANCELED', canceledAt: new Date(), cancelReason: input.reason },
      });
      if (claimed.count === 0) {
        const exists = await tx.sale.findFirst({
          where: { id, merchantId: ctx.merchantId },
          select: { id: true },
        });
        if (!exists) throw notFound('Venta no encontrada');
        throw conflict('La venta ya está anulada', ErrorCode.INVALID_STATE);
      }
      const sale = await tx.sale.findUniqueOrThrow({ where: { id }, select: { number: true } });
      const items = await tx.saleItem.findMany({
        where: { saleId: id },
        orderBy: [{ listingId: 'asc' }, { warehouseId: 'asc' }],
      });
      for (const [k, item] of items.entries()) {
        try {
          await this.inventory.applyMovement(tx, ctx, {
            listingId: item.listingId,
            warehouseId: item.warehouseId,
            type: 'RETURN',
            quantity: item.quantity,
            reason: `Anulación de la venta N.° ${sale.number}: ${input.reason}`,
            idempotencyKey: `sale-cancel:${id}:${k}`,
            sourceType: 'SALE_CANCEL',
            sourceId: id,
            actorId: auth.user.id,
          });
        } catch (e) {
          // El stock vuelve al almacén de origen: si ese almacén se desactivó, hay que activarlo antes.
          if (e instanceof AppError && e.getStatus() === 404) {
            throw conflict(
              `No se puede anular: el almacén de «${item.productName}» está inactivo. Actívalo y vuelve a intentar.`,
              ErrorCode.INVALID_STATE,
            );
          }
          throw e;
        }
      }
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'sale.cancel',
          resourceType: 'Sale',
          resourceId: id,
          metadata: { number: sale.number, reason: input.reason },
          meta,
        },
        tx,
      );
    });
    return this.get(ctx, id);
  }
}
