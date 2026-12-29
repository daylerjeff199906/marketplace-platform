import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  canTransitionProduct,
  type AdminListingRowDto,
  type AdminProductDetailDto,
  type AdminProductRowDto,
  type ListingStatus,
  type Paginated,
  type ProductStatus,
} from '@marketplace/contracts';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { conflict, notFound, validationFailed } from '../../shared/http/app-error.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { paginated } from '../../shared/http/pagination.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import {
  EMPTY_STOCK,
  attributesOf,
  listingBlockers,
  listingInclude,
  productInclude,
  stockByListing,
  toProductDto,
  type ListingRow,
} from './catalog.mappers.js';
import { likeEscape, searchTerms } from './visibility.js';

export type ProductModerationAction = 'approve' | 'reject' | 'archive';
export type ListingModerationAction = 'approve' | 'reject' | 'pause' | 'resume';

const needsReason = new Set(['reject', 'archive', 'pause']);

function requireReason(action: string, reason: string | undefined): string | undefined {
  const trimmed = reason?.trim();
  if (needsReason.has(action) && (!trimmed || trimmed.length < 5)) {
    throw validationFailed('Debes indicar un motivo (mínimo 5 caracteres)', {
      fields: { reason: ['Obligatorio'] },
    });
  }
  return trimmed || undefined;
}

function toAdminListingRow(
  l: ListingRow,
  available: number,
  requireStock: boolean,
): AdminListingRowDto {
  const stock = { ...EMPTY_STOCK, available, onHand: available };
  return {
    id: l.id,
    sellerSku: l.sellerSku,
    priceMinor: l.priceMinor.toString(),
    status: l.status,
    statusReason: l.statusReason,
    pausedByAdmin: l.pausedByAdmin,
    product: {
      id: l.variant.product.id,
      name: l.variant.product.name,
      status: l.variant.product.status,
    },
    variantAttributes: attributesOf(l.variant.attributes),
    merchant: l.merchant,
    available,
    imagesCount: l.variant.product.media.length,
    coverMediaId: l.variant.product.media[0]?.id ?? null,
    blockers: listingBlockers(l, stock, requireStock),
    submittedAt: l.submittedAt?.toISOString() ?? null,
    createdAt: l.createdAt.toISOString(),
  };
}

/** Moderación y administración del catálogo desde el backoffice. Cada acción queda auditada. */
@Injectable()
export class ModerationService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get requireStock(): boolean {
    return this.config.SALES_MODE === 'online';
  }

  /* ---------------- Fichas de producto ---------------- */

  async listProducts(query: {
    page: number;
    pageSize: number;
    status?: string | undefined;
    q?: string | undefined;
    categoryId?: string | undefined;
  }): Promise<Paginated<AdminProductRowDto>> {
    const terms = searchTerms(query.q);
    const where: Prisma.ProductWhereInput = {
      ...(query.status ? { status: query.status as ProductStatus } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(terms.length
        ? {
            AND: terms.map((t) => ({
              OR: [
                { name: { contains: likeEscape(t), mode: 'insensitive' as const } },
                { owner: { name: { contains: likeEscape(t), mode: 'insensitive' as const } } },
                {
                  variants: {
                    some: {
                      OR: [
                        { gtin: { equals: t } },
                        {
                          listings: {
                            some: { sellerSku: { contains: t, mode: 'insensitive' as const } },
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            })),
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        include: {
          owner: { select: { name: true } },
          category: { select: { name: true } },
          brand: { select: { name: true } },
          _count: { select: { variants: true } },
          variants: { select: { _count: { select: { listings: true } } } },
          media: { where: { deletedAt: null }, select: { id: true } },
        },
        // La cola de moderación va primero por antigüedad del envío.
        orderBy: query.status === 'PENDING_REVIEW' ? { submittedAt: 'asc' } : { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((p) => ({
        id: p.id,
        name: p.name,
        ownerMerchantName: p.owner.name,
        ownerMerchantId: p.ownerMerchantId,
        category: p.category.name,
        brand: p.brand?.name ?? null,
        status: p.status,
        variantsCount: p._count.variants,
        listingsCount: p.variants.reduce((s, v) => s + v._count.listings, 0),
        imagesCount: p.media.length,
        createdAt: p.createdAt.toISOString(),
        submittedAt: p.submittedAt?.toISOString() ?? null,
      })),
      query.page,
      query.pageSize,
      total,
    );
  }

  private availableActions(status: ProductStatus): string[] {
    const actions: string[] = [];
    if (canTransitionProduct(status, 'APPROVED')) actions.push('approve');
    if (canTransitionProduct(status, 'REJECTED')) actions.push('reject');
    if (canTransitionProduct(status, 'ARCHIVED')) actions.push('archive');
    return actions;
  }

  async productDetail(id: string): Promise<AdminProductDetailDto> {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: productInclude,
    });
    if (!product) throw notFound('Producto no encontrado');
    const listings = await this.prisma.listing.findMany({
      where: { variant: { productId: id } },
      include: listingInclude,
      orderBy: { createdAt: 'desc' },
    });
    const stock = await stockByListing(
      this.prisma,
      listings.map((l) => l.id),
    );
    return {
      ...toProductDto(product, null),
      listings: listings.map((l) =>
        toAdminListingRow(l, stock.get(l.id)?.available ?? 0, this.requireStock),
      ),
      availableActions: this.availableActions(product.status),
    };
  }

  async moderateProduct(
    auth: AuthContext,
    id: string,
    action: ProductModerationAction,
    reason: string | undefined,
    meta: RequestMeta,
  ): Promise<AdminProductDetailDto> {
    const trimmed = requireReason(action, reason);
    const target: ProductStatus =
      action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'ARCHIVED';

    await this.prisma.$transaction(async (tx) => {
      const current = await tx.product.findUnique({
        where: { id },
        include: { media: { where: { deletedAt: null }, select: { id: true } }, variants: true },
      });
      if (!current) throw notFound('Producto no encontrado');
      if (current.status === target) return; // idempotente
      if (!canTransitionProduct(current.status, target)) {
        throw conflict(
          'No se puede aplicar esta acción desde el estado actual de la ficha.',
          ErrorCode.INVALID_STATE,
          { from: current.status, to: target },
        );
      }
      if (action === 'approve') {
        const missing: string[] = [];
        if (current.media.length === 0) missing.push('imágenes');
        if (!current.variants.some((v) => v.isActive)) missing.push('variantes');
        if (missing.length) {
          throw conflict(
            `La ficha no puede aprobarse: faltan ${missing.join(' y ')}.`,
            ErrorCode.INVALID_STATE,
          );
        }
      }
      const res = await tx.product.updateMany({
        where: { id, status: current.status },
        data: {
          status: target,
          statusReason: action === 'approve' ? null : (trimmed ?? null),
          moderatedAt: new Date(),
          moderatedById: auth.user.id,
        },
      });
      if (res.count !== 1) {
        throw conflict('La ficha fue modificada por otra persona. Recarga e intenta de nuevo.');
      }
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: current.ownerMerchantId,
          action: `product.${action}`,
          resourceType: 'Product',
          resourceId: id,
          metadata: { from: current.status, to: target, ...(trimmed ? { reason: trimmed } : {}) },
          meta,
        },
        tx,
      );
      if (action !== 'archive') {
        await this.outbox.enqueue(
          {
            eventType: action === 'approve' ? 'ProductApproved' : 'ProductRejected',
            aggregateType: 'Product',
            aggregateId: id,
            payload: {
              merchantId: current.ownerMerchantId,
              productName: current.name,
              ...(trimmed ? { reason: trimmed } : {}),
            },
            correlationId: meta.requestId,
            dedupeKey: `product-moderation:${id}:${current.version}:${target}:${current.submittedAt?.getTime() ?? 0}`,
          },
          tx,
        );
      }
    });
    return this.productDetail(id);
  }

  /** Edición administrativa de contenido (CATALOG_MANAGE): no cambia el estado de moderación. */
  async editProduct(
    auth: AuthContext,
    id: string,
    input: { name?: string; description?: string; categoryId?: string; brandId?: string | null },
    meta: RequestMeta,
  ): Promise<AdminProductDetailDto> {
    const current = await this.prisma.product.findUnique({ where: { id } });
    if (!current) throw notFound('Producto no encontrado');
    if (current.status === 'ARCHIVED')
      throw conflict('La ficha está archivada.', ErrorCode.INVALID_STATE);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.product.update({
          where: { id },
          data: { ...input, version: { increment: 1 } },
        });
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: current.ownerMerchantId,
            action: 'product.admin_edit',
            resourceType: 'Product',
            resourceId: id,
            metadata: { fields: Object.keys(input) },
            meta,
          },
          tx,
        );
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2003') {
        throw validationFailed('Categoría o marca no válida');
      }
      throw e;
    }
    return this.productDetail(id);
  }

  async mediaForAdmin(mediaId: string) {
    const media = await this.prisma.mediaAsset.findFirst({
      where: { id: mediaId, deletedAt: null },
    });
    if (!media) throw notFound('Imagen no encontrada');
    return media;
  }

  /* ---------------- Ofertas ---------------- */

  async listListings(query: {
    page: number;
    pageSize: number;
    status?: string | undefined;
    q?: string | undefined;
    merchantId?: string | undefined;
  }): Promise<Paginated<AdminListingRowDto>> {
    const terms = searchTerms(query.q);
    const where: Prisma.ListingWhereInput = {
      ...(query.status ? { status: query.status as ListingStatus } : {}),
      ...(query.merchantId ? { merchantId: query.merchantId } : {}),
      ...(terms.length
        ? {
            AND: terms.map((t) => ({
              OR: [
                { sellerSku: { contains: likeEscape(t), mode: 'insensitive' as const } },
                { merchant: { name: { contains: likeEscape(t), mode: 'insensitive' as const } } },
                {
                  variant: {
                    product: { name: { contains: likeEscape(t), mode: 'insensitive' as const } },
                  },
                },
              ],
            })),
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.listing.count({ where }),
      this.prisma.listing.findMany({
        where,
        include: listingInclude,
        orderBy: query.status === 'PENDING_REVIEW' ? { submittedAt: 'asc' } : { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    const stock = await stockByListing(
      this.prisma,
      rows.map((r) => r.id),
    );
    return paginated(
      rows.map((l) => toAdminListingRow(l, stock.get(l.id)?.available ?? 0, this.requireStock)),
      query.page,
      query.pageSize,
      total,
    );
  }

  async moderateListing(
    auth: AuthContext,
    id: string,
    action: ListingModerationAction,
    reason: string | undefined,
    meta: RequestMeta,
  ): Promise<AdminListingRowDto> {
    const trimmed = requireReason(action, reason);
    const from: ListingStatus[] =
      action === 'approve' || action === 'reject'
        ? ['PENDING_REVIEW']
        : action === 'pause'
          ? ['ACTIVE']
          : ['PAUSED'];
    const to: ListingStatus =
      action === 'approve' || action === 'resume'
        ? 'ACTIVE'
        : action === 'reject'
          ? 'REJECTED'
          : 'PAUSED';

    await this.prisma
      .$transaction(async (tx) => {
        const current = await tx.listing.findUnique({ where: { id }, include: listingInclude });
        if (!current) throw notFound('Oferta no encontrada');
        if (current.status === to) return; // idempotente
        if (!from.includes(current.status)) {
          throw conflict(
            'No se puede aplicar esta acción desde el estado actual de la oferta.',
            ErrorCode.INVALID_STATE,
            { from: current.status, to },
          );
        }
        if (to === 'ACTIVE') {
          if (current.merchant.status !== 'APPROVED') {
            throw conflict('El comercio no está aprobado.', ErrorCode.MERCHANT_NOT_APPROVED);
          }
          if (current.variant.product.status !== 'APPROVED') {
            throw conflict(
              'La ficha del producto aún no está aprobada: apruébala primero.',
              ErrorCode.INVALID_STATE,
            );
          }
        }
        const res = await tx.listing.updateMany({
          where: { id, status: current.status },
          data: {
            status: to,
            statusReason: action === 'approve' || action === 'resume' ? null : (trimmed ?? null),
            pausedByAdmin:
              action === 'pause' ? true : action === 'resume' ? false : current.pausedByAdmin,
            moderatedAt: new Date(),
            moderatedById: auth.user.id,
          },
        });
        if (res.count !== 1) {
          throw conflict('La oferta fue modificada por otra persona. Recarga e intenta de nuevo.');
        }
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: current.merchantId,
            action: `listing.${action}`,
            resourceType: 'Listing',
            resourceId: id,
            metadata: { from: current.status, to, ...(trimmed ? { reason: trimmed } : {}) },
            meta,
          },
          tx,
        );
        if (action === 'approve' || action === 'reject' || action === 'pause') {
          await this.outbox.enqueue(
            {
              eventType:
                action === 'approve'
                  ? 'ListingApproved'
                  : action === 'reject'
                    ? 'ListingRejected'
                    : 'ListingPausedByAdmin',
              aggregateType: 'Listing',
              aggregateId: id,
              payload: {
                merchantId: current.merchantId,
                sellerSku: current.sellerSku,
                productName: current.variant.product.name,
                ...(trimmed ? { reason: trimmed } : {}),
              },
              correlationId: meta.requestId,
              dedupeKey: `listing-moderation:${id}:${current.version}:${to}:${current.submittedAt?.getTime() ?? 0}:${current.moderatedAt?.getTime() ?? 0}`,
            },
            tx,
          );
        }
      })
      .catch((e: unknown) => {
        if (isUniqueViolation(e)) return;
        throw e;
      });

    const row = await this.prisma.listing.findUniqueOrThrow({
      where: { id },
      include: listingInclude,
    });
    const stock = await stockByListing(this.prisma, [id]);
    return toAdminListingRow(row, stock.get(id)?.available ?? 0, this.requireStock);
  }
}
