import { createHash, randomUUID } from 'node:crypto';
import { processImage } from './image-processing.js';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import type { Response } from 'express';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  CATALOG_LIMITS,
  ErrorCode,
  variantKeyOf,
  type MediaDto,
  type Paginated,
  type ProductDto,
  type ProductSearchItemDto,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { conflict, notFound, validationFailed, AppError } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { paginated } from '../../shared/http/pagination.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import { ObjectStorage } from '../../shared/storage/storage.module.js';
import { sniffImage } from '../../shared/storage/image-sniff.js';
import {
  attributesOf,
  productInclude,
  toMediaDto,
  toProductDto,
  type ProductRow,
} from './catalog.mappers.js';
import {
  assertMerchantApproved,
  statusAfterContentChange,
  uniqueProductSlug,
} from './catalog-common.js';
import { likeEscape, searchTerms } from './visibility.js';

export interface UploadedFile {
  buffer: Buffer;
  size: number;
}

/** Fichas de producto (globales) desde el panel del vendedor. Solo el comercio propietario edita su ficha. */
@Injectable()
export class ProductsService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly storage: ObjectStorage,
  ) {}

  /** Ficha del propio comercio; para otros comercios responde 404 (no revela existencia). */
  private async loadOwned(ctx: MerchantContext, id: string): Promise<ProductRow> {
    const row = await this.prisma.product.findFirst({
      where: { id, ownerMerchantId: ctx.merchantId },
      include: productInclude,
    });
    if (!row) throw notFound('Producto no encontrado');
    return row;
  }

  private async reload(id: string, ctx: MerchantContext): Promise<ProductDto> {
    const row = await this.prisma.product.findUniqueOrThrow({
      where: { id },
      include: productInclude,
    });
    return toProductDto(row, ctx.merchantId);
  }

  /** Propia (cualquier estado) o ajena APROBADA (para reutilizar la ficha al publicar una oferta). */
  async get(ctx: MerchantContext, id: string): Promise<ProductDto> {
    const row = await this.prisma.product.findFirst({
      where: { id, OR: [{ ownerMerchantId: ctx.merchantId }, { status: 'APPROVED' }] },
      include: productInclude,
    });
    if (!row) throw notFound('Producto no encontrado');
    return toProductDto(row, ctx.merchantId);
  }

  async listOwn(
    ctx: MerchantContext,
    query: { page: number; pageSize: number; status?: string | undefined; q?: string | undefined },
  ): Promise<Paginated<ProductDto>> {
    const where: Prisma.ProductWhereInput = {
      ownerMerchantId: ctx.merchantId,
      ...(query.status ? { status: query.status as ProductRow['status'] } : {}),
      ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        include: productInclude,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((r) => toProductDto(r, ctx.merchantId)),
      query.page,
      query.pageSize,
      total,
    );
  }

  /** Fichas aprobadas de cualquier comercio, para elegir una existente en lugar de duplicarla. */
  async searchApproved(q: string): Promise<ProductSearchItemDto[]> {
    const terms = searchTerms(q);
    if (terms.length === 0) return [];
    const rows = await this.prisma.product.findMany({
      where: {
        status: 'APPROVED',
        AND: terms.map((t) => ({
          OR: [
            { name: { contains: likeEscape(t), mode: 'insensitive' as const } },
            { brand: { name: { contains: likeEscape(t), mode: 'insensitive' as const } } },
          ],
        })),
      },
      include: productInclude,
      orderBy: { name: 'asc' },
      take: 10,
    });
    return rows.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      brand: p.brand?.name ?? null,
      category: p.category.name,
      variants: p.variants
        .filter((v) => v.isActive)
        .map((v) => ({ id: v.id, attributes: attributesOf(v.attributes) })),
      coverMediaId: p.media[0]?.id ?? null,
    }));
  }

  private async assertTaxonomy(categoryId: string, brandId: string | null | undefined) {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, isActive: true },
      select: { id: true },
    });
    if (!category)
      throw validationFailed('La categoría no existe o está inactiva', {
        fields: { categoryId: ['No válida'] },
      });
    if (brandId) {
      const brand = await this.prisma.brand.findFirst({
        where: { id: brandId, isActive: true },
        select: { id: true },
      });
      if (!brand)
        throw validationFailed('La marca no existe o está inactiva', {
          fields: { brandId: ['No válida'] },
        });
    }
  }

  async create(
    auth: AuthContext,
    ctx: MerchantContext,
    input: { name: string; description: string; categoryId: string; brandId: string | null },
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    if (idempotencyKey) {
      const existing = await this.prisma.product.findUnique({
        where: {
          ownerMerchantId_idempotencyKey: {
            ownerMerchantId: ctx.merchantId,
            idempotencyKey,
          },
        },
        include: productInclude,
      });
      if (existing) return toProductDto(existing, ctx.merchantId);
    }
    await this.assertTaxonomy(input.categoryId, input.brandId);

    for (let attempt = 0; attempt < 3; attempt++) {
      const slug = await uniqueProductSlug(this.prisma, input.name);
      try {
        const created = await this.prisma.$transaction(async (tx) => {
          const row = await tx.product.create({
            data: {
              ownerMerchantId: ctx.merchantId,
              categoryId: input.categoryId,
              brandId: input.brandId,
              name: input.name,
              slug,
              description: input.description,
              idempotencyKey: idempotencyKey ?? null,
            },
            include: productInclude,
          });
          await this.audit.record(
            {
              actorId: auth.user.id,
              merchantId: ctx.merchantId,
              action: 'product.create',
              resourceType: 'Product',
              resourceId: row.id,
              metadata: { name: row.name },
              meta,
            },
            tx,
          );
          return row;
        });
        return toProductDto(created, ctx.merchantId);
      } catch (e) {
        // Carrera por el slug o reintento concurrente con la misma Idempotency-Key.
        if (isUniqueViolation(e, 'idempotencyKey') && idempotencyKey) {
          const again = await this.prisma.product.findUnique({
            where: {
              ownerMerchantId_idempotencyKey: {
                ownerMerchantId: ctx.merchantId,
                idempotencyKey,
              },
            },
            include: productInclude,
          });
          if (again) return toProductDto(again, ctx.merchantId);
        }
        if (isUniqueViolation(e, 'slug')) continue;
        throw e;
      }
    }
    throw conflict('No se pudo generar un identificador único. Intenta de nuevo.');
  }

  /**
   * Duplica una ficha PROPIA como borrador: mismos datos y variantes (sin GTIN, que es único), sin imágenes ni ofertas.
   * Sirve de plantilla; el duplicado pasa por la moderación como cualquier ficha nueva.
   */
  async duplicate(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const source = await this.loadOwned(ctx, id);
    const copy = await this.create(
      auth,
      ctx,
      {
        name: `${source.name} (copia)`.slice(0, 120),
        description: source.description,
        categoryId: source.categoryId,
        brandId: source.brandId,
      },
      undefined,
      meta,
    );
    for (const v of source.variants.filter((x) => x.isActive)) {
      await this.prisma.productVariant.create({
        data: {
          productId: copy.id,
          variantKey: v.variantKey,
          attributes: v.attributes as object,
          gtin: null,
        },
      });
    }
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'product.duplicate',
      resourceType: 'Product',
      resourceId: copy.id,
      metadata: { sourceId: id },
      meta,
    });
    return this.reload(copy.id, ctx);
  }

  async update(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    input: {
      name?: string;
      description?: string;
      categoryId?: string;
      brandId?: string | null;
      version: number;
    },
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const current = await this.loadOwned(ctx, id);
    const effect = statusAfterContentChange(current.status, this.config.CATALOG_MODERATION);
    if (input.categoryId) await this.assertTaxonomy(input.categoryId, input.brandId);
    else if (input.brandId) await this.assertTaxonomy(current.categoryId, input.brandId);

    const { version, ...fields } = input;
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.product.updateMany({
        where: { id, ownerMerchantId: ctx.merchantId, version },
        data: {
          ...fields,
          version: { increment: 1 },
          status: effect.status,
          ...(effect.resubmit ? { submittedAt: new Date(), statusReason: null } : {}),
        },
      });
      if (res.count !== 1) {
        throw new AppError(
          ErrorCode.VERSION_CONFLICT,
          'La ficha fue modificada por otra persona. Recarga para ver la versión actual.',
          409,
        );
      }
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'product.update',
          resourceType: 'Product',
          resourceId: id,
          metadata: { fields: Object.keys(fields), resubmitted: effect.resubmit },
          meta,
        },
        tx,
      );
      return tx.product.findUniqueOrThrow({ where: { id }, include: productInclude });
    });
    return toProductDto(updated, ctx.merchantId);
  }

  /* ---------------- Variantes ---------------- */

  async addVariant(
    auth: AuthContext,
    ctx: MerchantContext,
    productId: string,
    input: {
      attributes: Record<string, string>;
      gtin: string | null;
      weightGrams?: number | null;
      lengthCm?: number | null;
      widthCm?: number | null;
      heightCm?: number | null;
    },
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const product = await this.loadOwned(ctx, productId);
    if (product.status === 'ARCHIVED') {
      throw conflict('La ficha está archivada.', ErrorCode.INVALID_STATE);
    }
    if (product.variants.length >= CATALOG_LIMITS.maxVariantsPerProduct) {
      throw validationFailed(
        `Máximo ${CATALOG_LIMITS.maxVariantsPerProduct} variantes por producto`,
      );
    }
    try {
      const variant = await this.prisma.productVariant.create({
        data: {
          productId,
          variantKey: variantKeyOf(input.attributes),
          attributes: input.attributes,
          gtin: input.gtin,
          weightGrams: input.weightGrams ?? null,
          lengthCm: input.lengthCm ?? null,
          widthCm: input.widthCm ?? null,
          heightCm: input.heightCm ?? null,
        },
      });
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'product.variant.add',
        resourceType: 'ProductVariant',
        resourceId: variant.id,
        metadata: { productId },
        meta,
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw conflict('Ya existe una variante con esos atributos', ErrorCode.CONFLICT);
      }
      throw e;
    }
    return this.reload(productId, ctx);
  }

  async updateVariant(
    auth: AuthContext,
    ctx: MerchantContext,
    productId: string,
    variantId: string,
    input: {
      gtin?: string | null;
      isActive?: boolean;
      weightGrams?: number | null;
      lengthCm?: number | null;
      widthCm?: number | null;
      heightCm?: number | null;
    },
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const product = await this.loadOwned(ctx, productId);
    const variant = product.variants.find((v) => v.id === variantId);
    if (!variant) throw notFound('Variante no encontrada');
    if (input.isActive === false) {
      // El dueño de la ficha no puede dejar sin variante a las ofertas de OTROS comercios.
      const foreign = await this.prisma.listing.count({
        where: { variantId, merchantId: { not: ctx.merchantId } },
      });
      if (foreign > 0) {
        throw conflict(
          'Otros comercios tienen ofertas sobre esta variante: no puede desactivarse.',
          ErrorCode.IN_USE,
        );
      }
    }
    await this.prisma.productVariant.update({ where: { id: variantId }, data: input });
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'product.variant.update',
      resourceType: 'ProductVariant',
      resourceId: variantId,
      metadata: { fields: Object.keys(input) },
      meta,
    });
    return this.reload(productId, ctx);
  }

  async deleteVariant(
    auth: AuthContext,
    ctx: MerchantContext,
    productId: string,
    variantId: string,
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const product = await this.loadOwned(ctx, productId);
    if (!product.variants.some((v) => v.id === variantId)) throw notFound('Variante no encontrada');
    const listings = await this.prisma.listing.count({ where: { variantId } });
    if (listings > 0) {
      throw conflict(
        'La variante tiene ofertas asociadas. Desactívala en lugar de eliminarla.',
        ErrorCode.IN_USE,
      );
    }
    await this.prisma.productVariant.delete({ where: { id: variantId } });
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'product.variant.delete',
      resourceType: 'ProductVariant',
      resourceId: variantId,
      metadata: { productId },
      meta,
    });
    return this.reload(productId, ctx);
  }

  /* ---------------- Archivar y eliminar ---------------- */

  /** Ofertas de OTROS comercios sobre las variantes de la ficha: si existen, no se puede retirar. */
  private async assertNoForeignListings(ctx: MerchantContext, productId: string): Promise<void> {
    const foreign = await this.prisma.listing.count({
      where: { variant: { productId }, merchantId: { not: ctx.merchantId } },
    });
    if (foreign > 0) {
      throw conflict(
        'Otros comercios venden este producto con su propia oferta, así que no puedes retirarlo.',
        ErrorCode.IN_USE,
      );
    }
  }

  /**
   * Retira la ficha de la tienda (estado ARCHIVADO, terminal). Conserva todo el historial (pedidos, kardex).
   * Es la salida para productos que ya se ofertaron: se ocultan sin borrar nada.
   */
  async archive(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const product = await this.loadOwned(ctx, id);
    if (product.status === 'ARCHIVED') return toProductDto(product, ctx.merchantId); // idempotente
    await this.assertNoForeignListings(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.product.updateMany({
        where: { id, status: product.status },
        data: {
          status: 'ARCHIVED',
          statusReason: null,
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) {
        throw conflict('La ficha fue modificada por otra persona. Recarga e intenta de nuevo.');
      }
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'product.archive',
          resourceType: 'Product',
          resourceId: id,
          metadata: { from: product.status, to: 'ARCHIVED', by: 'seller' },
          meta,
        },
        tx,
      );
    });
    return this.reload(id, ctx);
  }

  /**
   * Elimina definitivamente la ficha. Solo si NUNCA tuvo ofertas (de nadie): una oferta arrastra stock,
   * pedidos y contabilidad, que nunca se borran físicamente (invariante 11). Si las tuvo → IN_USE y se
   * sugiere archivar. Las imágenes se borran de la base; los archivos en el almacén quedan huérfanos
   * (se limpian con la rutina de mantenimiento del bucket).
   */
  async remove(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    meta: RequestMeta,
  ): Promise<void> {
    assertMerchantApproved(ctx);
    const product = await this.loadOwned(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      const listings = await tx.listing.count({ where: { variant: { productId: id } } });
      if (listings > 0) {
        throw conflict(
          'Este producto ya tuvo ofertas, stock o ventas y su historial no puede borrarse. Archívalo para retirarlo de la tienda.',
          ErrorCode.IN_USE,
        );
      }
      await tx.mediaAsset.deleteMany({ where: { productId: id } });
      await tx.productVariant.deleteMany({ where: { productId: id } });
      await tx.product.delete({ where: { id } });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'product.delete',
          resourceType: 'Product',
          resourceId: id,
          metadata: { name: product.name, status: product.status },
          meta,
        },
        tx,
      );
    });
  }

  /* ---------------- Moderación: envío ---------------- */

  async submit(
    auth: AuthContext,
    ctx: MerchantContext,
    id: string,
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const product = await this.loadOwned(ctx, id);
    if (product.status === 'PENDING_REVIEW') return toProductDto(product, ctx.merchantId); // idempotente
    if (product.status !== 'DRAFT' && product.status !== 'REJECTED') {
      throw conflict(
        'Solo las fichas en borrador o rechazadas pueden enviarse a moderación.',
        ErrorCode.INVALID_STATE,
      );
    }
    // Moderación desactivada: la ficha de un comercio aprobado se publica al enviarla.
    const auto = this.config.CATALOG_MODERATION === 'off';
    const missing: string[] = [];
    if (product.media.length === 0) missing.push('al menos una imagen');
    if (!product.variants.some((v) => v.isActive)) missing.push('al menos una variante');
    if (missing.length > 0) {
      const goal = auto ? 'publicar' : 'enviar a moderación';
      throw validationFailed(`Para ${goal} agrega ${missing.join(' y ')}.`, {
        fields: { _: missing },
      });
    }
    const res = await this.prisma.product.updateMany({
      where: { id, ownerMerchantId: ctx.merchantId, status: product.status },
      data: {
        status: auto ? 'APPROVED' : 'PENDING_REVIEW',
        submittedAt: new Date(),
        statusReason: null,
        ...(auto ? { moderatedAt: new Date() } : {}),
      },
    });
    if (res.count === 1) {
      await this.audit.record({
        actorId: auth.user.id,
        merchantId: ctx.merchantId,
        action: 'product.submit',
        resourceType: 'Product',
        resourceId: id,
        ...(auto ? { metadata: { autoPublished: true } } : {}),
        meta,
      });
    }
    return this.reload(id, ctx);
  }

  /* ---------------- Imágenes ---------------- */

  async uploadMedia(
    auth: AuthContext,
    ctx: MerchantContext,
    productId: string,
    file: UploadedFile | undefined,
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    if (!file || file.size === 0) {
      throw new AppError(ErrorCode.UPLOAD_INVALID, 'Adjunta una imagen en el campo "file".', 400);
    }
    if (file.size > CATALOG_LIMITS.maxImageBytes) {
      throw new AppError(ErrorCode.UPLOAD_INVALID, 'La imagen supera los 5 MB permitidos.', 400);
    }
    const kind = sniffImage(file.buffer);
    if (!kind) {
      throw new AppError(
        ErrorCode.UPLOAD_INVALID,
        'Formato no admitido. Usa imágenes JPEG, PNG o WebP.',
        400,
      );
    }
    const product = await this.loadOwned(ctx, productId);
    const effect = statusAfterContentChange(product.status, this.config.CATALOG_MODERATION);
    if (product.media.length >= CATALOG_LIMITS.maxImagesPerProduct) {
      throw validationFailed(`Máximo ${CATALOG_LIMITS.maxImagesPerProduct} imágenes por producto`);
    }

    // Decodifica de verdad, orienta, reduce, ELIMINA metadatos (EXIF/GPS) y genera miniaturas.
    let processed;
    try {
      processed = await processImage(file.buffer, kind);
    } catch {
      throw new AppError(
        ErrorCode.UPLOAD_INVALID,
        'No pudimos leer la imagen: está dañada o es demasiado grande. Prueba con otra.',
        400,
      );
    }
    const base = `products/${ctx.merchantId}/${productId}/${randomUUID()}`;
    const objectKey = `${base}.${processed.full.ext}`;
    const thumbKey = `${base}.thumb.webp`;
    const mediumKey = `${base}.medium.webp`;
    await Promise.all([
      this.storage.put(objectKey, processed.full.buffer, processed.full.mime),
      this.storage.put(thumbKey, processed.thumb, 'image/webp'),
      this.storage.put(mediumKey, processed.medium, 'image/webp'),
    ]);
    const position = (product.media.at(-1)?.position ?? -1) + 1;
    const media = await this.prisma.$transaction(async (tx) => {
      const row = await tx.mediaAsset.create({
        data: {
          merchantId: ctx.merchantId,
          productId,
          objectKey,
          thumbKey,
          mediumKey,
          width: processed.full.width,
          height: processed.full.height,
          mime: processed.full.mime,
          sizeBytes: processed.full.buffer.length,
          sha256: createHash('sha256').update(processed.full.buffer).digest('hex'),
          position,
          createdById: auth.user.id,
        },
      });
      if (effect.resubmit) {
        await tx.product.update({
          where: { id: productId },
          data: { status: effect.status, submittedAt: new Date(), statusReason: null },
        });
      }
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'product.media.add',
          resourceType: 'MediaAsset',
          resourceId: row.id,
          metadata: {
            productId,
            mime: processed.full.mime,
            sizeBytes: processed.full.buffer.length,
            originalBytes: file.size,
            width: processed.full.width,
            height: processed.full.height,
          },
          meta,
        },
        tx,
      );
      return row;
    });
    void media;
    return this.reload(productId, ctx);
  }

  async deleteMedia(
    auth: AuthContext,
    ctx: MerchantContext,
    productId: string,
    mediaId: string,
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const product = await this.loadOwned(ctx, productId);
    if (product.status === 'ARCHIVED')
      throw conflict('La ficha está archivada.', ErrorCode.INVALID_STATE);
    const res = await this.prisma.mediaAsset.updateMany({
      where: { id: mediaId, productId, merchantId: ctx.merchantId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (res.count !== 1) throw notFound('Imagen no encontrada');
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'product.media.delete',
      resourceType: 'MediaAsset',
      resourceId: mediaId,
      metadata: { productId },
      meta,
    });
    return this.reload(productId, ctx);
  }

  async reorderMedia(
    auth: AuthContext,
    ctx: MerchantContext,
    productId: string,
    ids: string[],
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const product = await this.loadOwned(ctx, productId);
    const current = new Set(product.media.map((m) => m.id));
    if (
      ids.length !== current.size ||
      new Set(ids).size !== ids.length ||
      !ids.every((i) => current.has(i))
    ) {
      throw validationFailed(
        'El orden debe incluir exactamente las imágenes actuales del producto',
      );
    }
    await this.prisma.$transaction(
      ids.map((id, position) =>
        this.prisma.mediaAsset.update({ where: { id }, data: { position } }),
      ),
    );
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'product.media.reorder',
      resourceType: 'Product',
      resourceId: productId,
      meta,
    });
    return this.reload(productId, ctx);
  }

  /** Texto alternativo (accesibilidad) y asignación de la foto a una variante del MISMO producto. */
  async updateMedia(
    auth: AuthContext,
    ctx: MerchantContext,
    productId: string,
    mediaId: string,
    input: { altText?: string | null; variantId?: string | null },
    meta: RequestMeta,
  ): Promise<ProductDto> {
    assertMerchantApproved(ctx);
    const product = await this.loadOwned(ctx, productId);
    if (product.status === 'ARCHIVED')
      throw conflict('La ficha está archivada.', ErrorCode.INVALID_STATE);
    if (input.variantId) {
      const variant = await this.prisma.productVariant.findFirst({
        where: { id: input.variantId, productId },
        select: { id: true },
      });
      if (!variant) throw notFound('Variante no encontrada en este producto');
    }
    const res = await this.prisma.mediaAsset.updateMany({
      where: { id: mediaId, productId, merchantId: ctx.merchantId, deletedAt: null },
      data: {
        ...(input.altText !== undefined ? { altText: input.altText } : {}),
        ...(input.variantId !== undefined ? { variantId: input.variantId } : {}),
      },
    });
    if (res.count !== 1) throw notFound('Imagen no encontrada');
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'product.media.update',
      resourceType: 'MediaAsset',
      resourceId: mediaId,
      metadata: { productId, fields: Object.keys(input) },
      meta,
    });
    return this.reload(productId, ctx);
  }

  /** Vista previa de una imagen para el vendedor: propia o de una ficha aprobada. */
  async mediaForSeller(ctx: MerchantContext, mediaId: string) {
    const media = await this.prisma.mediaAsset.findFirst({
      where: {
        id: mediaId,
        deletedAt: null,
        product: { OR: [{ ownerMerchantId: ctx.merchantId }, { status: 'APPROVED' }] },
      },
    });
    if (!media) throw notFound('Imagen no encontrada');
    return media;
  }

  /** Envía el binario con cabeceras seguras. `cache` = público (tienda) o privado (paneles). */
  async streamMedia(
    res: Response,
    media: {
      objectKey: string;
      mime: string;
      sha256?: string;
      thumbKey?: string | null;
      mediumKey?: string | null;
    },
    cache: 'public' | 'private',
    ifNoneMatch?: string,
    size?: 'thumb' | 'medium',
  ): Promise<void> {
    // Derivado si existe; en imágenes anteriores a los derivados se sirve el original.
    const derivedKey =
      size === 'thumb' ? media.thumbKey : size === 'medium' ? media.mediumKey : null;
    const key = derivedKey ?? media.objectKey;
    const mime = derivedKey ? 'image/webp' : media.mime;
    // El contenido de un id no cambia nunca (una imagen nueva es otro id): ETag fuerte por hash y caché larga,
    // lista para un CDN. Una imagen retirada deja de servirse (404) y expira en a lo sumo un día.
    const etag = media.sha256 ? `"${media.sha256}${derivedKey ? `-${size}` : ''}"` : null;
    if (etag) res.setHeader('ETag', etag);
    res.setHeader(
      'Cache-Control',
      cache === 'public'
        ? 'public, max-age=86400, stale-while-revalidate=604800'
        : 'private, max-age=60',
    );
    if (etag && ifNoneMatch && ifNoneMatch.split(',').some((t) => t.trim() === etag)) {
      res.status(304).end();
      return;
    }
    const object = await this.storage.get(key);
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    if (object.contentLength !== undefined)
      res.setHeader('Content-Length', String(object.contentLength));
    object.body.pipe(res);
  }
}

export { toMediaDto };
export type { MediaDto };
