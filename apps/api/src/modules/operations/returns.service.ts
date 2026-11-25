import { Inject, Injectable } from '@nestjs/common';
import { Prisma as P } from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  OPERATIONS_LIMITS,
  RETURN_COMMITTED_STATUSES,
  RETURN_REASONS,
  canTransitionReturn,
  returnableQuantity,
  type Paginated,
  type ReturnDto,
  type ReturnStatus,
} from '@marketplace/contracts';
import type { CreateReturnInput } from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { conflict, notFound } from '../../shared/http/app-error.js';
import { paginated } from '../../shared/http/pagination.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';

const returnInclude = {
  sellerOrder: { select: { number: true, merchant: { select: { name: true } } } },
  items: { include: { orderItem: { select: { snapshot: true, unitPriceMinor: true } } } },
  events: {
    orderBy: { createdAt: 'asc' as const },
    include: { actor: { select: { id: true, platformRole: true } } },
  },
  refunds: { select: { amountMinor: true, status: true } },
  evidence: { where: { removedAt: null }, orderBy: { createdAt: 'asc' as const } },
} satisfies P.ReturnInclude;
type ReturnRow = P.ReturnGetPayload<{ include: typeof returnInclude }>;

type Actor =
  | { kind: 'BUYER'; userId: string }
  | { kind: 'SELLER'; userId: string; merchantId: string }
  | { kind: 'PLATFORM'; userId: string };

/**
 * Devoluciones (docs/06): un camino auditado, nunca un cambio de texto. Una devolución NO altera el pedido histórico ni
 * el comprobante: el dinero se devuelve por el flujo de reembolsos (con nota de crédito) y el stock solo se repone
 * cuando el vendedor confirma que el producto volvió vendible.
 */
@Injectable()
export class ReturnsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  private async toDto(r: ReturnRow): Promise<ReturnDto> {
    const itemsTotal = r.items.reduce(
      (s, i) => s + i.orderItem.unitPriceMinor * BigInt(i.quantity),
      0n,
    );
    const refunded = r.refunds
      .filter((x) => x.status === 'COMPLETED')
      .reduce((s, x) => s + x.amountMinor, 0n);
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { sellerOrderId: r.sellerOrderId, status: { in: ['APPROVED', 'PARTIALLY_REFUNDED'] } },
      select: { id: true },
    });
    return {
      id: r.id,
      number: r.number,
      sellerOrderId: r.sellerOrderId,
      orderNumber: r.sellerOrder.number,
      merchantName: r.sellerOrder.merchant.name,
      status: r.status,
      reason: RETURN_REASONS[r.reason as keyof typeof RETURN_REASONS] ?? r.reason,
      note: r.note,
      decisionNote: r.decisionNote,
      evidence: r.evidence.map((e) => ({
        id: e.id,
        side: e.side,
        filename: e.filename,
        mime: e.mime,
        sizeBytes: e.sizeBytes,
        createdAt: e.createdAt.toISOString(),
      })),
      items: r.items.map((i) => ({
        orderItemId: i.orderItemId,
        productName: String(
          (i.orderItem.snapshot as { productName?: string }).productName ?? 'Producto',
        ),
        quantity: i.quantity,
        unitPriceMinor: i.orderItem.unitPriceMinor.toString(),
        restock: i.restock,
      })),
      itemsTotalMinor: itemsTotal.toString(),
      paymentIntentId: intent?.id ?? null,
      refundedMinor: refunded.toString(),
      refundableMinor: (r.status === 'RECEIVED' && itemsTotal > refunded
        ? itemsTotal - refunded
        : 0n
      ).toString(),
      events: r.events.map((e) => ({
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        note: e.note,
        actor: !e.actor
          ? 'SYSTEM'
          : e.actor.id === r.requestedById
            ? 'BUYER'
            : e.actor.platformRole
              ? 'PLATFORM'
              : 'SELLER',
        createdAt: e.createdAt.toISOString(),
      })),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private async load(where: P.ReturnWhereInput): Promise<ReturnDto> {
    const row = await this.prisma.return.findFirst({ where, include: returnInclude });
    if (!row) throw notFound('Devolución no encontrada');
    return this.toDto(row);
  }

  private async list(
    where: P.ReturnWhereInput,
    query: { page: number; pageSize: number },
  ): Promise<Paginated<ReturnDto>> {
    const [total, rows] = await Promise.all([
      this.prisma.return.count({ where }),
      this.prisma.return.findMany({
        where,
        include: returnInclude,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      await Promise.all(rows.map((r) => this.toDto(r))),
      query.page,
      query.pageSize,
      total,
    );
  }

  /* ---------------- Comprador ---------------- */

  async create(
    auth: AuthContext,
    sellerOrderId: string,
    input: CreateReturnInput,
    meta: RequestMeta,
  ): Promise<ReturnDto> {
    const userId = auth.user.id;
    const id = await this.prisma.$transaction(async (tx) => {
      const order = await tx.sellerOrder.findFirst({
        where: { id: sellerOrderId, checkout: { buyerId: userId } },
        include: { items: true, shipment: true },
      });
      if (!order) throw notFound('Pedido no encontrado');
      if (order.status !== 'DELIVERED') {
        throw conflict('Solo puedes devolver pedidos ya entregados.', ErrorCode.RETURN_NOT_ALLOWED);
      }
      const deliveredAt = order.shipment?.deliveredAt;
      if (
        deliveredAt &&
        Date.now() - deliveredAt.getTime() > OPERATIONS_LIMITS.returnWindowDays * 86_400_000
      ) {
        throw conflict(
          `El plazo para devolver (${OPERATIONS_LIMITS.returnWindowDays} días desde la entrega) venció.`,
          ErrorCode.RETURN_NOT_ALLOWED,
        );
      }
      // Serializa devoluciones simultáneas del mismo pedido: nunca se devuelve más de lo comprado.
      await tx.$queryRaw(
        P.sql`SELECT id FROM "SellerOrder" WHERE id = ${sellerOrderId}::uuid FOR UPDATE`,
      );
      const committed = await tx.returnItem.groupBy({
        by: ['orderItemId'],
        where: { return: { sellerOrderId, status: { in: [...RETURN_COMMITTED_STATUSES] } } },
        _sum: { quantity: true },
      });
      const used = new Map(committed.map((c) => [c.orderItemId, c._sum.quantity ?? 0]));
      for (const it of input.items) {
        const line = order.items.find((o) => o.id === it.orderItemId);
        if (!line) throw notFound('Artículo no encontrado en este pedido');
        const left = returnableQuantity(line.quantity, used.get(line.id) ?? 0);
        if (it.quantity > left) {
          throw conflict(
            left === 0
              ? 'Ese artículo ya fue devuelto por completo.'
              : `Solo puedes devolver ${left} unidad${left === 1 ? '' : 'es'} de ese artículo.`,
            ErrorCode.RETURN_NOT_ALLOWED,
            { orderItemId: line.id, returnable: left },
          );
        }
      }
      const ret = await tx.return.create({
        data: {
          sellerOrderId,
          reason: input.reason,
          note: input.note,
          requestedById: userId,
          items: {
            create: input.items.map((i) => ({ orderItemId: i.orderItemId, quantity: i.quantity })),
          },
          events: { create: { toStatus: 'REQUESTED', actorId: userId, note: input.note } },
        },
      });
      await this.audit.record(
        {
          actorId: userId,
          merchantId: order.merchantId,
          action: 'return.request',
          resourceType: 'Return',
          resourceId: ret.id,
          meta,
        },
        tx,
      );
      await this.outbox.enqueue(
        {
          eventType: 'ReturnRequested',
          aggregateType: 'Return',
          aggregateId: ret.id,
          payload: {
            merchantId: order.merchantId,
            orderNumber: order.number,
            returnNumber: ret.number,
          },
          correlationId: meta.requestId,
          dedupeKey: `return-requested:${ret.id}`,
        },
        tx,
      );
      return ret.id;
    });
    return this.load({ id });
  }

  listBuyer(userId: string, query: { page: number; pageSize: number }) {
    return this.list({ sellerOrder: { checkout: { buyerId: userId } } }, query);
  }
  getBuyer(userId: string, id: string) {
    return this.load({ id, sellerOrder: { checkout: { buyerId: userId } } });
  }
  async cancelBuyer(auth: AuthContext, id: string, meta: RequestMeta): Promise<ReturnDto> {
    await this.transition(
      id,
      { kind: 'BUYER', userId: auth.user.id },
      'CANCELED',
      'El comprador canceló la solicitud',
      meta,
      {
        sellerOrder: { checkout: { buyerId: auth.user.id } },
      },
    );
    return this.getBuyer(auth.user.id, id);
  }

  /* ---------------- Vendedor ---------------- */

  listSeller(
    ctx: MerchantContext,
    query: { page: number; pageSize: number; status?: string | undefined },
  ) {
    return this.list(
      {
        sellerOrder: { merchantId: ctx.merchantId },
        ...(query.status ? { status: query.status as ReturnStatus } : {}),
      },
      query,
    );
  }
  getSeller(ctx: MerchantContext, id: string) {
    return this.load({ id, sellerOrder: { merchantId: ctx.merchantId } });
  }

  async decideSeller(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    to: 'APPROVED' | 'REJECTED',
    note: string | null,
    meta: RequestMeta,
  ): Promise<ReturnDto> {
    await this.transition(
      id,
      { kind: 'SELLER', userId: auth.user.id, merchantId: ctx.merchantId },
      to,
      note,
      meta,
      { sellerOrder: { merchantId: ctx.merchantId } },
    );
    return this.getSeller(ctx, id);
  }

  /** Recepción de lo devuelto. Solo las líneas marcadas `restock` vuelven al inventario (movimiento RETURN, no edición). */
  async receive(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    input: { note: string | null; items: { orderItemId: string; restock: boolean }[] },
    meta: RequestMeta,
  ): Promise<ReturnDto> {
    await this.prisma.$transaction(
      async (tx) => {
        const ret = await tx.return.findFirst({
          where: { id, sellerOrder: { merchantId: ctx.merchantId } },
          include: { items: { include: { orderItem: true } } },
        });
        if (!ret) throw notFound('Devolución no encontrada');
        if (ret.status !== 'APPROVED') {
          throw conflict(
            'Solo se puede recibir una devolución aprobada.',
            ErrorCode.INVALID_STATE,
            { status: ret.status },
          );
        }
        const flags = new Map(input.items.map((i) => [i.orderItemId, i.restock]));
        for (const it of ret.items) {
          if (!flags.has(it.orderItemId))
            throw conflict('Indica si cada artículo vuelve a stock.', ErrorCode.VALIDATION_FAILED);
        }
        const res = await tx.return.updateMany({
          where: { id, status: 'APPROVED' },
          data: { status: 'RECEIVED' },
        });
        if (res.count !== 1)
          throw conflict(
            'La devolución cambió de estado. Recarga e intenta de nuevo.',
            ErrorCode.INVALID_STATE,
          );
        for (const it of ret.items) {
          const restock = flags.get(it.orderItemId) === true;
          await tx.returnItem.update({ where: { id: it.id }, data: { restock } });
          if (!restock) continue;
          // Vuelve al mismo almacén desde el que salió la venta.
          const sale = await tx.inventoryMovement.findFirst({
            where: {
              listingId: it.orderItem.listingId,
              type: 'SALE',
              sourceType: 'SELLER_ORDER',
              sourceId: ret.sellerOrderId,
            },
            select: { warehouseId: true },
          });
          if (!sale)
            throw conflict(
              'No se encontró el almacén de origen de la venta.',
              ErrorCode.INVALID_STATE,
            );
          const bal = await tx.$queryRaw<{ onHand: number }[]>(P.sql`
            UPDATE "InventoryBalance" SET "onHand" = "onHand" + ${it.quantity}, version = version + 1, "updatedAt" = now()
            WHERE "listingId" = ${it.orderItem.listingId}::uuid AND "warehouseId" = ${sale.warehouseId}::uuid
            RETURNING "onHand"`);
          if (bal.length === 0)
            throw conflict('El saldo de inventario no existe.', ErrorCode.INVALID_STATE);
          await tx.inventoryMovement.create({
            data: {
              listingId: it.orderItem.listingId,
              warehouseId: sale.warehouseId,
              merchantId: ctx.merchantId,
              type: 'RETURN',
              quantity: it.quantity,
              onHandAfter: bal[0]!.onHand,
              reason: `Devolución #${ret.number}`,
              sourceType: 'RETURN',
              sourceId: ret.id,
              idempotencyKey: `return:${ret.id}:${it.orderItemId}`,
              actorId: auth.user.id,
            },
          });
        }
        await tx.returnEvent.create({
          data: {
            returnId: id,
            fromStatus: 'APPROVED',
            toStatus: 'RECEIVED',
            actorId: auth.user.id,
            note: input.note,
          },
        });
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: ctx.merchantId,
            action: 'return.receive',
            resourceType: 'Return',
            resourceId: id,
            metadata: { restocked: [...flags.values()].filter(Boolean).length },
            meta,
          },
          tx,
        );
      },
      { timeout: 20_000 },
    );
    return this.getSeller(ctx, id);
  }

  /* ---------------- Backoffice ---------------- */

  listAdmin(query: { page: number; pageSize: number; status?: string | undefined }) {
    return this.list(query.status ? { status: query.status as ReturnStatus } : {}, query);
  }
  getAdmin(id: string) {
    return this.load({ id });
  }
  async decideAdmin(
    auth: AuthContext,
    id: string,
    to: 'APPROVED' | 'REJECTED',
    note: string | null,
    meta: RequestMeta,
  ): Promise<ReturnDto> {
    await this.transition(id, { kind: 'PLATFORM', userId: auth.user.id }, to, note, meta, {});
    return this.getAdmin(id);
  }

  /** Transición con máquina de estados, `UPDATE … WHERE status = origen` (idempotente ante clics dobles), evento y aviso. */
  private async transition(
    id: string,
    actor: Actor,
    to: ReturnStatus,
    note: string | null,
    meta: RequestMeta,
    scope: P.ReturnWhereInput,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const ret = await tx.return.findFirst({
        where: { id, ...scope },
        include: {
          sellerOrder: {
            select: { number: true, merchantId: true, checkout: { select: { buyerId: true } } },
          },
        },
      });
      if (!ret) throw notFound('Devolución no encontrada');
      if (!canTransitionReturn(ret.status, to)) {
        throw conflict(
          'Esta devolución no admite esa acción en su estado actual.',
          ErrorCode.INVALID_STATE,
          { from: ret.status, to },
        );
      }
      const res = await tx.return.updateMany({
        where: { id, status: ret.status },
        data: {
          status: to,
          ...(to === 'APPROVED' || to === 'REJECTED'
            ? { decidedById: actor.userId, decisionNote: note }
            : {}),
        },
      });
      if (res.count !== 1)
        throw conflict(
          'La devolución cambió de estado. Recarga e intenta de nuevo.',
          ErrorCode.INVALID_STATE,
        );
      await tx.returnEvent.create({
        data: { returnId: id, fromStatus: ret.status, toStatus: to, actorId: actor.userId, note },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          merchantId: ret.sellerOrder.merchantId,
          action: `return.${to.toLowerCase()}`,
          resourceType: 'Return',
          resourceId: id,
          metadata: { by: actor.kind },
          meta,
        },
        tx,
      );
      if (to === 'APPROVED' || to === 'REJECTED') {
        await this.outbox.enqueue(
          {
            eventType: 'ReturnDecided',
            aggregateType: 'Return',
            aggregateId: id,
            payload: {
              buyerId: ret.sellerOrder.checkout.buyerId,
              orderNumber: ret.sellerOrder.number,
              returnNumber: ret.number,
              approved: to === 'APPROVED',
              note,
            },
            correlationId: meta.requestId,
            dedupeKey: `return-decided:${id}:${to}`,
          },
          tx,
        );
      }
    });
  }

  async openCounts(): Promise<{ open: number }> {
    return {
      open: await this.prisma.return.count({
        where: { status: { in: ['REQUESTED', 'APPROVED', 'RECEIVED'] } },
      }),
    };
  }
}
