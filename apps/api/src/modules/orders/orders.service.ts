import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  ORDER_FULFILLABLE_STATUSES,
  PICKUP_CARRIER,
  OPERATIONS_LIMITS,
  PERU_DEPARTMENTS,
  departmentOfUbigeo,
  merchantRoleHas,
  type AdminCheckoutDetailDto,
  type AdminCheckoutRowDto,
  type AdminOrderDetailDto,
  type AdminOrderRowDto,
  type BuyerOrderRowDto,
  type Paginated,
  type SellerOrderDetailDto,
  type SellerOrderDto,
  type SellerOrderRowDto,
  type SellerOrderStatus,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { conflict, forbidden, notFound, validationFailed } from '../../shared/http/app-error.js';
import { paginated } from '../../shared/http/pagination.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import {
  checkoutInclude,
  orderInclude,
  toAddressSnapshot,
  toCheckoutDto,
  toSellerOrderDto,
  type OrderRow,
} from './order.mappers.js';

type Fulfillment = 'prepare' | 'ship' | 'deliver';

const FULFILLMENT: Record<Fulfillment, { from: SellerOrderStatus; to: SellerOrderStatus }> = {
  prepare: { from: 'PAID', to: 'PREPARING' },
  ship: { from: 'PREPARING', to: 'SHIPPED' },
  deliver: { from: 'SHIPPED', to: 'DELIVERED' },
};

const ACTION_FOR_STATUS: Partial<Record<SellerOrderStatus, Fulfillment>> = {
  PAID: 'prepare',
  PREPARING: 'ship',
  SHIPPED: 'deliver',
};

/** Pedidos desde tres perspectivas: comprador (propios), vendedor (de su comercio) y administración (lectura). */
@Injectable()
export class OrdersService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /* ---------------- Comprador ---------------- */

  async listBuyer(
    userId: string,
    query: { page: number; pageSize: number; status?: string | undefined },
  ): Promise<Paginated<BuyerOrderRowDto>> {
    const where: Prisma.SellerOrderWhereInput = {
      checkout: { buyerId: userId },
      ...(query.status ? { status: query.status as SellerOrderStatus } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.sellerOrder.count({ where }),
      this.prisma.sellerOrder.findMany({
        where,
        include: { merchant: { select: { name: true } }, items: { select: { quantity: true } } },
        orderBy: { number: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((o) => ({
        id: o.id,
        number: o.number,
        checkoutId: o.checkoutId,
        status: o.status,
        merchantName: o.merchant.name,
        totalMinor: o.totalMinor.toString(),
        itemCount: o.items.reduce((s, i) => s + i.quantity, 0),
        createdAt: o.createdAt.toISOString(),
      })),
      query.page,
      query.pageSize,
      total,
    );
  }

  async getBuyer(userId: string, id: string): Promise<SellerOrderDto> {
    const row = await this.prisma.sellerOrder.findFirst({
      where: { id, checkout: { buyerId: userId } },
      include: orderInclude,
    });
    if (!row) throw notFound('Pedido no encontrado'); // pedido ajeno: 404, no 403
    return toSellerOrderDto(row);
  }

  /* ---------------- Vendedor ---------------- */

  async listSeller(
    ctx: MerchantContext,
    query: {
      page: number;
      pageSize: number;
      status?: string | undefined;
      q?: string | undefined;
      from?: string | undefined;
      to?: string | undefined;
    },
  ): Promise<Paginated<SellerOrderRowDto>> {
    const number =
      query.q && /^#?\d{1,9}$/.test(query.q) ? Number(query.q.replace('#', '')) : undefined;
    const where: Prisma.SellerOrderWhereInput = {
      merchantId: ctx.merchantId,
      // El vendedor no ve pedidos que aún no se cobraron como "por atender"; sí los pendientes de pago si filtra.
      ...(query.status ? { status: query.status as SellerOrderStatus } : {}),
      ...(number !== undefined ? { number } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              // Hora de Lima (UTC−5): el día completo, de 00:00 a 23:59:59.
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00-05:00`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999-05:00`) } : {}),
            },
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.sellerOrder.count({ where }),
      this.prisma.sellerOrder.findMany({
        where,
        include: {
          items: { select: { quantity: true } },
          checkout: { select: { addressSnapshot: true } },
        },
        orderBy: { number: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((o) => {
        const ubigeo = (o.checkout.addressSnapshot as { ubigeo?: string }).ubigeo ?? '';
        return {
          id: o.id,
          number: o.number,
          status: o.status,
          totalMinor: o.totalMinor.toString(),
          itemCount: o.items.reduce((s, i) => s + i.quantity, 0),
          // Solo el departamento de destino: la dirección completa se revela cuando el pedido está cobrado.
          department: PERU_DEPARTMENTS[departmentOfUbigeo(ubigeo)] ?? '—',
          createdAt: o.createdAt.toISOString(),
        };
      }),
      query.page,
      query.pageSize,
      total,
    );
  }

  private async loadSeller(ctx: MerchantContext, id: string): Promise<OrderRow> {
    const row = await this.prisma.sellerOrder.findFirst({
      where: { id, merchantId: ctx.merchantId },
      include: orderInclude,
    });
    if (!row) throw notFound('Pedido no encontrado'); // pedido de otro comercio: 404
    return row;
  }

  async getSeller(ctx: MerchantContext, id: string): Promise<SellerOrderDetailDto> {
    const row = await this.loadSeller(ctx, id);
    const fulfillable = ORDER_FULFILLABLE_STATUSES.includes(row.status);
    const action = ACTION_FOR_STATUS[row.status];
    return {
      ...toSellerOrderDto(row),
      // PII mínima: datos de entrega solo de pedidos cobrados (docs/07).
      shippingAddress: fulfillable ? toAddressSnapshot(row.checkout.addressSnapshot) : null,
      availableActions: action && merchantRoleHas(ctx.role, 'orders:fulfill') ? [action] : [],
    };
  }

  /** Prepara, despacha o marca entregado. Requiere pago confirmado: nadie puede saltarse el cobro. */
  async fulfill(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    action: Fulfillment,
    input: { carrier?: string; trackingCode?: string | null },
    meta: RequestMeta,
  ): Promise<SellerOrderDetailDto> {
    if (!merchantRoleHas(ctx.role, 'orders:fulfill')) throw forbidden();
    const { from, to } = FULFILLMENT[action];

    await this.prisma.$transaction(async (tx) => {
      const current = await tx.sellerOrder.findFirst({ where: { id, merchantId: ctx.merchantId } });
      if (!current) throw notFound('Pedido no encontrado');
      if (current.status === to) return; // idempotente
      const pickup = current.fulfillment === 'PICKUP';
      // Recojo en tienda: no hay transportista (se registra «Recojo en tienda»). A domicilio: es obligatorio.
      const carrier = pickup ? PICKUP_CARRIER : (input.carrier ?? '');
      if (action === 'ship' && !pickup && carrier.length < 2) {
        throw validationFailed('Indica el transportista', {
          fields: { carrier: ['Obligatorio en envíos a domicilio'] },
        });
      }
      if (current.status !== from) {
        throw conflict(
          current.status === 'PENDING_PAYMENT'
            ? 'El pedido aún no está pagado: no se puede preparar ni despachar.'
            : 'No se puede aplicar esta acción en el estado actual del pedido.',
          ErrorCode.INVALID_STATE,
          { from: current.status, action },
        );
      }
      const res = await tx.sellerOrder.updateMany({
        where: { id, merchantId: ctx.merchantId, status: from },
        data: { status: to },
      });
      if (res.count !== 1)
        throw conflict('El pedido fue modificado por otra persona. Recarga e intenta de nuevo.');
      if (action === 'ship') {
        await tx.shipment.create({
          data: {
            sellerOrderId: id,
            carrier,
            trackingCode: pickup ? null : (input.trackingCode ?? null),
            shippedAt: new Date(),
            createdById: auth.user.id,
          },
        });
      }
      if (action === 'deliver') {
        await tx.shipment.update({
          where: { sellerOrderId: id },
          data: { deliveredAt: new Date() },
        });
      }
      await tx.orderStatusHistory.create({
        data: { sellerOrderId: id, fromStatus: from, toStatus: to, actorId: auth.user.id },
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: `order.${action}`,
          resourceType: 'SellerOrder',
          resourceId: id,
          metadata: { from, to, ...(action === 'ship' ? { carrier } : {}) },
          meta,
        },
        tx,
      );
      if (action === 'ship') {
        const full = await tx.sellerOrder.findUniqueOrThrow({
          where: { id },
          include: {
            checkout: { select: { buyerId: true } },
            merchant: { select: { name: true } },
          },
        });
        await this.outbox.enqueue(
          {
            eventType: 'SellerOrderShipped',
            aggregateType: 'SellerOrder',
            aggregateId: id,
            payload: {
              buyerId: full.checkout.buyerId,
              orderNumber: full.number,
              merchantName: full.merchant.name,
              carrier,
              ...(!pickup && input.trackingCode ? { trackingCode: input.trackingCode } : {}),
              ...(pickup ? { pickup: full.pickupSnapshot } : {}),
            },
            correlationId: meta.requestId,
            dedupeKey: `order-shipped:${id}`,
          },
          tx,
        );
      }
    });
    return this.getSeller(ctx, id);
  }

  /* ---------------- Administración (solo lectura) ---------------- */

  async listAdmin(query: {
    page: number;
    pageSize: number;
    status?: string | undefined;
    merchantId?: string | undefined;
    q?: string | undefined;
    delayed?: string | undefined;
    refunded?: string | undefined;
    partial?: string | undefined;
    minTotal?: number | undefined;
    maxTotal?: number | undefined;
    from?: string | undefined;
    to?: string | undefined;
  }): Promise<Paginated<AdminOrderRowDto>> {
    const q = query.q?.trim();
    const number = q && /^#?\d{1,9}$/.test(q) ? Number(q.replace('#', '')) : undefined;
    const slaCutoff = new Date(Date.now() - OPERATIONS_LIMITS.dispatchSlaDays * 86_400_000);
    const soles = (n: number) => BigInt(Math.round(n * 100));
    const where: Prisma.SellerOrderWhereInput = {
      ...(query.status ? { status: query.status as SellerOrderStatus } : {}),
      ...(query.merchantId ? { merchantId: query.merchantId } : {}),
      ...(query.delayed
        ? {
            status: { in: ['PAID', 'PREPARING'] as SellerOrderStatus[] },
            history: { some: { toStatus: 'PAID' as const, createdAt: { lt: slaCutoff } } },
          }
        : {}),
      ...(query.refunded ? { refunds: { some: { status: 'COMPLETED' as const } } } : {}),
      ...(query.partial ? { checkout: { status: 'PARTIALLY_PAID' as const } } : {}),
      ...(query.minTotal !== undefined || query.maxTotal !== undefined
        ? {
            totalMinor: {
              ...(query.minTotal !== undefined ? { gte: soles(query.minTotal) } : {}),
              ...(query.maxTotal !== undefined ? { lte: soles(query.maxTotal) } : {}),
            },
          }
        : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00-05:00`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999-05:00`) } : {}),
            },
          }
        : {}),
      ...(number !== undefined
        ? { number }
        : q
          ? {
              OR: [
                { merchant: { name: { contains: q, mode: 'insensitive' } } },
                { checkout: { buyer: { email: { contains: q, mode: 'insensitive' } } } },
              ],
            }
          : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.sellerOrder.count({ where }),
      this.prisma.sellerOrder.findMany({
        where,
        include: {
          merchant: { select: { id: true, name: true } },
          items: { select: { quantity: true } },
          checkout: { select: { buyer: { select: { displayName: true } } } },
        },
        orderBy: { number: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((o) => ({
        id: o.id,
        number: o.number,
        checkoutId: o.checkoutId,
        status: o.status,
        merchant: o.merchant,
        buyerName: o.checkout.buyer.displayName,
        totalMinor: o.totalMinor.toString(),
        itemCount: o.items.reduce((s, i) => s + i.quantity, 0),
        createdAt: o.createdAt.toISOString(),
      })),
      query.page,
      query.pageSize,
      total,
    );
  }

  async getAdmin(id: string): Promise<AdminOrderDetailDto> {
    const row = await this.prisma.sellerOrder.findUnique({
      where: { id },
      include: {
        ...orderInclude,
        checkout: {
          select: {
            expiresAt: true,
            addressSnapshot: true,
            buyer: { select: { id: true, displayName: true, email: true } },
          },
        },
      },
    });
    if (!row) throw notFound('Pedido no encontrado');
    return {
      ...toSellerOrderDto(row as unknown as OrderRow),
      buyer: {
        id: row.checkout.buyer.id,
        name: row.checkout.buyer.displayName,
        email: row.checkout.buyer.email,
      },
      shippingAddress: toAddressSnapshot(row.checkout.addressSnapshot),
    };
  }

  async listCheckoutsAdmin(query: {
    page: number;
    pageSize: number;
    status?: string | undefined;
    q?: string | undefined;
  }): Promise<Paginated<AdminCheckoutRowDto>> {
    const q = query.q?.trim();
    const where: Prisma.CheckoutWhereInput = {
      ...(query.status ? { status: query.status as never } : {}),
      ...(q
        ? {
            buyer: {
              OR: [
                { email: { contains: q, mode: 'insensitive' } },
                { displayName: { contains: q, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.checkout.count({ where }),
      this.prisma.checkout.findMany({
        where,
        include: {
          buyer: { select: { displayName: true, email: true } },
          orders: { select: { status: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((c) => ({
        id: c.id,
        status: c.status,
        buyerName: c.buyer.displayName,
        buyerEmail: c.buyer.email,
        ordersCount: c.orders.length,
        paidOrdersCount: c.orders.filter(
          (o) => !['PENDING_PAYMENT', 'CANCELED', 'EXPIRED'].includes(o.status),
        ).length,
        totalMinor: c.totalMinor.toString(),
        expiresAt: c.expiresAt.toISOString(),
        createdAt: c.createdAt.toISOString(),
      })),
      query.page,
      query.pageSize,
      total,
    );
  }

  async getCheckoutAdmin(id: string): Promise<AdminCheckoutDetailDto> {
    const row = await this.prisma.checkout.findUnique({ where: { id }, include: checkoutInclude });
    if (!row) throw notFound('Checkout no encontrado');
    return {
      ...toCheckoutDto(row),
      buyer: { id: row.buyer.id, name: row.buyer.displayName, email: row.buyer.email },
    };
  }

  /** Conteo de pedidos cobrados por atender (dashboard del vendedor). */
  async toFulfillCount(merchantId: string): Promise<number> {
    return this.prisma.sellerOrder.count({
      where: { merchantId, status: { in: ['PAID', 'PREPARING'] } },
    });
  }
}
