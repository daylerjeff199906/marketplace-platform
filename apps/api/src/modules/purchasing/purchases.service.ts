import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  type PurchaseDetailDto,
  type PurchaseDto,
  type Paginated,
} from '@marketplace/contracts';
import type {
  cancelPurchaseSchema,
  purchaseSchema,
  purchasesQuerySchema,
  z,
} from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, conflict, notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { paginated } from '../../shared/http/pagination.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import { InventoryService } from '../inventory/inventory.service.js';

const LIST_INCLUDE = {
  supplier: { select: { id: true, name: true } },
  createdBy: { select: { displayName: true } },
  _count: { select: { items: true } },
} as const;

type PurchaseRow = Prisma.PurchaseGetPayload<{ include: typeof LIST_INCLUDE }>;

const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * Compras a proveedores. Registrar una compra RECIBE la mercadería: suma al inventario en la misma transacción
 * (movimiento inmutable `RECEIPT`). Se corrige ANULANDO (movimiento compensatorio), nunca borrando (invariante 11).
 */
@Injectable()
export class PurchasesService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly inventory: InventoryService,
  ) {}

  private toDto(p: PurchaseRow): PurchaseDto {
    return {
      id: p.id,
      supplier: p.supplier,
      reference: p.reference,
      purchasedOn: p.purchasedOn.toISOString().slice(0, 10),
      status: p.status,
      currency: 'PEN',
      totalMinor: p.totalMinor.toString(),
      itemCount: p._count.items,
      notes: p.notes,
      cancelReason: p.cancelReason,
      canceledAt: p.canceledAt?.toISOString() ?? null,
      createdByName: p.createdBy.displayName,
      createdAt: p.createdAt.toISOString(),
    };
  }

  async list(
    ctx: MerchantContext,
    query: z.infer<typeof purchasesQuerySchema>,
  ): Promise<Paginated<PurchaseDto>> {
    const where: Prisma.PurchaseWhereInput = {
      merchantId: ctx.merchantId,
      ...(query.supplierId ? { supplierId: query.supplierId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.purchase.count({ where }),
      this.prisma.purchase.findMany({
        where,
        include: LIST_INCLUDE,
        orderBy: [{ purchasedOn: 'desc' }, { createdAt: 'desc' }],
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

  async get(ctx: MerchantContext, id: string): Promise<PurchaseDetailDto> {
    const p = await this.prisma.purchase.findFirst({
      where: { id, merchantId: ctx.merchantId },
      include: {
        ...LIST_INCLUDE,
        items: { include: { warehouse: { select: { name: true } } }, orderBy: { id: 'asc' } },
      },
    });
    if (!p) throw notFound('Compra no encontrada');
    return {
      ...this.toDto(p),
      items: p.items.map((i) => ({
        id: i.id,
        listingId: i.listingId,
        warehouseId: i.warehouseId,
        warehouseName: i.warehouse.name,
        productName: i.productName,
        sellerSku: i.sellerSku,
        quantity: i.quantity,
        unitCostMinor: i.unitCostMinor.toString(),
        lineTotalMinor: (BigInt(i.quantity) * i.unitCostMinor).toString(),
      })),
    };
  }

  async create(
    auth: AuthContext,
    ctx: MerchantContext,
    input: z.infer<typeof purchaseSchema>,
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<PurchaseDetailDto> {
    const existing = async () =>
      idempotencyKey
        ? this.prisma.purchase.findUnique({
            where: { merchantId_idempotencyKey: { merchantId: ctx.merchantId, idempotencyKey } },
            select: { id: true },
          })
        : null;
    // Reintento del mismo envío: devuelve la compra ya registrada, sin duplicar stock.
    const prev = await existing();
    if (prev) return this.get(ctx, prev.id);

    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        if (input.supplierId) {
          const supplier = await tx.supplier.findFirst({
            where: { id: input.supplierId, merchantId: ctx.merchantId, archivedAt: null },
            select: { id: true },
          });
          if (!supplier) throw notFound('Proveedor no encontrado');
        }
        const listingIds = [...new Set(input.items.map((i) => i.listingId))];
        const listings = await tx.listing.findMany({
          where: { id: { in: listingIds }, merchantId: ctx.merchantId },
          select: {
            id: true,
            sellerSku: true,
            variant: { select: { product: { select: { name: true } } } },
          },
        });
        const byId = new Map(listings.map((l) => [l.id, l]));
        // 404 aunque la oferta exista en otro comercio: no se revela su existencia (IDOR).
        if (byId.size !== listingIds.length) throw notFound('Oferta no encontrada');

        const total = input.items.reduce(
          (sum, i) => sum + BigInt(i.quantity) * BigInt(i.unitCostMinor),
          0n,
        );
        const purchase = await tx.purchase.create({
          data: {
            merchantId: ctx.merchantId,
            supplierId: input.supplierId,
            reference: input.reference,
            purchasedOn: dayOf(input.purchasedOn),
            totalMinor: total,
            notes: input.notes,
            idempotencyKey: idempotencyKey ?? null,
            createdById: auth.user.id,
            items: {
              create: input.items.map((i) => ({
                listingId: i.listingId,
                warehouseId: i.warehouseId,
                quantity: i.quantity,
                unitCostMinor: BigInt(i.unitCostMinor),
                productName: byId.get(i.listingId)!.variant.product.name,
                sellerSku: byId.get(i.listingId)!.sellerSku,
              })),
            },
          },
          select: { id: true },
        });
        // Orden estable por oferta y almacén: evita interbloqueos entre compras simultáneas.
        const ordered = [...input.items].sort(
          (a, b) =>
            a.listingId.localeCompare(b.listingId) || a.warehouseId.localeCompare(b.warehouseId),
        );
        for (const [n, item] of ordered.entries()) {
          await this.inventory.applyMovement(tx, ctx, {
            listingId: item.listingId,
            warehouseId: item.warehouseId,
            type: 'RECEIPT',
            quantity: item.quantity,
            reason: `Compra${input.reference ? ` ${input.reference}` : ''}`,
            idempotencyKey: `purchase:${purchase.id}:${n}`,
            sourceType: 'PURCHASE',
            sourceId: purchase.id,
            actorId: auth.user.id,
          });
        }
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: ctx.merchantId,
            action: 'purchase.create',
            resourceType: 'Purchase',
            resourceId: purchase.id,
            metadata: { items: input.items.length, totalMinor: total.toString() },
            meta,
          },
          tx,
        );
        return purchase.id;
      });
    } catch (e) {
      // Dos envíos simultáneos con la misma clave: gana uno; el otro devuelve la compra ganadora.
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
    input: z.infer<typeof cancelPurchaseSchema>,
    meta: RequestMeta,
  ): Promise<PurchaseDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      // Reclamo atómico: dos anulaciones a la vez no compensan el stock dos veces.
      const claimed = await tx.purchase.updateMany({
        where: { id, merchantId: ctx.merchantId, status: 'RECEIVED' },
        data: { status: 'CANCELED', canceledAt: new Date(), cancelReason: input.reason },
      });
      if (claimed.count === 0) {
        const exists = await tx.purchase.findFirst({
          where: { id, merchantId: ctx.merchantId },
          select: { id: true },
        });
        if (!exists) throw notFound('Compra no encontrada');
        throw conflict('La compra ya está anulada', ErrorCode.INVALID_STATE);
      }
      const items = await tx.purchaseItem.findMany({
        where: { purchaseId: id },
        orderBy: [{ listingId: 'asc' }, { warehouseId: 'asc' }],
      });
      for (const [n, item] of items.entries()) {
        try {
          await this.inventory.applyMovement(tx, ctx, {
            listingId: item.listingId,
            warehouseId: item.warehouseId,
            type: 'ADJUSTMENT',
            quantity: -item.quantity,
            reason: `Anulación de compra: ${input.reason}`,
            idempotencyKey: `purchase-cancel:${id}:${n}`,
            sourceType: 'PURCHASE_CANCEL',
            sourceId: id,
            actorId: auth.user.id,
          });
        } catch (e) {
          // El stock se descuenta del almacén de origen: si ese almacén se desactivó, hay que activarlo antes.
          if (e instanceof AppError && e.getStatus() === 404) {
            throw conflict(
              `No se puede anular: el almacén de «${item.productName}» está inactivo. Actívalo y vuelve a intentar.`,
              ErrorCode.INVALID_STATE,
            );
          }
          if (e instanceof AppError && e.getStatus() === 409) {
            throw conflict(
              `No se puede anular: parte de la mercadería de «${item.productName}» ya salió del inventario. Ajusta el stock a mano si corresponde.`,
              ErrorCode.STOCK_INSUFFICIENT,
            );
          }
          throw e;
        }
      }
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'purchase.cancel',
          resourceType: 'Purchase',
          resourceId: id,
          metadata: { reason: input.reason },
          meta,
        },
        tx,
      );
    });
    return this.get(ctx, id);
  }
}
