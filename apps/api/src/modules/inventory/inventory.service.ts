import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma as P } from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  type InventoryMovementDto,
  type InventoryRowDto,
  type Paginated,
} from '@marketplace/contracts';
import type { AdjustStockInput, TransferStockInput } from '@marketplace/validators';
import { PRISMA, type DbClient } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, notFound, validationFailed } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { paginated } from '../../shared/http/pagination.js';
import { attributesOf } from '../catalog/catalog.mappers.js';
import { likeEscape } from '../catalog/visibility.js';

interface LockedBalance {
  id: string;
  onHand: number;
  reserved: number;
}

const insufficient = (message: string, details?: unknown) =>
  new AppError(ErrorCode.STOCK_INSUFFICIENT, message, 409, details);

/**
 * Existencias por oferta y almacén. Reglas (docs/02):
 *  - saldos enteros >= 0 y reserved <= onHand (además con CHECK en BD);
 *  - toda variación de onHand deja un movimiento inmutable con el saldo resultante;
 *  - las operaciones bloquean la fila del saldo (SELECT ... FOR UPDATE) dentro de una transacción.
 */
@Injectable()
export class InventoryService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  /** Crea el saldo si no existe y lo bloquea para la transacción. */
  private async lockBalance(
    tx: DbClient,
    listingId: string,
    warehouseId: string,
  ): Promise<LockedBalance> {
    const balance = await tx.inventoryBalance.upsert({
      where: { listingId_warehouseId: { listingId, warehouseId } },
      create: { listingId, warehouseId },
      update: {},
      select: { id: true },
    });
    const rows = await tx.$queryRaw<LockedBalance[]>(
      P.sql`SELECT id, "onHand", reserved FROM "InventoryBalance" WHERE id = ${balance.id}::uuid FOR UPDATE`,
    );
    return rows[0]!;
  }

  private async assertOwned(
    tx: DbClient,
    ctx: MerchantContext,
    listingId: string,
    warehouseId: string,
  ) {
    const [listing, warehouse] = await Promise.all([
      tx.listing.findFirst({
        where: { id: listingId, merchantId: ctx.merchantId },
        select: { id: true },
      }),
      tx.warehouse.findFirst({
        where: { id: warehouseId, merchantId: ctx.merchantId, isActive: true },
        select: { id: true },
      }),
    ]);
    // 404 aunque el recurso exista en otro comercio: no se revela su existencia (IDOR).
    if (!listing) throw notFound('Oferta no encontrada');
    if (!warehouse) throw notFound('Almacén no encontrado o inactivo');
  }

  /**
   * ÚNICA vía para variar existencias desde documentos (compras, ventas internas, ajustes): bloquea el saldo, valida que no
   * quede negativo ni por debajo de lo reservado, y deja el movimiento inmutable con el saldo resultante.
   * Debe llamarse dentro de una transacción (`tx`) para que el documento y el stock se confirmen juntos.
   */
  async applyMovement(
    tx: DbClient,
    ctx: MerchantContext,
    input: {
      listingId: string;
      warehouseId: string;
      type: 'RECEIPT' | 'ADJUSTMENT' | 'SALE' | 'RETURN';
      quantity: number;
      reason?: string | null;
      idempotencyKey?: string | null;
      sourceType?: string;
      sourceId?: string;
      actorId: string;
    },
  ): Promise<{ id: string; onHandAfter: number }> {
    await this.assertOwned(tx, ctx, input.listingId, input.warehouseId);
    const bal = await this.lockBalance(tx, input.listingId, input.warehouseId);
    const next = bal.onHand + input.quantity;
    if (next < 0) {
      throw insufficient(`El stock no puede quedar negativo (hay ${bal.onHand} unidades).`, {
        onHand: bal.onHand,
      });
    }
    if (next < bal.reserved) {
      throw insufficient(
        `No puedes dejar el stock físico (${next}) por debajo de lo reservado (${bal.reserved}).`,
        { onHand: bal.onHand, reserved: bal.reserved },
      );
    }
    await tx.inventoryBalance.update({
      where: { id: bal.id },
      data: { onHand: next, version: { increment: 1 } },
    });
    const movement = await tx.inventoryMovement.create({
      data: {
        listingId: input.listingId,
        warehouseId: input.warehouseId,
        merchantId: ctx.merchantId,
        type: input.type,
        quantity: input.quantity,
        onHandAfter: next,
        reason: input.reason ?? null,
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        actorId: input.actorId,
      },
      select: { id: true },
    });
    return { id: movement.id, onHandAfter: next };
  }

  async adjust(
    auth: AuthContext,
    ctx: MerchantContext,
    input: AdjustStockInput,
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<InventoryRowDto> {
    if (input.type === 'RECEIPT' && input.quantity <= 0) {
      throw validationFailed('Un ingreso debe ser mayor que cero', {
        fields: { quantity: ['Mayor que cero'] },
      });
    }
    if (input.quantity === 0) {
      throw validationFailed('La cantidad no puede ser cero', {
        fields: { quantity: ['Distinta de cero'] },
      });
    }
    const reason = input.reason?.trim();
    if (input.type === 'ADJUSTMENT' && (!reason || reason.length < 3)) {
      throw validationFailed('Todo ajuste requiere un motivo', {
        fields: { reason: ['Obligatorio'] },
      });
    }

    await this.prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const done = await tx.inventoryMovement.findUnique({
          where: { merchantId_idempotencyKey: { merchantId: ctx.merchantId, idempotencyKey } },
          select: { id: true },
        });
        if (done) return; // reintento: el movimiento ya se aplicó
      }
      const movement = await this.applyMovement(tx, ctx, {
        listingId: input.listingId,
        warehouseId: input.warehouseId,
        type: input.type,
        quantity: input.quantity,
        reason: reason ?? null,
        idempotencyKey: idempotencyKey ?? null,
        actorId: auth.user.id,
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: input.type === 'RECEIPT' ? 'inventory.receipt' : 'inventory.adjust',
          resourceType: 'InventoryMovement',
          resourceId: movement.id,
          metadata: {
            listingId: input.listingId,
            warehouseId: input.warehouseId,
            delta: input.quantity,
            onHandAfter: movement.onHandAfter,
          },
          meta,
        },
        tx,
      );
    });
    return this.row(ctx, input.listingId, input.warehouseId);
  }

  async transfer(
    auth: AuthContext,
    ctx: MerchantContext,
    input: TransferStockInput,
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<{ from: InventoryRowDto; to: InventoryRowDto }> {
    await this.prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const done = await tx.inventoryMovement.findUnique({
          where: { merchantId_idempotencyKey: { merchantId: ctx.merchantId, idempotencyKey } },
          select: { id: true },
        });
        if (done) return;
      }
      await this.assertOwned(tx, ctx, input.listingId, input.fromWarehouseId);
      await this.assertOwned(tx, ctx, input.listingId, input.toWarehouseId);
      // Bloqueo en orden determinista para evitar interbloqueos entre transferencias cruzadas.
      const [first, second] = [input.fromWarehouseId, input.toWarehouseId].sort();
      const locks = new Map<string, LockedBalance>();
      locks.set(first!, await this.lockBalance(tx, input.listingId, first!));
      locks.set(second!, await this.lockBalance(tx, input.listingId, second!));
      const from = locks.get(input.fromWarehouseId)!;
      const to = locks.get(input.toWarehouseId)!;
      const available = from.onHand - from.reserved;
      if (input.quantity > available) {
        throw insufficient(
          `Solo hay ${available} unidades disponibles para transferir (las reservadas no se mueven).`,
          {
            available,
          },
        );
      }
      const sourceId = randomUUID();
      const reason = input.reason?.trim() ?? null;
      const outAfter = from.onHand - input.quantity;
      const inAfter = to.onHand + input.quantity;
      await tx.inventoryBalance.update({
        where: { id: from.id },
        data: { onHand: outAfter, version: { increment: 1 } },
      });
      await tx.inventoryBalance.update({
        where: { id: to.id },
        data: { onHand: inAfter, version: { increment: 1 } },
      });
      await tx.inventoryMovement.create({
        data: {
          listingId: input.listingId,
          warehouseId: input.fromWarehouseId,
          merchantId: ctx.merchantId,
          type: 'TRANSFER_OUT',
          quantity: -input.quantity,
          onHandAfter: outAfter,
          reason,
          sourceType: 'TRANSFER',
          sourceId,
          idempotencyKey: idempotencyKey ?? null,
          actorId: auth.user.id,
        },
      });
      await tx.inventoryMovement.create({
        data: {
          listingId: input.listingId,
          warehouseId: input.toWarehouseId,
          merchantId: ctx.merchantId,
          type: 'TRANSFER_IN',
          quantity: input.quantity,
          onHandAfter: inAfter,
          reason,
          sourceType: 'TRANSFER',
          sourceId,
          actorId: auth.user.id,
        },
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'inventory.transfer',
          resourceType: 'InventoryMovement',
          resourceId: sourceId,
          metadata: {
            listingId: input.listingId,
            from: input.fromWarehouseId,
            to: input.toWarehouseId,
            quantity: input.quantity,
          },
          meta,
        },
        tx,
      );
    });
    return {
      from: await this.row(ctx, input.listingId, input.fromWarehouseId),
      to: await this.row(ctx, input.listingId, input.toWarehouseId),
    };
  }

  private async row(
    ctx: MerchantContext,
    listingId: string,
    warehouseId: string,
  ): Promise<InventoryRowDto> {
    const rows = await this.rows(ctx, { listingId, warehouseId, page: 1, pageSize: 1 });
    const row = rows.data[0];
    if (!row) throw notFound('Saldo no encontrado');
    return row;
  }

  private async rows(
    ctx: MerchantContext,
    query: {
      page: number;
      pageSize: number;
      q?: string | undefined;
      warehouseId?: string | undefined;
      listingId?: string | undefined;
      lowStock?: boolean | undefined;
    },
  ): Promise<Paginated<InventoryRowDto>> {
    const threshold = (
      await this.prisma.merchant.findUniqueOrThrow({
        where: { id: ctx.merchantId },
        select: { lowStockThreshold: true },
      })
    ).lowStockThreshold;
    const filters: P.Sql[] = [P.sql`l."merchantId" = ${ctx.merchantId}::uuid`];
    if (query.warehouseId) filters.push(P.sql`b."warehouseId" = ${query.warehouseId}::uuid`);
    if (query.listingId) filters.push(P.sql`b."listingId" = ${query.listingId}::uuid`);
    if (query.lowStock) filters.push(P.sql`(b."onHand" - b.reserved) <= ${threshold}`);
    if (query.q) {
      const pattern = `%${likeEscape(query.q.toLowerCase())}%`;
      filters.push(P.sql`(lower(l."sellerSku") LIKE ${pattern} OR lower(p.name) LIKE ${pattern})`);
    }
    const from = P.sql`
      FROM "InventoryBalance" b
      JOIN "Listing" l ON l.id = b."listingId"
      JOIN "Warehouse" w ON w.id = b."warehouseId"
      JOIN "ProductVariant" v ON v.id = l."variantId"
      JOIN "Product" p ON p.id = v."productId"
      WHERE ${P.join(filters, ' AND ')}`;
    const [rows, count] = await Promise.all([
      this.prisma.$queryRaw<
        {
          listing_id: string;
          warehouse_id: string;
          wname: string;
          sku: string;
          pname: string;
          attributes: unknown;
          on_hand: number;
          reserved: number;
        }[]
      >(P.sql`
        SELECT b."listingId" AS listing_id, b."warehouseId" AS warehouse_id, w.name AS wname,
               l."sellerSku" AS sku, p.name AS pname, v.attributes AS attributes,
               b."onHand" AS on_hand, b.reserved AS reserved
        ${from}
        ORDER BY l."sellerSku" ASC, w.name ASC
        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`),
      this.prisma.$queryRaw<{ n: number }[]>(P.sql`SELECT COUNT(*)::int AS n ${from}`),
    ]);
    return paginated(
      rows.map((r) => ({
        listingId: r.listing_id,
        warehouseId: r.warehouse_id,
        warehouseName: r.wname,
        sellerSku: r.sku,
        productName: r.pname,
        variantAttributes: attributesOf(r.attributes),
        onHand: r.on_hand,
        reserved: r.reserved,
        available: r.on_hand - r.reserved,
        lowStock: r.on_hand - r.reserved <= threshold,
      })),
      query.page,
      query.pageSize,
      count[0]?.n ?? 0,
    );
  }

  list(
    ctx: MerchantContext,
    query: {
      page: number;
      pageSize: number;
      q?: string | undefined;
      warehouseId?: string | undefined;
      lowStock?: 'true' | 'false' | undefined;
    },
  ): Promise<Paginated<InventoryRowDto>> {
    return this.rows(ctx, { ...query, lowStock: query.lowStock === 'true' });
  }

  async movements(
    ctx: MerchantContext,
    query: {
      page: number;
      pageSize: number;
      listingId?: string | undefined;
      warehouseId?: string | undefined;
    },
  ): Promise<Paginated<InventoryMovementDto>> {
    const where = {
      merchantId: ctx.merchantId,
      ...(query.listingId ? { listingId: query.listingId } : {}),
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.inventoryMovement.count({ where }),
      this.prisma.inventoryMovement.findMany({
        where,
        include: {
          listing: { select: { sellerSku: true } },
          warehouse: { select: { name: true } },
          actor: { select: { displayName: true } },
        },
        orderBy: { id: 'desc' }, // UUID v7: orden cronológico estable
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((m) => ({
        id: m.id,
        type: m.type,
        quantity: m.quantity,
        onHandAfter: m.onHandAfter,
        reason: m.reason,
        actorName: m.actor?.displayName ?? null,
        warehouseName: m.warehouse.name,
        sellerSku: m.listing.sellerSku,
        createdAt: m.createdAt.toISOString(),
      })),
      query.page,
      query.pageSize,
      total,
    );
  }
}
