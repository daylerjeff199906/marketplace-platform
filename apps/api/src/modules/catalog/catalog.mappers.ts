import type { Prisma } from '@marketplace/database';
import {
  type ListingDto,
  type MediaDto,
  type ProductDto,
  type StockSummaryDto,
  type VariantDto,
} from '@marketplace/contracts';
import type { DbClient } from '../../shared/prisma/prisma.module.js';

export const productInclude = {
  owner: { select: { name: true } },
  category: { select: { id: true, name: true, slug: true } },
  brand: { select: { id: true, name: true, slug: true } },
  variants: { orderBy: { createdAt: 'asc' as const } },
  media: { where: { deletedAt: null }, orderBy: { position: 'asc' as const } },
} satisfies Prisma.ProductInclude;

export type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

export function toMediaDto(m: ProductRow['media'][number]): MediaDto {
  return {
    id: m.id,
    position: m.position,
    altText: m.altText,
    variantId: m.variantId,
    mime: m.mime,
    sizeBytes: m.sizeBytes,
  };
}

export function attributesOf(json: unknown): Record<string, string> {
  return json && typeof json === 'object' && !Array.isArray(json)
    ? (json as Record<string, string>)
    : {};
}

export function toVariantDto(v: ProductRow['variants'][number]): VariantDto {
  return {
    id: v.id,
    attributes: attributesOf(v.attributes),
    gtin: v.gtin,
    weightGrams: v.weightGrams,
    lengthCm: v.lengthCm,
    widthCm: v.widthCm,
    heightCm: v.heightCm,
    isActive: v.isActive,
  };
}

export function toProductDto(p: ProductRow, viewerMerchantId: string | null): ProductDto {
  return {
    id: p.id,
    ownerMerchantId: p.ownerMerchantId,
    ownerMerchantName: p.owner.name,
    name: p.name,
    slug: p.slug,
    description: p.description,
    status: p.status,
    statusReason: p.statusReason,
    version: p.version,
    category: p.category,
    brand: p.brand,
    variants: p.variants.map(toVariantDto),
    media: p.media.map(toMediaDto),
    editable: viewerMerchantId !== null && p.ownerMerchantId === viewerMerchantId,
    submittedAt: p.submittedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export const EMPTY_STOCK: StockSummaryDto = { onHand: 0, reserved: 0, available: 0 };

/** Existencias agregadas por oferta (solo almacenes activos cuentan para disponibilidad). */
export async function stockByListing(
  db: DbClient,
  listingIds: string[],
): Promise<Map<string, StockSummaryDto>> {
  const out = new Map<string, StockSummaryDto>();
  if (listingIds.length === 0) return out;
  const rows = await db.inventoryBalance.groupBy({
    by: ['listingId'],
    where: { listingId: { in: listingIds }, warehouse: { isActive: true } },
    _sum: { onHand: true, reserved: true },
  });
  for (const r of rows) {
    const onHand = r._sum.onHand ?? 0;
    const reserved = r._sum.reserved ?? 0;
    out.set(r.listingId, { onHand, reserved, available: onHand - reserved });
  }
  return out;
}

export const listingInclude = {
  variant: {
    include: {
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          ownerMerchantId: true,
          media: {
            where: { deletedAt: null },
            orderBy: { position: 'asc' as const },
            select: { id: true },
          },
        },
      },
    },
  },
  merchant: { select: { id: true, name: true, status: true, type: true } },
} satisfies Prisma.ListingInclude;

export type ListingRow = Prisma.ListingGetPayload<{ include: typeof listingInclude }>;

/** Por qué una oferta todavía no es visible/comprable (vacío = visible). Mensajes en español para el vendedor. */
export function listingBlockers(
  l: ListingRow,
  stock: StockSummaryDto,
  /** En modo vitrina (`SALES_MODE=catalog`) se publica sin existencias. */
  requireStock: boolean,
): string[] {
  const blockers: string[] = [];
  if (l.status !== 'ACTIVE') blockers.push('La oferta no está activa');
  if (l.merchant.status !== 'APPROVED') blockers.push('El comercio no está aprobado');
  if (l.variant.product.status !== 'APPROVED')
    blockers.push('La ficha del producto aún no está aprobada');
  if (!l.variant.isActive) blockers.push('La variante está desactivada');
  if (l.variant.product.media.length === 0) blockers.push('El producto no tiene imágenes');
  if (requireStock && stock.available <= 0) blockers.push('Sin existencias disponibles');
  return blockers;
}

export function toListingDto(
  l: ListingRow,
  stock: StockSummaryDto,
  viewerMerchantId: string,
  requireStock: boolean,
): ListingDto {
  return {
    id: l.id,
    merchantId: l.merchantId,
    variantId: l.variantId,
    product: {
      id: l.variant.product.id,
      name: l.variant.product.name,
      slug: l.variant.product.slug,
      status: l.variant.product.status,
      editable: l.variant.product.ownerMerchantId === viewerMerchantId,
    },
    variantAttributes: attributesOf(l.variant.attributes),
    sellerSku: l.sellerSku,
    priceMinor: l.priceMinor.toString(),
    currency: 'PEN',
    status: l.status,
    statusReason: l.statusReason,
    pausedByAdmin: l.pausedByAdmin,
    version: l.version,
    stock,
    coverMediaId: l.variant.product.media[0]?.id ?? null,
    blockers: listingBlockers(l, stock, requireStock),
    submittedAt: l.submittedAt?.toISOString() ?? null,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}
