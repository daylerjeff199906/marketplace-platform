import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  canTransitionListing,
  type ListingDto,
  type ListingStatus,
  type Paginated,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, conflict, forbidden, notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { paginated } from '../../shared/http/pagination.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import {
  EMPTY_STOCK,
  listingInclude,
  stockByListing,
  toListingDto,
  type ListingRow,
} from './catalog.mappers.js';
import { assertMerchantApproved } from './catalog-common.js';

/** Ofertas (Listing) del comercio activo. Toda consulta y mutación filtra por `ctx.merchantId` (IDOR). */
@Injectable()
export class ListingsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async loadOwn(ctx: MerchantContext, id: string): Promise<ListingRow> {
    const row = await this.prisma.listing.findFirst({
      where: { id, merchantId: ctx.merchantId },
      include: listingInclude,
    });
    // 404 (no 403) para ofertas de otro comercio: no se revela su existencia.
    if (!row) throw notFound('Oferta no encontrada');
    return row;
  }

  private async toDto(row: ListingRow, ctx: MerchantContext): Promise<ListingDto> {
    const stock = (await stockByListing(this.prisma, [row.id])).get(row.id) ?? EMPTY_STOCK;
    return toListingDto(row, stock, ctx.merchantId, this.config.SALES_MODE === 'online');
  }

  async get(ctx: MerchantContext, id: string): Promise<ListingDto> {
    return this.toDto(await this.loadOwn(ctx, id), ctx);
  }

  async list(
    ctx: MerchantContext,
    query: { page: number; pageSize: number; status?: string | undefined; q?: string | undefined },
  ): Promise<Paginated<ListingDto>> {
    const where: Prisma.ListingWhereInput = {
      merchantId: ctx.merchantId,
      ...(query.status ? { status: query.status as ListingStatus } : {}),
      ...(query.q
        ? {
            OR: [
              { sellerSku: { contains: query.q, mode: 'insensitive' } },
              { variant: { product: { name: { contains: query.q, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.listing.count({ where }),
      this.prisma.listing.findMany({
        where,
        include: listingInclude,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    const stock = await stockByListing(
      this.prisma,
      rows.map((r) => r.id),
    );
    return paginated(
      rows.map((r) =>
        toListingDto(
          r,
          stock.get(r.id) ?? EMPTY_STOCK,
          ctx.merchantId,
          this.config.SALES_MODE === 'online',
        ),
      ),
      query.page,
      query.pageSize,
      total,
    );
  }

  async create(
    auth: AuthContext,
    ctx: MerchantContext,
    input: { variantId: string; sellerSku: string; priceMinor: string },
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<ListingDto> {
    assertMerchantApproved(ctx);
    if (idempotencyKey) {
      const existing = await this.prisma.listing.findUnique({
        where: { merchantId_idempotencyKey: { merchantId: ctx.merchantId, idempotencyKey } },
        include: listingInclude,
      });
      if (existing) return this.toDto(existing, ctx);
    }
    // La variante debe ser de una ficha propia (no archivada) o de una ficha APROBADA de cualquier comercio.
    const variant = await this.prisma.productVariant.findFirst({
      where: {
        id: input.variantId,
        isActive: true,
        product: {
          OR: [
            { ownerMerchantId: ctx.merchantId, status: { not: 'ARCHIVED' } },
            { status: 'APPROVED' },
          ],
        },
      },
      select: { id: true },
    });
    if (!variant) throw notFound('Variante no encontrada');

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const created = await tx.listing.create({
          data: {
            merchantId: ctx.merchantId,
            variantId: input.variantId,
            sellerSku: input.sellerSku,
            priceMinor: BigInt(input.priceMinor),
            idempotencyKey: idempotencyKey ?? null,
          },
        });
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: ctx.merchantId,
            action: 'listing.create',
            resourceType: 'Listing',
            resourceId: created.id,
            metadata: { sellerSku: created.sellerSku, priceMinor: input.priceMinor },
            meta,
          },
          tx,
        );
        return created.id;
      });
      return this.get(ctx, id);
    } catch (e) {
      throw this.translateUnique(e) ?? e;
    }
  }

  private translateUnique(e: unknown): AppError | null {
    if (isUniqueViolation(e, 'sellerSku')) {
      return conflict('Ya tienes una oferta con ese SKU', ErrorCode.SKU_TAKEN);
    }
    if (isUniqueViolation(e, 'variantId')) {
      return conflict('Ya tienes una oferta para esta variante', ErrorCode.CONFLICT);
    }
    return null;
  }

  async update(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    input: { sellerSku?: string; priceMinor?: string; version: number },
    meta: RequestMeta,
  ): Promise<ListingDto> {
    assertMerchantApproved(ctx);
    const current = await this.loadOwn(ctx, id);
    if (input.sellerSku && input.sellerSku !== current.sellerSku) {
      if (current.status !== 'DRAFT' && current.status !== 'REJECTED') {
        throw conflict(
          'El SKU solo puede cambiarse mientras la oferta es un borrador o fue rechazada.',
          ErrorCode.INVALID_STATE,
        );
      }
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        const res = await tx.listing.updateMany({
          where: { id, merchantId: ctx.merchantId, version: input.version },
          data: {
            ...(input.sellerSku ? { sellerSku: input.sellerSku } : {}),
            ...(input.priceMinor ? { priceMinor: BigInt(input.priceMinor) } : {}),
            version: { increment: 1 },
          },
        });
        if (res.count !== 1) {
          throw new AppError(
            ErrorCode.VERSION_CONFLICT,
            'La oferta fue modificada por otra persona. Recarga para ver la versión actual.',
            409,
          );
        }
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: ctx.merchantId,
            action: 'listing.update',
            resourceType: 'Listing',
            resourceId: id,
            // El cambio de precio no altera pedidos ya confirmados (snapshots, docs/02).
            metadata: {
              fields: Object.keys(input).filter((k) => k !== 'version'),
              ...(input.priceMinor
                ? { fromPriceMinor: current.priceMinor.toString(), toPriceMinor: input.priceMinor }
                : {}),
            },
            meta,
          },
          tx,
        );
      });
    } catch (e) {
      throw this.translateUnique(e) ?? e;
    }
    return this.get(ctx, id);
  }

  /** Transición con concurrencia optimista (UPDATE condicional sobre el estado de origen). */
  private async transition(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    to: ListingStatus,
    meta: RequestMeta,
    data: Prisma.ListingUpdateManyMutationInput,
    action: string,
  ): Promise<ListingDto> {
    const current = await this.loadOwn(ctx, id);
    if (current.status === to) return this.toDto(current, ctx); // idempotente
    if (!canTransitionListing(current.status, to)) {
      throw conflict(
        'No se puede realizar esta acción en el estado actual de la oferta.',
        ErrorCode.INVALID_STATE,
        {
          from: current.status,
          to,
        },
      );
    }
    const res = await this.prisma.listing.updateMany({
      where: { id, merchantId: ctx.merchantId, status: current.status },
      data,
    });
    if (res.count === 1) {
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action,
        resourceType: 'Listing',
        resourceId: id,
        metadata: { from: current.status, to },
        meta,
      });
    }
    return this.get(ctx, id);
  }

  /** DRAFT/REJECTED -> PENDING_REVIEW. La ficha debe estar aprobada o en revisión (y ser propia). */
  async submit(auth: AuthContext, ctx: MerchantContext, id: string, meta: RequestMeta) {
    assertMerchantApproved(ctx);
    const current = await this.loadOwn(ctx, id);
    const product = current.variant.product;
    const ownDraftOk =
      product.ownerMerchantId === ctx.merchantId && product.status === 'PENDING_REVIEW';
    if (current.status !== 'PENDING_REVIEW' && product.status !== 'APPROVED' && !ownDraftOk) {
      throw conflict(
        'Primero envía la ficha del producto a moderación: la oferta se revisa cuando la ficha está aprobada o en revisión.',
        ErrorCode.INVALID_STATE,
      );
    }
    // Moderación desactivada: la oferta se publica al enviarla (la ficha ya debe estar publicada).
    if (this.config.CATALOG_MODERATION === 'off' && product.status === 'APPROVED') {
      if (current.status === 'ACTIVE') return this.toDto(current, ctx); // idempotente
      if (
        current.status !== 'DRAFT' &&
        current.status !== 'REJECTED' &&
        current.status !== 'PENDING_REVIEW'
      ) {
        throw conflict(
          'No se puede realizar esta acción en el estado actual de la oferta.',
          ErrorCode.INVALID_STATE,
          { from: current.status, to: 'ACTIVE' },
        );
      }
      const res = await this.prisma.listing.updateMany({
        where: { id, merchantId: ctx.merchantId, status: current.status },
        data: {
          status: 'ACTIVE',
          statusReason: null,
          submittedAt: new Date(),
          moderatedAt: new Date(),
        },
      });
      if (res.count === 1) {
        await this.audit.record({
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'listing.submit',
          resourceType: 'Listing',
          resourceId: id,
          metadata: { from: current.status, to: 'ACTIVE', autoPublished: true },
          meta,
        });
      }
      return this.get(ctx, id);
    }
    return this.transition(
      auth,
      ctx,
      id,
      'PENDING_REVIEW',
      meta,
      {
        status: 'PENDING_REVIEW',
        statusReason: null,
        submittedAt: new Date(),
      },
      'listing.submit',
    );
  }

  /** El vendedor pausa su oferta (también estando suspendido: es una acción operativa que reduce exposición). */
  async pause(auth: AuthContext, ctx: MerchantContext, id: string, meta: RequestMeta) {
    return this.transition(
      auth,
      ctx,
      id,
      'PAUSED',
      meta,
      {
        status: 'PAUSED',
        pausedByAdmin: false,
      },
      'listing.pause',
    );
  }

  async resume(auth: AuthContext, ctx: MerchantContext, id: string, meta: RequestMeta) {
    assertMerchantApproved(ctx);
    const current = await this.loadOwn(ctx, id);
    if (current.pausedByAdmin) {
      throw forbidden('Un administrador pausó esta oferta. Contacta a soporte para reactivarla.');
    }
    return this.transition(auth, ctx, id, 'ACTIVE', meta, { status: 'ACTIVE' }, 'listing.resume');
  }
}
