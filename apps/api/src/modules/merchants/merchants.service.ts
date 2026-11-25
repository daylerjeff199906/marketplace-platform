import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  MERCHANT_ROLE_PERMISSIONS,
  merchantCanSell,
  merchantProfileEditable,
  effectiveWhatsapp,
  type ChecklistItemDto,
  type MembershipDto,
  type MerchantCapabilitiesDto,
  type SellerDashboardDto,
  type SellerMerchantDto,
  type StatusEventDto,
} from '@marketplace/contracts';
import type {
  CreateMerchantInput,
  TaxProfileInput,
  UpdateMerchantInput,
} from '@marketplace/validators';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, conflict, notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { MerchantLifecycleService } from './merchant-lifecycle.service.js';
import {
  merchantInclude,
  submitChecklist,
  toCapabilities,
  toSellerDto,
  type MerchantWithRelations,
} from './merchant.mappers.js';

@Injectable()
export class MerchantsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly lifecycle: MerchantLifecycleService,
  ) {}

  private async paymentsConnected(merchantId: string): Promise<boolean> {
    return (
      (await this.prisma.providerConnection.count({
        where: { merchantId, provider: this.config.PAYMENT_PROVIDER, status: 'CONNECTED' },
      })) > 0
    );
  }

  async listMine(userId: string): Promise<MembershipDto[]> {
    const rows = await this.prisma.merchantMember.findMany({
      where: { userId, status: 'ACTIVE' },
      include: { merchant: { select: { id: true, name: true, slug: true, status: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({
      merchantId: r.merchant.id,
      merchantName: r.merchant.name,
      merchantSlug: r.merchant.slug,
      merchantStatus: r.merchant.status,
      role: r.role,
    }));
  }

  /** Crea el comercio en DRAFT. Idempotente por Idempotency-Key: un reintento no duplica el comercio. */
  async create(
    auth: AuthContext,
    input: CreateMerchantInput,
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    // Registro cerrado: un negocio nuevo solo lo crea el administrador.
    if (this.config.SELLER_SIGNUP === 'invite') {
      throw new AppError(
        ErrorCode.SIGNUP_CLOSED,
        'El registro de negocios es por invitación. Solicita tu acceso a la plataforma.',
        403,
      );
    }
    const key = idempotencyKey?.trim().slice(0, 100) || undefined;
    const findByKey = () =>
      key
        ? this.prisma.merchant.findUnique({
            where: {
              createdById_idempotencyKey: { createdById: auth.user.id, idempotencyKey: key },
            },
            include: merchantInclude,
          })
        : Promise.resolve(null);

    const existing = await findByKey();
    if (existing) return toSellerDto(existing, 'OWNER');

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const merchant = await tx.merchant.create({
          data: {
            type: 'THIRD_PARTY',
            name: input.name,
            slug: input.slug,
            contactEmail: input.contactEmail,
            contactPhone: input.contactPhone,
            sellerKind: input.sellerKind,
            createdById: auth.user.id,
            idempotencyKey: key ?? null,
          },
          include: merchantInclude,
        });
        await tx.merchantMember.create({
          data: { merchantId: merchant.id, userId: auth.user.id, role: 'OWNER' },
        });
        await tx.merchantStatusEvent.create({
          data: {
            merchantId: merchant.id,
            fromStatus: null,
            toStatus: 'DRAFT',
            actorId: auth.user.id,
          },
        });
        await tx.session.update({
          where: { id: auth.sessionId },
          data: { activeMerchantId: merchant.id },
        });
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: merchant.id,
            action: 'merchant.created',
            resourceType: 'Merchant',
            resourceId: merchant.id,
            metadata: { slug: merchant.slug },
            meta,
          },
          tx,
        );
        return merchant;
      });
      return toSellerDto(created, 'OWNER');
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const retry = await findByKey();
        if (retry) return toSellerDto(retry, 'OWNER');
        throw conflict(
          'Ese identificador de tienda ya está en uso. Prueba con otro.',
          ErrorCode.SLUG_TAKEN,
        );
      }
      throw error;
    }
  }

  async selectActive(auth: AuthContext, merchantId: string): Promise<void> {
    const membership = await this.prisma.merchantMember.findFirst({
      where: { userId: auth.user.id, merchantId, status: 'ACTIVE' },
    });
    // 404 en lugar de 403: no revela si el comercio existe.
    if (!membership) throw notFound('Comercio no encontrado');
    await this.prisma.session.update({
      where: { id: auth.sessionId },
      data: { activeMerchantId: merchantId },
    });
  }

  private async load(ctx: MerchantContext): Promise<MerchantWithRelations> {
    // Toda consulta se acota al merchant del contexto derivado de la membresía (anti-IDOR).
    const merchant = await this.prisma.merchant.findUnique({
      where: { id: ctx.merchantId },
      include: merchantInclude,
    });
    if (!merchant) throw notFound('Comercio no encontrado');
    return merchant;
  }

  async getCurrent(ctx: MerchantContext): Promise<SellerMerchantDto> {
    return toSellerDto(await this.load(ctx), ctx.role);
  }

  async capabilities(auth: AuthContext, ctx: MerchantContext): Promise<MerchantCapabilitiesDto> {
    return toCapabilities(
      await this.load(ctx),
      auth.user.emailVerifiedAt !== null,
      await this.paymentsConnected(ctx.merchantId),
    );
  }

  async updateCurrent(
    auth: AuthContext,
    ctx: MerchantContext,
    input: UpdateMerchantInput,
    meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    const merchant = await this.load(ctx);
    const fullEdit = merchantProfileEditable(merchant.status);
    const limitedEdit = merchant.status === 'APPROVED';
    if (!fullEdit && !limitedEdit) {
      throw conflict(
        'El perfil no se puede editar en el estado actual del comercio.',
        ErrorCode.MERCHANT_PROFILE_LOCKED,
      );
    }
    if (
      !fullEdit &&
      (input.name !== undefined ||
        input.acceptTerms !== undefined ||
        input.sellerKind !== undefined ||
        input.onboardingStep !== undefined)
    ) {
      throw conflict(
        'Para cambiar el nombre comercial de una tienda aprobada contacta a soporte.',
        ErrorCode.MERCHANT_PROFILE_LOCKED,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.merchant.update({
        where: { id: merchant.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.contactEmail !== undefined ? { contactEmail: input.contactEmail } : {}),
          ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
          ...(input.sellerKind !== undefined ? { sellerKind: input.sellerKind } : {}),
          // El avance del asistente solo sube: no se retrocede el progreso guardado.
          ...(input.onboardingStep !== undefined
            ? { onboardingStep: Math.max(merchant.onboardingStep, input.onboardingStep) }
            : {}),
          ...(input.acceptTerms && !merchant.termsAcceptedAt
            ? { termsAcceptedAt: new Date() }
            : {}),
        },
      });
      if (input.address) {
        await tx.merchantAddress.upsert({
          where: { merchantId_kind: { merchantId: merchant.id, kind: 'STORE' } },
          update: input.address,
          create: { merchantId: merchant.id, kind: 'STORE', ...input.address },
        });
      }
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: merchant.id,
          action: 'merchant.updated',
          resourceType: 'Merchant',
          resourceId: merchant.id,
          metadata: { fields: Object.keys(input) },
          meta,
        },
        tx,
      );
    });
    return this.getCurrent(ctx);
  }

  /** Perfil tributario: solo OWNER y solo en DRAFT/NEEDS_INFO. El formato del RUC NO implica habilitación SUNAT. */
  async upsertTaxProfile(
    auth: AuthContext,
    ctx: MerchantContext,
    input: TaxProfileInput,
    meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    const merchant = await this.load(ctx);
    if (!merchantProfileEditable(merchant.status)) {
      throw conflict(
        'Los datos tributarios de un comercio aprobado no se editan directamente. Pide el cambio en Configuración › Titular y RUC y la plataforma lo revisará.',
        ErrorCode.MERCHANT_PROFILE_LOCKED,
      );
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        const current = merchant.taxProfiles[0];
        if (current) {
          await tx.merchantTaxProfile.update({
            where: { id: current.id },
            data: { ...input, status: 'PENDING_VERIFICATION' },
          });
        } else {
          await tx.merchantTaxProfile.create({ data: { merchantId: merchant.id, ...input } });
        }
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: merchant.id,
            action: 'merchant.tax_profile_updated',
            resourceType: 'MerchantTaxProfile',
            resourceId: merchant.id,
            metadata: { rucChanged: current?.ruc !== input.ruc },
            meta,
          },
          tx,
        );
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict('Ese RUC ya está registrado en otro comercio.', ErrorCode.CONFLICT);
      }
      throw error;
    }
    return this.getCurrent(ctx);
  }

  async submit(
    auth: AuthContext,
    ctx: MerchantContext,
    meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    const merchant = await this.load(ctx);
    // Reintento de un envío ya realizado: respuesta idempotente.
    if (merchant.status === 'IN_REVIEW') return toSellerDto(merchant, ctx.role);
    if (!auth.user.emailVerifiedAt) {
      throw new AppError(
        ErrorCode.EMAIL_NOT_VERIFIED,
        'Confirma tu correo electrónico antes de enviar tu solicitud.',
        403,
      );
    }
    const missing = submitChecklist(merchant, true).filter((c) => !c.done);
    if (missing.length > 0) {
      throw new AppError(
        ErrorCode.MERCHANT_INCOMPLETE,
        'Completa los datos requeridos antes de enviar a revisión.',
        409,
        {
          missing: missing.map((c) => c.key),
        },
      );
    }
    await this.lifecycle.transition({
      merchantId: merchant.id,
      action: 'submit',
      actorId: auth.user.id,
      meta,
    });
    return this.getCurrent(ctx);
  }

  async timeline(ctx: MerchantContext): Promise<StatusEventDto[]> {
    const events = await this.prisma.merchantStatusEvent.findMany({
      where: { merchantId: ctx.merchantId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    // El vendedor ve el motivo, no la identidad del revisor.
    return events.map((e) => ({
      id: e.id,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      reason: e.reason,
      actorName: null,
      createdAt: e.createdAt.toISOString(),
    }));
  }

  async dashboard(auth: AuthContext, ctx: MerchantContext): Promise<SellerDashboardDto> {
    const merchant = await this.load(ctx);
    const base = submitChecklist(merchant, auth.user.emailVerifiedAt !== null);
    const counts = await this.catalogCounts(ctx.merchantId);
    const [paidOrders, ordersToFulfill] = await Promise.all([
      this.prisma.sellerOrder.count({
        where: {
          merchantId: ctx.merchantId,
          status: { in: ['PAID', 'PREPARING', 'SHIPPED', 'DELIVERED'] },
        },
      }),
      this.prisma.sellerOrder.count({
        where: { merchantId: ctx.merchantId, status: { in: ['PAID', 'PREPARING'] } },
      }),
    ]);
    // Modo vitrina: el camino es configurar el negocio, subir productos con precio y publicar (sin cobro ni identidad).
    const catalogChecklist: ChecklistItemDto[] = [
      // La dirección y los términos pertenecen al alta con revisión; en vitrina no bloquean la publicación.
      ...base.filter((c) => c.key === 'email'),
      {
        key: 'whatsapp',
        label: 'Confirmar tu WhatsApp para pedidos',
        done: effectiveWhatsapp(merchant) !== null,
      },
      {
        key: 'listing',
        label: 'Subir tu primer producto con su precio',
        done: counts.listings > 0,
      },
      { key: 'published', label: 'Publicar al menos un producto', done: counts.active > 0 },
    ];
    const onlineChecklist: ChecklistItemDto[] = [
      ...base,
      {
        key: 'approval',
        label: 'Aprobación del comercio por la plataforma',
        done: merchant.status === 'APPROVED',
      },
      {
        key: 'identity',
        label: 'Verificar tu identidad (habilita las ventas)',
        done: merchant.type === 'PLATFORM' || merchant.verificationLevel !== 'UNVERIFIED',
      },
      {
        key: 'payments',
        label: 'Conectar cuenta de cobro',
        done: await this.paymentsConnected(ctx.merchantId),
      },
      { key: 'listing', label: 'Crear la primera publicación', done: counts.listings > 0 },
      { key: 'stock', label: 'Cargar stock', done: counts.withStock > 0 },
    ];
    // Modo interno: sin tienda pública no hay WhatsApp ni publicación que completar.
    const checklist =
      this.config.SALES_MODE === 'catalog'
        ? merchant.publicStoreEnabled
          ? catalogChecklist
          : catalogChecklist.filter((c) => c.key !== 'whatsapp' && c.key !== 'published')
        : onlineChecklist;
    return {
      merchant: {
        id: merchant.id,
        name: merchant.name,
        slug: merchant.slug,
        status: merchant.status,
        statusReason: merchant.statusReason,
        verificationLevel: merchant.verificationLevel,
        canSell: merchantCanSell(merchant),
      },
      checklist,
      // Pedidos llegan en la Fase 3: null = "sin módulo", no un cero inventado. Catálogo/stock son reales.
      metrics: {
        // Pedidos cobrados: 0 hasta que existan pagos reales (Fase 4); es un conteo real, no una estimación.
        paidOrders,
        ordersToFulfill,
        activeListings: counts.active,
        criticalStock: counts.critical,
        pendingModeration: counts.pending,
        draftListings: counts.drafts,
      },
      sales: await this.salesMetrics(ctx.merchantId),
      tasks: {
        pendingPaymentOrders: await this.prisma.sellerOrder.count({
          where: { merchantId: ctx.merchantId, status: 'PENDING_PAYMENT' },
        }),
        paymentsConnected: await this.paymentsConnected(ctx.merchantId),
        invoicesAttention: await this.prisma.invoice.count({
          where: {
            merchantId: ctx.merchantId,
            OR: [
              { status: 'REJECTED' },
              { status: { in: ['PENDING', 'ISSUING'] }, lastError: { not: null } },
            ],
          },
        }),
        invoicesOnHold: await this.prisma.invoice.count({
          where: { merchantId: ctx.merchantId, status: 'ON_HOLD' },
        }),
        openReturns: await this.prisma.return.count({
          where: {
            sellerOrder: { merchantId: ctx.merchantId },
            status: { in: ['REQUESTED', 'APPROVED'] },
          },
        }),
      },
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Ventas confirmadas de los últimos 30 días, por fecha de PAGO (historial de estados), en hora de Lima. Todo sale de
   * pedidos, reembolsos y comisiones reales; el «importe esperado» es una estimación, no saldo disponible.
   */
  private async salesMetrics(merchantId: string): Promise<SellerDashboardDto['sales']> {
    const PERIOD = 30;
    const [daily, totals, refunds] = await Promise.all([
      this.prisma.$queryRaw<{ day: string; orders: bigint; gross: bigint }[]>(Prisma.sql`
        SELECT to_char((h."createdAt" AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS day,
               count(*) AS orders, COALESCE(sum(o."totalMinor"), 0)::bigint AS gross
        FROM "OrderStatusHistory" h JOIN "SellerOrder" o ON o.id = h."sellerOrderId"
        WHERE o."merchantId" = ${merchantId}::uuid AND h."toStatus" = 'PAID'
          AND h."createdAt" >= now() - interval '14 days'
        GROUP BY 1 ORDER BY 1`),
      this.prisma.$queryRaw<{ orders: bigint; gross: bigint; fee: bigint }[]>(Prisma.sql`
        SELECT count(*) AS orders, COALESCE(sum(o."totalMinor"), 0)::bigint AS gross,
               COALESCE(sum(c."feeMinor" - c."reversedMinor"), 0)::bigint AS fee
        FROM "OrderStatusHistory" h JOIN "SellerOrder" o ON o.id = h."sellerOrderId"
        LEFT JOIN "Commission" c ON c."sellerOrderId" = o.id AND c.status <> 'PENDING'
        WHERE o."merchantId" = ${merchantId}::uuid AND h."toStatus" = 'PAID'
          AND h."createdAt" >= now() - interval '30 days'`),
      this.prisma.refund.aggregate({
        _sum: { amountMinor: true },
        where: {
          status: 'COMPLETED',
          sellerOrder: { merchantId },
          createdAt: { gte: new Date(Date.now() - PERIOD * 86_400_000) },
        },
      }),
    ]);
    const gross = totals[0]?.gross ?? 0n;
    const fee = totals[0]?.fee ?? 0n;
    const refunded = refunds._sum.amountMinor ?? 0n;
    // Serie diaria completa (los días sin ventas valen 0, no faltan).
    const byDay = new Map(daily.map((d) => [d.day, d]));
    const series: SellerDashboardDto['sales']['daily'] = [];
    for (let i = 13; i >= 0; i--) {
      const date = new Date(Date.now() - i * 86_400_000).toLocaleDateString('en-CA', {
        timeZone: 'America/Lima',
      });
      const row = byDay.get(date);
      series.push({
        date,
        orders: Number(row?.orders ?? 0n),
        grossMinor: (row?.gross ?? 0n).toString(),
      });
    }
    return {
      periodDays: PERIOD,
      paidOrders: Number(totals[0]?.orders ?? 0n),
      grossMinor: gross.toString(),
      refundedMinor: refunded.toString(),
      commissionMinor: fee.toString(),
      expectedNetMinor: (gross - refunded - fee).toString(),
      daily: series,
    };
  }

  /** Conteos reales de catálogo e inventario del comercio activo (una sola consulta agregada). */
  private async catalogCounts(merchantId: string) {
    const threshold = (
      await this.prisma.merchant.findUniqueOrThrow({
        where: { id: merchantId },
        select: { lowStockThreshold: true },
      })
    ).lowStockThreshold;
    const [byStatus, stock] = await Promise.all([
      this.prisma.listing.groupBy({
        by: ['status'],
        where: { merchantId },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<{ with_stock: number; critical: number }[]>(Prisma.sql`
        SELECT
          COUNT(*) FILTER (WHERE s.available > 0)::int AS with_stock,
          COUNT(*) FILTER (WHERE l.status IN ('ACTIVE', 'PAUSED') AND s.available <= ${threshold})::int AS critical
        FROM "Listing" l
        LEFT JOIN LATERAL (
          SELECT COALESCE(SUM(b."onHand" - b.reserved), 0)::int AS available
          FROM "InventoryBalance" b JOIN "Warehouse" w ON w.id = b."warehouseId" AND w."isActive"
          WHERE b."listingId" = l.id
        ) s ON true
        WHERE l."merchantId" = ${merchantId}::uuid`),
    ]);
    const n = (status: string) => byStatus.find((g) => g.status === status)?._count._all ?? 0;
    return {
      listings: byStatus.reduce((sum, g) => sum + g._count._all, 0),
      active: n('ACTIVE'),
      pending: n('PENDING_REVIEW'),
      drafts: n('DRAFT') + n('REJECTED'),
      withStock: stock[0]?.with_stock ?? 0,
      critical: stock[0]?.critical ?? 0,
    };
  }

  async team(ctx: MerchantContext) {
    const members = await this.prisma.merchantMember.findMany({
      where: { merchantId: ctx.merchantId },
      include: { user: { select: { id: true, displayName: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return members.map((m) => ({
      userId: m.user.id,
      name: m.user.displayName,
      email: m.user.email,
      role: m.role,
      status: m.status,
      permissions: [...MERCHANT_ROLE_PERMISSIONS[m.role]],
    }));
  }
}
