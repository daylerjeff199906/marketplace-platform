import { Inject, Injectable } from '@nestjs/common';
import { Prisma as P } from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import { CATALOG_LIMITS, ErrorCode } from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AppError, conflict } from '../../shared/http/app-error.js';

export interface ReserveItem {
  listingId: string;
  quantity: number;
}

export interface ReservationView {
  id: string;
  checkoutId: string;
  listingId: string;
  warehouseId: string;
  quantity: number;
  expiresAt: Date;
}

/**
 * Reservas transaccionales de stock con TTL (invariante 5: se reserva antes del pago; solo el pago confirmado
 * consume). Servicio de dominio SIN endpoint HTTP: lo usará el checkout (Fase 3) y el worker de expiración.
 *
 * Atomicidad: la reserva es un UPDATE condicional (`onHand - reserved >= n`). Bajo READ COMMITTED, dos
 * transacciones que compiten por la última unidad se serializan en la fila y solo una cumple la condición.
 */
@Injectable()
export class ReservationsService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  /** Reserva en su propia transacción (uso aislado y pruebas). */
  async reserve(input: {
    checkoutId: string;
    items: ReserveItem[];
    ttlSeconds?: number;
  }): Promise<ReservationView[]> {
    return this.prisma.$transaction((tx) => this.reserveWithin(tx, input));
  }

  /**
   * Reserva todo o nada. Idempotente por `checkoutId`: si ya hay reservas activas, las devuelve.
   * Reparte entre almacenes (mayor disponibilidad primero) cuando uno solo no alcanza.
   */
  async reserveWithin(
    tx: P.TransactionClient,
    input: {
      checkoutId: string;
      items: ReserveItem[];
      ttlSeconds?: number;
    },
  ): Promise<ReservationView[]> {
    const ttl = input.ttlSeconds ?? CATALOG_LIMITS.reservationDefaultTtlSeconds;
    const merged = new Map<string, number>();
    for (const item of input.items) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new AppError(ErrorCode.VALIDATION_FAILED, 'Cantidad inválida', 400);
      }
      merged.set(item.listingId, (merged.get(item.listingId) ?? 0) + item.quantity);
    }
    // Orden estable por oferta: evita interbloqueos entre checkouts que comparten ofertas.
    const items = [...merged.entries()].sort(([a], [b]) => (a < b ? -1 : 1));

    {
      const existing = await tx.inventoryReservation.findMany({
        where: { checkoutId: input.checkoutId, status: 'ACTIVE' },
      });
      if (existing.length > 0) return existing; // reintento idempotente del mismo checkout

      const created: ReservationView[] = [];
      for (const [listingId, quantity] of items) {
        const listing = await tx.listing.findFirst({
          where: {
            id: listingId,
            status: 'ACTIVE',
            // Aprobado Y habilitado para vender (verificado, o la propia plataforma).
            merchant: {
              status: 'APPROVED',
              publicStoreEnabled: true,
              OR: [{ type: 'PLATFORM' }, { verificationLevel: { not: 'UNVERIFIED' } }],
            },
            variant: { isActive: true, product: { status: 'APPROVED' } },
          },
          select: { id: true },
        });
        if (!listing) {
          throw conflict(
            'La oferta ya no está disponible para la compra.',
            ErrorCode.INVALID_STATE,
            { listingId },
          );
        }

        let remaining = quantity;
        const balances = await tx.inventoryBalance.findMany({
          where: { listingId, warehouse: { isActive: true } },
        });
        balances.sort(
          (a, b) => b.onHand - b.reserved - (a.onHand - a.reserved) || (a.id < b.id ? -1 : 1),
        );
        for (const balance of balances) {
          if (remaining === 0) break;
          // Dos intentos: el saldo pudo cambiar entre la lectura y el UPDATE condicional.
          for (let attempt = 0; attempt < 2 && remaining > 0; attempt++) {
            const current =
              attempt === 0
                ? balance
                : await tx.inventoryBalance.findUniqueOrThrow({ where: { id: balance.id } });
            const take = Math.min(remaining, current.onHand - current.reserved);
            if (take <= 0) break;
            const updated = await tx.$executeRaw(P.sql`
              UPDATE "InventoryBalance"
              SET reserved = reserved + ${take}, version = version + 1, "updatedAt" = now()
              WHERE id = ${balance.id}::uuid AND "onHand" - reserved >= ${take}`);
            if (updated === 1) {
              const row = await tx.inventoryReservation.create({
                data: {
                  checkoutId: input.checkoutId,
                  listingId,
                  warehouseId: balance.warehouseId,
                  quantity: take,
                  expiresAt: new Date(Date.now() + ttl * 1000),
                },
              });
              created.push(row);
              remaining -= take;
              break;
            }
          }
        }
        if (remaining > 0) {
          // Se revierte TODA la transacción: un checkout no queda con reservas parciales.
          throw new AppError(
            ErrorCode.STOCK_INSUFFICIENT,
            'No hay existencias suficientes para completar la reserva.',
            409,
            { listingId, requested: quantity, available: quantity - remaining },
          );
        }
      }
      return created;
    }
  }

  /**
   * ¿Siguen ACTIVAS las reservas de estas ofertas dentro del checkout? Si no (vencieron o se liberaron), un pago
   * aprobado tarde NO debe vender: se concilia aparte (docs/08: nunca entregar sin stock).
   */
  async allActive(
    tx: P.TransactionClient,
    checkoutId: string,
    listingIds: string[],
  ): Promise<boolean> {
    const rows = await tx.inventoryReservation.findMany({
      where: { checkoutId, listingId: { in: listingIds }, status: 'ACTIVE' },
      select: { listingId: true },
    });
    return listingIds.every((id) => rows.some((r) => r.listingId === id));
  }

  /**
   * Consume las reservas de las ofertas de UN pedido (pago confirmado): baja onHand y reserved a la vez y asienta
   * un movimiento SALE por cada reserva. Una sola vez (transición ACTIVE -> CONSUMED), dentro de la transacción del
   * llamador para que pedido, pago y stock cambien juntos.
   */
  async consumeFor(
    tx: P.TransactionClient,
    input: { checkoutId: string; listingIds: string[]; sourceId: string },
  ): Promise<number> {
    const reservations = await tx.inventoryReservation.findMany({
      where: {
        checkoutId: input.checkoutId,
        listingId: { in: input.listingIds },
        status: 'ACTIVE',
      },
      include: { listing: { select: { merchantId: true } } },
    });
    let consumed = 0;
    for (const r of reservations) {
      const res = await tx.inventoryReservation.updateMany({
        where: { id: r.id, status: 'ACTIVE' },
        data: { status: 'CONSUMED', resolvedAt: new Date() },
      });
      if (res.count !== 1) continue;
      const rows = await tx.$queryRaw<{ onHand: number }[]>(P.sql`
        UPDATE "InventoryBalance"
        SET "onHand" = "onHand" - ${r.quantity}, reserved = reserved - ${r.quantity},
            version = version + 1, "updatedAt" = now()
        WHERE "listingId" = ${r.listingId}::uuid AND "warehouseId" = ${r.warehouseId}::uuid
        RETURNING "onHand"`);
      await tx.inventoryMovement.create({
        data: {
          listingId: r.listingId,
          warehouseId: r.warehouseId,
          merchantId: r.listing.merchantId,
          type: 'SALE',
          quantity: -r.quantity,
          onHandAfter: rows[0]!.onHand,
          sourceType: 'SELLER_ORDER',
          sourceId: input.sourceId,
        },
      });
      consumed++;
    }
    return consumed;
  }

  /** Libera reservas ACTIVAS (cancelación o expiración). Idempotente: solo actúa sobre las activas. */
  async release(checkoutId: string, as: 'RELEASED' | 'EXPIRED' = 'RELEASED'): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const active = await tx.inventoryReservation.findMany({
        where: { checkoutId, status: 'ACTIVE' },
      });
      let released = 0;
      for (const r of active) {
        const res = await tx.inventoryReservation.updateMany({
          where: { id: r.id, status: 'ACTIVE' },
          data: { status: as, resolvedAt: new Date() },
        });
        if (res.count !== 1) continue; // otra transacción ya la resolvió
        await tx.$executeRaw(P.sql`
          UPDATE "InventoryBalance"
          SET reserved = reserved - ${r.quantity}, version = version + 1, "updatedAt" = now()
          WHERE "listingId" = ${r.listingId}::uuid AND "warehouseId" = ${r.warehouseId}::uuid`);
        released++;
      }
      return released;
    });
  }

  /**
   * Consume las reservas de un checkout con pago confirmado: baja onHand y reserved a la vez y asienta
   * un movimiento SALE por cada una. Una sola vez (transición ACTIVE -> CONSUMED).
   * `notActive` > 0 indica reservas ya expiradas/liberadas (pago tardío): requiere conciliación (Fase 4).
   */
  async consume(checkoutId: string): Promise<{ consumed: number; notActive: number }> {
    return this.prisma.$transaction(async (tx) => {
      const all = await tx.inventoryReservation.findMany({
        where: { checkoutId },
        include: { listing: { select: { merchantId: true } } },
      });
      let consumed = 0;
      for (const r of all) {
        if (r.status !== 'ACTIVE') continue;
        const res = await tx.inventoryReservation.updateMany({
          where: { id: r.id, status: 'ACTIVE' },
          data: { status: 'CONSUMED', resolvedAt: new Date() },
        });
        if (res.count !== 1) continue;
        const rows = await tx.$queryRaw<{ onHand: number }[]>(P.sql`
          UPDATE "InventoryBalance"
          SET "onHand" = "onHand" - ${r.quantity}, reserved = reserved - ${r.quantity},
              version = version + 1, "updatedAt" = now()
          WHERE "listingId" = ${r.listingId}::uuid AND "warehouseId" = ${r.warehouseId}::uuid
          RETURNING "onHand"`);
        await tx.inventoryMovement.create({
          data: {
            listingId: r.listingId,
            warehouseId: r.warehouseId,
            merchantId: r.listing.merchantId,
            type: 'SALE',
            quantity: -r.quantity,
            onHandAfter: rows[0]!.onHand,
            sourceType: 'CHECKOUT',
            sourceId: checkoutId,
          },
        });
        consumed++;
      }
      const notActive = all.filter((r) => r.status === 'EXPIRED' || r.status === 'RELEASED').length;
      return { consumed, notActive };
    });
  }

  /**
   * Libera reservas vencidas. `shouldExpire` permite verificar el estado del pago ANTES de liberar
   * (docs/02: expiración verifica payment status); mientras no exista Pagos (Fase 4) el valor por defecto libera.
   */
  async expireDue(
    now: Date = new Date(),
    shouldExpire: (checkoutId: string) => Promise<boolean> = async () => true,
  ): Promise<{ checkouts: number; released: number }> {
    const due = await this.prisma.inventoryReservation.findMany({
      where: { status: 'ACTIVE', expiresAt: { lt: now } },
      select: { checkoutId: true },
      distinct: ['checkoutId'],
      take: 200,
    });
    let released = 0;
    let checkouts = 0;
    for (const { checkoutId } of due) {
      if (!(await shouldExpire(checkoutId))) continue;
      released += await this.release(checkoutId, 'EXPIRED');
      checkouts++;
    }
    return { checkouts, released };
  }
}
