import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  MerchantStatus,
  OPERATIONS_LIMITS,
  PlatformPermission,
  canTransition,
  platformRoleHas,
  type AdminDashboardDto,
  type AdminMerchantDetailDto,
  type AdminMerchantRowDto,
  type AuditLogDto,
  type Paginated,
  type PlatformRole,
} from '@marketplace/contracts';
import { maskIdentityDoc, maskRuc } from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { notFound } from '../../shared/http/app-error.js';
import { paginated } from '../../shared/http/pagination.js';

export interface AdminListQuery {
  page: number;
  pageSize: number;
  status?: MerchantStatus | undefined;
  verification?: 'UNVERIFIED' | 'IDENTITY_VERIFIED' | 'BUSINESS_VERIFIED' | undefined;
  payments?: 'yes' | 'no' | undefined;
  from?: string | undefined;
  to?: string | undefined;
  type?: 'PLATFORM' | 'THIRD_PARTY' | undefined;
  q?: string | undefined;
}

const rowInclude = {
  members: {
    where: { role: 'OWNER', status: 'ACTIVE' },
    include: { user: { select: { displayName: true, email: true } } },
    take: 1,
  },
  taxProfiles: { orderBy: { createdAt: 'desc' }, take: 1, select: { ruc: true } },
} satisfies Prisma.MerchantInclude;

@Injectable()
export class AdminMerchantsService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  private toRow(m: Prisma.MerchantGetPayload<{ include: typeof rowInclude }>): AdminMerchantRowDto {
    const owner = m.members[0];
    const ruc = m.taxProfiles[0]?.ruc;
    return {
      id: m.id,
      sellerKind: m.sellerKind,
      verificationLevel: m.verificationLevel,
      identityDocStatus: m.identityDocStatus,
      name: m.name,
      slug: m.slug,
      type: m.type,
      status: m.status,
      ownerName: owner?.user.displayName ?? null,
      ownerEmail: owner?.user.email ?? null,
      // El RUC completo solo se expone en el detalle y con permiso; la tabla muestra versión enmascarada.
      rucMasked: ruc ? maskRuc(ruc) : null,
      createdAt: m.createdAt.toISOString(),
      submittedAt: m.submittedAt?.toISOString() ?? null,
    };
  }

  async list(
    query: AdminListQuery,
    role: PlatformRole | null,
    options: { applicationsQueue?: boolean } = {},
  ): Promise<Paginated<AdminMerchantRowDto>> {
    const sensitive = platformRoleHas(role, PlatformPermission.MERCHANTS_READ_SENSITIVE);
    const q = query.q?.trim();
    const where: Prisma.MerchantWhereInput = {
      ...(options.applicationsQueue ? { status: { in: ['IN_REVIEW', 'NEEDS_INFO'] } } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.verification ? { verificationLevel: query.verification } : {}),
      ...(query.payments === 'yes'
        ? { providerConnections: { some: { status: 'CONNECTED' as const } } }
        : query.payments === 'no'
          ? { providerConnections: { none: { status: 'CONNECTED' as const } } }
          : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              // Hora de Lima (UTC−5): el día completo.
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00-05:00`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999-05:00`) } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { slug: { contains: q.toLowerCase() } },
              {
                members: {
                  some: { role: 'OWNER', user: { emailNormalized: { contains: q.toLowerCase() } } },
                },
              },
              // Buscar por RUC equivale a leerlo: solo con permiso sensible.
              ...(sensitive ? [{ taxProfiles: { some: { ruc: { startsWith: q } } } }] : []),
            ],
          }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.merchant.count({ where }),
      this.prisma.merchant.findMany({
        where,
        include: rowInclude,
        orderBy: options.applicationsQueue ? [{ submittedAt: 'asc' }] : [{ createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((r) => this.toRow(r)),
      query.page,
      query.pageSize,
      total,
    );
  }

  async detail(id: string, role: PlatformRole | null): Promise<AdminMerchantDetailDto> {
    const m = await this.prisma.merchant.findUnique({
      where: { id },
      include: {
        members: {
          include: {
            user: { select: { id: true, displayName: true, email: true, hasPassword: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
        taxProfiles: { orderBy: { createdAt: 'desc' }, take: 1 },
        addresses: { where: { kind: 'STORE' }, take: 1 },
        statusEvents: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { actor: { select: { displayName: true } } },
        },
      },
    });
    if (!m) throw notFound('Comercio no encontrado');
    const sensitive = platformRoleHas(role, PlatformPermission.MERCHANTS_READ_SENSITIVE);
    const owner = m.members.find((x) => x.role === 'OWNER');
    const tax = m.taxProfiles[0];
    const address = m.addresses[0];
    const sameDoc =
      m.identityDocType && m.identityDocNumber
        ? await this.prisma.merchant.count({
            where: {
              id: { not: m.id },
              identityDocType: m.identityDocType,
              identityDocNumber: m.identityDocNumber,
            },
          })
        : 0;
    return {
      id: m.id,
      sellerKind: m.sellerKind,
      verificationLevel: m.verificationLevel,
      identityDocStatus: m.identityDocStatus,
      identityDoc:
        m.identityDocType && m.identityDocNumber
          ? {
              type: m.identityDocType,
              number: sensitive ? m.identityDocNumber : null,
              numberMasked: maskIdentityDoc(m.identityDocNumber),
              status: m.identityDocStatus,
              reviewNote: m.identityReviewNote,
              otherMerchantsWithSameDoc: sameDoc,
            }
          : null,
      name: m.name,
      slug: m.slug,
      type: m.type,
      status: m.status,
      ownerName: owner?.user.displayName ?? null,
      ownerEmail: owner?.user.email ?? null,
      rucMasked: tax ? maskRuc(tax.ruc) : null,
      createdAt: m.createdAt.toISOString(),
      submittedAt: m.submittedAt?.toISOString() ?? null,
      description: m.description,
      statusReason: m.statusReason,
      contactEmail: m.contactEmail,
      contactPhone: m.contactPhone,
      ruc: sensitive && tax ? tax.ruc : null,
      legalName: sensitive && tax ? tax.legalName : null,
      address:
        address && sensitive
          ? {
              ubigeo: address.ubigeo,
              addressLine: address.addressLine,
              reference: address.reference,
            }
          : null,
      taxStatus: tax?.status ?? null,
      ownerActivated: owner ? owner.user.hasPassword : null,
      members: m.members.map((x) => ({
        userId: x.user.id,
        name: x.user.displayName,
        email: x.user.email,
        role: x.role,
        status: x.status,
      })),
      timeline: m.statusEvents.map((e) => ({
        id: e.id,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        reason: e.reason,
        actorName: e.actor?.displayName ?? null,
        createdAt: e.createdAt.toISOString(),
      })),
      availableActions: this.availableActions(m.status, m.type, role),
    };
  }

  availableActions(status: MerchantStatus, type: string, role: PlatformRole | null): string[] {
    if (type === 'PLATFORM') return [];
    const actions: string[] = [];
    const canReview = platformRoleHas(role, PlatformPermission.MERCHANTS_REVIEW);
    const canSuspend = platformRoleHas(role, PlatformPermission.MERCHANTS_SUSPEND);
    if (canReview) {
      for (const a of ['approve', 'request_changes', 'reject'] as const) {
        if (canTransition(status, a)) actions.push(a);
      }
    }
    if (canSuspend) {
      for (const a of ['suspend', 'reactivate'] as const) {
        if (canTransition(status, a)) actions.push(a);
      }
    }
    return actions;
  }

  async dashboard(): Promise<AdminDashboardDto> {
    const grouped = await this.prisma.merchant.groupBy({
      by: ['status', 'type'],
      _count: { _all: true },
    });
    const merchantsByStatus = Object.fromEntries(
      Object.values(MerchantStatus).map((s) => [s, 0]),
    ) as Record<MerchantStatus, number>;
    let total = 0;
    let thirdParty = 0;
    for (const g of grouped) {
      merchantsByStatus[g.status] += g._count._all;
      total += g._count._all;
      if (g.type === 'THIRD_PARTY') thirdParty += g._count._all;
    }
    const dispatchCutoff = new Date(Date.now() - OPERATIONS_LIMITS.dispatchSlaDays * 86_400_000);
    const [
      pendingProducts,
      pendingListings,
      activeListings,
      approvedProducts,
      openCases,
      openReturns,
      invoicesAttention,
      delayedOrders,
      changesPending,
    ] = await Promise.all([
      this.prisma.product.count({ where: { status: 'PENDING_REVIEW' } }),
      this.prisma.listing.count({ where: { status: 'PENDING_REVIEW' } }),
      this.prisma.listing.count({ where: { status: 'ACTIVE' } }),
      this.prisma.product.count({ where: { status: 'APPROVED' } }),
      this.prisma.reconciliationCase.count({ where: { status: 'OPEN' } }),
      this.prisma.return.count({
        where: { status: { in: ['REQUESTED', 'APPROVED', 'RECEIVED'] } },
      }),
      this.prisma.invoice.count({
        where: {
          OR: [
            { status: 'REJECTED' },
            { status: { in: ['PENDING', 'ISSUING'] }, lastError: { not: null } },
          ],
        },
      }),
      this.prisma.sellerOrder.count({
        where: {
          status: { in: ['PAID', 'PREPARING'] },
          history: { some: { toStatus: 'PAID', createdAt: { lt: dispatchCutoff } } },
        },
      }),
      this.prisma.merchantChangeRequest.count({ where: { status: 'PENDING' } }),
    ]);
    return {
      alerts: [
        {
          key: 'reconciliation_open',
          label: 'Casos de conciliación de pagos abiertos',
          count: openCases,
          href: '/payments/reconciliation',
        },
        {
          key: 'returns_open',
          label: 'Devoluciones abiertas',
          count: openReturns,
          href: '/returns',
        },
        {
          key: 'invoices_attention',
          label: 'Comprobantes rechazados o con error',
          count: invoicesAttention,
          href: '/billing/invoices',
        },
        {
          key: 'shipments_delayed',
          label: 'Pedidos pagados con retraso de despacho',
          count: delayedOrders,
          href: '/shipments?delayed=true',
        },
        {
          key: 'products_pending',
          label: 'Fichas de producto por moderar',
          count: pendingProducts,
          href: '/catalog/products?status=PENDING_REVIEW',
        },
        {
          key: 'listings_pending',
          label: 'Ofertas por moderar',
          count: pendingListings,
          href: '/catalog/listings/moderation',
        },
        {
          key: 'merchant_changes_pending',
          label: 'Cambios de RUC o titular por revisar',
          count: changesPending,
          href: '/merchants/changes',
        },
        {
          key: 'applications_pending',
          label: 'Solicitudes de comercios por revisar',
          count: merchantsByStatus.IN_REVIEW,
          href: '/merchants/applications',
        },
        {
          key: 'needs_info',
          label: 'Comercios con observaciones pendientes',
          count: merchantsByStatus.NEEDS_INFO,
          href: '/merchants?status=NEEDS_INFO',
        },
        {
          key: 'suspended',
          label: 'Comercios suspendidos',
          count: merchantsByStatus.SUSPENDED,
          href: '/merchants?status=SUSPENDED',
        },
      ],
      merchantsByStatus,
      totals: { merchants: total, thirdParty },
      catalog: { pendingProducts, pendingListings, activeListings, approvedProducts },
      // Estos indicadores dependen de módulos de fases posteriores: se declaran, no se inventan.
      pendingMetrics: ['GMV confirmado', 'Ventas propias vs terceros'],
      generatedAt: new Date().toISOString(),
    };
  }

  async auditLog(query: {
    page: number;
    pageSize: number;
    action?: string | undefined;
    resourceType?: string | undefined;
    merchantId?: string | undefined;
  }): Promise<Paginated<AuditLogDto>> {
    const where: Prisma.AuditLogWhereInput = {
      ...(query.action ? { action: { startsWith: query.action } } : {}),
      ...(query.resourceType ? { resourceType: query.resourceType } : {}),
      ...(query.merchantId ? { merchantId: query.merchantId } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        include: { actor: { select: { displayName: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((r) => ({
        id: r.id,
        action: r.action,
        resourceType: r.resourceType,
        resourceId: r.resourceId,
        actorName: r.actor?.displayName ?? null,
        merchantId: r.merchantId,
        requestId: r.requestId,
        metadata: r.metadata,
        createdAt: r.createdAt.toISOString(),
      })),
      query.page,
      query.pageSize,
      total,
    );
  }
}
