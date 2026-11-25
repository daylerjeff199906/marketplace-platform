import { Prisma } from './generated/client.js';
import type { PrismaClient } from './generated/client.js';

const NOT_PAID = ['PENDING_PAYMENT', 'CANCELED', 'EXPIRED'] as const;

/**
 * Estado del checkout derivado de sus pedidos (invariante 12): nunca `PAID` mientras haya subpedidos sin pagar.
 * Sin ningún pago no se toca (lo deciden el cierre por cancelación/expiración o el propio `PAYMENT_PENDING`).
 */
export async function recomputeCheckoutStatus(
  tx: Prisma.TransactionClient,
  checkoutId: string,
): Promise<void> {
  const orders = await tx.sellerOrder.findMany({ where: { checkoutId }, select: { status: true } });
  const paid = orders.filter((o) => !(NOT_PAID as readonly string[]).includes(o.status)).length;
  if (paid === 0) return;
  await tx.checkout.update({
    where: { id: checkoutId },
    data: { status: paid === orders.length ? 'PAID' : 'PARTIALLY_PAID' },
  });
}

/**
 * Cierra los pedidos SIN pago aprobado de un checkout (cancelación del comprador o expiración): libera SOLO sus
 * reservas de stock, los marca y deja historial. Los pedidos ya pagados NO se tocan (invariante 12): en un checkout
 * `PARTIALLY_PAID` solo se cierran los pendientes y el checkout sigue `PARTIALLY_PAID`.
 *
 * Vive en el paquete de base de datos porque lo comparten la API (cancelar) y el worker (expirar). Es idempotente y
 * seguro bajo concurrencia: bloquea el checkout (`FOR UPDATE`) y solo actúa si hay pedidos pendientes.
 */
export async function closeUnpaidCheckout(
  prisma: PrismaClient,
  checkoutId: string,
  to: 'CANCELED' | 'EXPIRED',
  opts: { actorId?: string | null; reason?: string | null; now?: Date } = {},
): Promise<boolean> {
  const now = opts.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ status: string }[]>(
      Prisma.sql`SELECT status::text AS status FROM "Checkout" WHERE id = ${checkoutId}::uuid FOR UPDATE`,
    );
    const status = rows[0]?.status;
    if (status !== 'PAYMENT_PENDING' && status !== 'PARTIALLY_PAID') return false;

    const pending = await tx.sellerOrder.findMany({
      where: { checkoutId, status: 'PENDING_PAYMENT' },
      select: { id: true, items: { select: { listingId: true } } },
    });
    if (pending.length === 0) return false;
    const listingIds = [...new Set(pending.flatMap((o) => o.items.map((i) => i.listingId)))];

    const reservations = await tx.inventoryReservation.findMany({
      where: { checkoutId, status: 'ACTIVE', listingId: { in: listingIds } },
    });
    for (const r of reservations) {
      const res = await tx.inventoryReservation.updateMany({
        where: { id: r.id, status: 'ACTIVE' },
        data: { status: to === 'EXPIRED' ? 'EXPIRED' : 'RELEASED', resolvedAt: now },
      });
      if (res.count !== 1) continue;
      await tx.$executeRaw(Prisma.sql`
        UPDATE "InventoryBalance"
        SET reserved = reserved - ${r.quantity}, version = version + 1, "updatedAt" = now()
        WHERE "listingId" = ${r.listingId}::uuid AND "warehouseId" = ${r.warehouseId}::uuid`);
    }
    for (const order of pending) {
      await tx.sellerOrder.update({ where: { id: order.id }, data: { status: to } });
      await tx.orderStatusHistory.create({
        data: {
          sellerOrderId: order.id,
          fromStatus: 'PENDING_PAYMENT',
          toStatus: to,
          actorId: opts.actorId ?? null,
          reason:
            opts.reason ??
            (to === 'EXPIRED' ? 'El plazo de pago venció' : 'Cancelado por el comprador'),
        },
      });
    }
    const paid = await tx.sellerOrder.count({
      where: { checkoutId, status: { notIn: [...NOT_PAID] } },
    });
    if (paid === 0) {
      await tx.checkout.update({ where: { id: checkoutId }, data: { status: to } });
    } else {
      await recomputeCheckoutStatus(tx, checkoutId);
    }
    return true;
  });
}

/**
 * Expira los checkouts cuyo plazo de pago venció. `shouldExpire` permite consultar antes el estado real del pago
 * (docs/02: la expiración verifica payment status; el worker lo conecta con los intentos en curso).
 */
export async function expireDueCheckouts(
  prisma: PrismaClient,
  now: Date = new Date(),
  opts: { limit?: number; shouldExpire?: (checkoutId: string) => Promise<boolean> } = {},
): Promise<{ expired: number }> {
  const due = await prisma.checkout.findMany({
    where: { status: { in: ['PAYMENT_PENDING', 'PARTIALLY_PAID'] }, expiresAt: { lt: now } },
    select: { id: true },
    orderBy: { expiresAt: 'asc' },
    take: opts.limit ?? 100,
  });
  let expired = 0;
  for (const { id } of due) {
    if (opts.shouldExpire && !(await opts.shouldExpire(id))) continue;
    if (await closeUnpaidCheckout(prisma, id, 'EXPIRED', { now })) expired++;
  }
  return { expired };
}

/**
 * Política por defecto del worker: no se libera la reserva de un checkout con un pago EN CURSO (intento PENDING
 * actualizado hace menos de `graceSeconds`). Un pago aprobado DESPUÉS de expirar se concilia aparte (caso LATE_PAYMENT).
 */
export function paymentInProgressGuard(prisma: PrismaClient, graceSeconds: number) {
  return async (checkoutId: string): Promise<boolean> => {
    const since = new Date(Date.now() - graceSeconds * 1000);
    const inFlight = await prisma.paymentIntent.count({
      where: {
        status: 'PENDING',
        updatedAt: { gt: since },
        sellerOrder: { checkoutId, status: 'PENDING_PAYMENT' },
      },
    });
    return inFlight === 0;
  };
}
