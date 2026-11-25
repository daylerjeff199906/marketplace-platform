import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import { merchantCanSell, type MerchantType } from '@marketplace/contracts';
import { PRISMA, type DbClient } from '../../shared/prisma/prisma.module.js';
import { attributesOf, stockByListing } from '../catalog/catalog.mappers.js';

export interface PurchasableInfo {
  listingId: string;
  merchant: { id: string; slug: string; name: string; type: MerchantType };
  productId: string;
  productName: string;
  productSlug: string;
  variantId: string;
  variantAttributes: Record<string, string>;
  sellerSku: string;
  coverMediaId: string | null;
  /** Peso y medidas de la variante (null = no declarados) para el envío por peso/volumen. */
  ship: {
    weightGrams: number | null;
    lengthCm: number | null;
    widthCm: number | null;
    heightCm: number | null;
  };
  /** Precio vigente leído del servidor (el cliente nunca lo envía). */
  unitPriceMinor: bigint;
  available: number;
  /** null = comprable; si no, el motivo en español para mostrar al comprador. */
  reason: string | null;
}

/**
 * Evalúa, con datos del servidor, si una oferta se puede comprar ahora y a qué precio. Es la misma regla de
 * visibilidad pública (oferta activa, ficha y comercio aprobados, stock disponible) aplicada al carrito y al
 * checkout, que además revalida de forma atómica al reservar.
 */
@Injectable()
export class PurchasableService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async load(
    listingIds: string[],
    db: DbClient = this.prisma,
  ): Promise<Map<string, PurchasableInfo>> {
    const out = new Map<string, PurchasableInfo>();
    if (listingIds.length === 0) return out;
    const rows = await db.listing.findMany({
      where: { id: { in: listingIds } },
      include: {
        merchant: {
          select: {
            id: true,
            slug: true,
            name: true,
            type: true,
            status: true,
            publicStoreEnabled: true,
            verificationLevel: true,
          },
        },
        variant: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
                media: {
                  where: { deletedAt: null },
                  orderBy: { position: 'asc' },
                  take: 1,
                  select: { id: true },
                },
              },
            },
          },
        },
      },
    });
    const stock = await stockByListing(db, listingIds);
    for (const l of rows) {
      const available = stock.get(l.id)?.available ?? 0;
      let reason: string | null = null;
      if (l.status !== 'ACTIVE') reason = 'La oferta ya no está disponible';
      else if (l.merchant.status !== 'APPROVED' || !l.merchant.publicStoreEnabled)
        reason = 'El comercio no está disponible';
      else if (!merchantCanSell(l.merchant))
        reason = 'Esta tienda aún no habilita ventas. Puedes ver su catálogo.';
      else if (l.variant.product.status !== 'APPROVED' || !l.variant.isActive)
        reason = 'El producto ya no está disponible';
      else if (available <= 0) reason = 'Sin stock';
      out.set(l.id, {
        listingId: l.id,
        merchant: {
          id: l.merchant.id,
          slug: l.merchant.slug,
          name: l.merchant.name,
          type: l.merchant.type,
        },
        productId: l.variant.product.id,
        productName: l.variant.product.name,
        productSlug: l.variant.product.slug,
        variantId: l.variantId,
        variantAttributes: attributesOf(l.variant.attributes),
        sellerSku: l.sellerSku,
        coverMediaId: l.variant.product.media[0]?.id ?? null,
        ship: {
          weightGrams: l.variant.weightGrams,
          lengthCm: l.variant.lengthCm,
          widthCm: l.variant.widthCm,
          heightCm: l.variant.heightCm,
        },
        unitPriceMinor: l.priceMinor,
        available,
        reason,
      });
    }
    return out;
  }
}
