import { Inject, Injectable } from '@nestjs/common';
import type { Prisma as PrismaNs } from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  OPERATIONS_LIMITS,
  type AdminShipmentRowDto,
  type Paginated,
  type ShipmentEventDto,
  type ShipmentEventStatus,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { conflict, notFound } from '../../shared/http/app-error.js';
import { paginated } from '../../shared/http/pagination.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';

/** Seguimiento manual del despacho y vista operativa de despachos para el backoffice. */
@Injectable()
export class ShipmentsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  /** Línea de tiempo: salida, eventos del vendedor y entrega. */
  private async timeline(sellerOrderId: string): Promise<ShipmentEventDto[]> {
    const shipment = await this.prisma.shipment.findUnique({
      where: { sellerOrderId },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    if (!shipment) return [];
    const out: ShipmentEventDto[] = [];
    if (shipment.shippedAt) {
      out.push({
        status: 'SHIPPED',
        message: `Despachado con ${shipment.carrier}${shipment.trackingCode ? ` · ${shipment.trackingCode}` : ''}`,
        createdAt: shipment.shippedAt.toISOString(),
      });
    }
    for (const e of shipment.events) {
      out.push({
        status: e.status as ShipmentEventStatus,
        message: e.message,
        createdAt: e.createdAt.toISOString(),
      });
    }
    if (shipment.deliveredAt)
      out.push({
        status: 'DELIVERED',
        message: 'Entregado',
        createdAt: shipment.deliveredAt.toISOString(),
      });
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async trackingForBuyer(userId: string, sellerOrderId: string): Promise<ShipmentEventDto[]> {
    const ok = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, checkout: { buyerId: userId } },
      select: { id: true },
    });
    if (!ok) throw notFound('Pedido no encontrado');
    return this.timeline(sellerOrderId);
  }

  async trackingForSeller(
    ctx: MerchantContext,
    sellerOrderId: string,
  ): Promise<ShipmentEventDto[]> {
    const ok = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, merchantId: ctx.merchantId },
      select: { id: true },
    });
    if (!ok) throw notFound('Pedido no encontrado');
    return this.timeline(sellerOrderId);
  }

  async addEvent(
    auth: AuthContext,
    ctx: MerchantContext,
    sellerOrderId: string,
    input: { status: string; message: string | null },
    meta: RequestMeta,
  ): Promise<ShipmentEventDto[]> {
    const order = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, merchantId: ctx.merchantId },
      include: { shipment: true },
    });
    if (!order) throw notFound('Pedido no encontrado');
    if (order.status !== 'SHIPPED' || !order.shipment) {
      throw conflict(
        'Solo puedes registrar seguimiento de un pedido despachado.',
        ErrorCode.INVALID_STATE,
      );
    }
    if (input.status === 'NOTE' && !input.message)
      throw conflict('Escribe la nota de seguimiento.', ErrorCode.VALIDATION_FAILED);
    await this.prisma.$transaction(async (tx) => {
      await tx.shipmentEvent.create({
        data: {
          shipmentId: order.shipment!.id,
          status: input.status,
          message: input.message,
          actorId: auth.user.id,
        },
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'shipment.event',
          resourceType: 'SellerOrder',
          resourceId: sellerOrderId,
          metadata: { status: input.status },
          meta,
        },
        tx,
      );
    });
    return this.timeline(sellerOrderId);
  }

  /** Vista operativa de despachos. «Con retraso» = pagado y sin despachar pasado el plazo operativo. */
  async listAdmin(query: {
    page: number;
    pageSize: number;
    status?: string | undefined;
    delayed?: string | undefined;
    noTracking?: string | undefined;
    carrier?: string | undefined;
  }): Promise<Paginated<AdminShipmentRowDto>> {
    const cutoff = new Date(Date.now() - OPERATIONS_LIMITS.dispatchSlaDays * 86_400_000);
    const carrier = query.carrier?.trim();
    const filters: PrismaNs.SellerOrderWhereInput[] = [
      query.delayed
        ? {
            status: { in: ['PAID', 'PREPARING'] },
            history: { some: { toStatus: 'PAID', createdAt: { lt: cutoff } } },
          }
        : {
            status: query.status
              ? (query.status as 'PAID')
              : { in: ['PAID', 'PREPARING', 'SHIPPED', 'DELIVERED'] },
          },
      // Excepción: ya salió (o llegó) pero no tiene código de seguimiento.
      ...(query.noTracking
        ? [
            {
              status: { in: ['SHIPPED', 'DELIVERED'] as ('SHIPPED' | 'DELIVERED')[] },
              // El recojo en tienda no tiene seguimiento: no es una excepción.
              fulfillment: 'DELIVERY' as const,
              shipment: { is: { trackingCode: null } },
            },
          ]
        : []),
      ...(carrier
        ? [{ shipment: { is: { carrier: { contains: carrier, mode: 'insensitive' as const } } } }]
        : []),
    ];
    const where: PrismaNs.SellerOrderWhereInput = { AND: filters };
    const [total, rows] = await Promise.all([
      this.prisma.sellerOrder.count({ where }),
      this.prisma.sellerOrder.findMany({
        where,
        include: {
          merchant: { select: { name: true } },
          shipment: true,
          history: { where: { toStatus: 'PAID' }, select: { createdAt: true }, take: 1 },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((o) => {
        const paidAt = o.history[0]?.createdAt ?? null;
        return {
          sellerOrderId: o.id,
          orderNumber: o.number,
          merchantName: o.merchant.name,
          status: o.status as AdminShipmentRowDto['status'],
          carrier: o.shipment?.carrier ?? null,
          trackingCode: o.shipment?.trackingCode ?? null,
          fulfillment: o.fulfillment,
          paidAt: paidAt?.toISOString() ?? null,
          shippedAt: o.shipment?.shippedAt?.toISOString() ?? null,
          deliveredAt: o.shipment?.deliveredAt?.toISOString() ?? null,
          delayed:
            (o.status === 'PAID' || o.status === 'PREPARING') && paidAt !== null && paidAt < cutoff,
        };
      }),
      query.page,
      query.pageSize,
      total,
    );
  }

  async delayedCount(): Promise<number> {
    const cutoff = new Date(Date.now() - OPERATIONS_LIMITS.dispatchSlaDays * 86_400_000);
    return this.prisma.sellerOrder.count({
      where: {
        status: { in: ['PAID', 'PREPARING'] },
        history: { some: { toStatus: 'PAID', createdAt: { lt: cutoff } } },
      },
    });
  }
}
