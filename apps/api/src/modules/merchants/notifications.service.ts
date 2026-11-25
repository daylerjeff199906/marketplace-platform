import { Controller, Get, HttpCode, Inject, Injectable, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma, type PrismaClient } from '@marketplace/database';
import {
  MerchantPermission,
  type PanelNotificationDto,
  type PanelNotificationsDto,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { CurrentAuth, CurrentMerchant, MerchantScoped } from '../access/access.decorators.js';
import type { AuthContext, MerchantContext } from '../../shared/http/request-context.js';

const WINDOW_DAYS = 14;

/**
 * Centro de notificaciones del panel. El feed se DERIVA de hechos reales (pedidos pagados, devoluciones, comprobantes,
 * documentos): no hay una tabla paralela que pueda desincronizarse. Lo «no leído» es lo posterior a la última visita de
 * cada miembro.
 */
@Injectable()
export class NotificationsService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async feed(auth: AuthContext, ctx: MerchantContext): Promise<PanelNotificationsDto> {
    const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
    const merchantId = ctx.merchantId;
    const [member, paid, returns, invoices, docs, merchant] = await Promise.all([
      this.prisma.merchantMember.findUnique({
        where: { merchantId_userId: { merchantId, userId: auth.user.id } },
        select: { notificationsSeenAt: true },
      }),
      this.prisma.$queryRaw<{ id: string; number: number; at: Date; total: bigint }[]>(Prisma.sql`
        SELECT o.id, o.number, h."createdAt" AS at, o."totalMinor"::bigint AS total
        FROM "OrderStatusHistory" h JOIN "SellerOrder" o ON o.id = h."sellerOrderId"
        WHERE o."merchantId" = ${merchantId}::uuid AND h."toStatus" = 'PAID' AND h."createdAt" >= ${since}
        ORDER BY h."createdAt" DESC LIMIT 30`),
      this.prisma.return.findMany({
        where: { sellerOrder: { merchantId }, createdAt: { gte: since } },
        select: {
          id: true,
          number: true,
          createdAt: true,
          status: true,
          sellerOrder: { select: { number: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.invoice.findMany({
        where: {
          merchantId,
          OR: [
            { status: 'REJECTED' },
            { status: { in: ['PENDING', 'ISSUING'] }, lastError: { not: null } },
          ],
          updatedAt: { gte: since },
        },
        select: { id: true, updatedAt: true, sellerOrder: { select: { number: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 20,
      }),
      this.prisma.sellerDocument.findMany({
        where: { merchantId, status: { in: ['ACCEPTED', 'REJECTED'] }, reviewedAt: { gte: since } },
        select: { id: true, kind: true, status: true, reviewedAt: true, reviewNote: true },
        orderBy: { reviewedAt: 'desc' },
        take: 20,
      }),
      this.prisma.merchant.findUniqueOrThrow({
        where: { id: merchantId },
        select: { lowStockThreshold: true },
      }),
    ]);

    const items: PanelNotificationDto[] = [
      ...paid.map((o): PanelNotificationDto => ({
        id: `order-paid:${o.id}`,
        at: o.at.toISOString(),
        tone: 'ok',
        title: `Pedido #${o.number} pagado`,
        body: 'Ya puedes prepararlo y despacharlo.',
        href: `/orders/${o.id}`,
      })),
      ...returns.map((r): PanelNotificationDto => ({
        id: `return:${r.id}`,
        at: r.createdAt.toISOString(),
        tone: 'warn',
        title: `Devolución #${r.number} solicitada`,
        body: `Del pedido #${r.sellerOrder.number}. Apruébala o recházala con un motivo.`,
        href: '/returns',
      })),
      ...invoices.map((i): PanelNotificationDto => ({
        id: `invoice:${i.id}`,
        at: i.updatedAt.toISOString(),
        tone: 'err',
        title: 'Comprobante rechazado o con error',
        body: `Pedido #${i.sellerOrder.number}. La plataforma lo revisará; no afecta tu cobro.`,
        href: '/billing',
      })),
      ...docs.map((d): PanelNotificationDto => ({
        id: `document:${d.id}`,
        at: (d.reviewedAt ?? new Date()).toISOString(),
        tone: d.status === 'ACCEPTED' ? 'ok' : 'err',
        title: d.status === 'ACCEPTED' ? 'Documento aceptado' : 'Documento rechazado',
        body:
          d.status === 'REJECTED' && d.reviewNote ? `Motivo: ${d.reviewNote}` : `Tipo: ${d.kind}.`,
        href: '/settings/documents',
      })),
    ].sort((a, b) => b.at.localeCompare(a.at));

    const seen = member?.notificationsSeenAt?.toISOString() ?? null;
    const [critical] = await this.prisma.$queryRaw<{ n: number }[]>(Prisma.sql`
      SELECT count(*)::int AS n FROM (
        SELECT l.id FROM "Listing" l
        JOIN "InventoryBalance" b ON b."listingId" = l.id
        WHERE l."merchantId" = ${merchantId}::uuid AND l.status IN ('ACTIVE', 'PAUSED')
        GROUP BY l.id HAVING sum(b."onHand" - b.reserved) <= ${merchant.lowStockThreshold}
      ) s`);
    return {
      items,
      unreadCount: items.filter((i) => !seen || i.at > seen).length,
      seenAt: seen,
      criticalStock: critical?.n ?? 0,
    };
  }

  async markSeen(auth: AuthContext, ctx: MerchantContext): Promise<void> {
    await this.prisma.merchantMember.updateMany({
      where: { merchantId: ctx.merchantId, userId: auth.user.id },
      data: { notificationsSeenAt: new Date() },
    });
  }
}

@ApiTags('seller-notifications')
@Controller('seller/notifications')
export class SellerNotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @MerchantScoped(MerchantPermission.ORDERS_READ)
  @Get()
  feed(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
  ): Promise<PanelNotificationsDto> {
    return this.notifications.feed(auth, ctx);
  }

  @MerchantScoped(MerchantPermission.ORDERS_READ)
  @Post('seen')
  @HttpCode(204)
  async seen(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
  ): Promise<void> {
    await this.notifications.markSeen(auth, ctx);
  }
}
