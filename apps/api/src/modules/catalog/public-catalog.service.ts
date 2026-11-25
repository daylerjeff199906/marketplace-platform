import { Inject, Injectable } from '@nestjs/common';
import { Prisma as P } from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import {
  effectiveWhatsapp,
  publicAvailability,
  type MerchantType,
  type PublicOfferDto,
  type PublicProductCardDto,
  type PublicProductDetailDto,
  type PublicProductListDto,
  type VerificationLevel,
} from '@marketplace/contracts';
import type { PublicProductsQuery } from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { notFound } from '../../shared/http/app-error.js';
import { paginated } from '../../shared/http/pagination.js';
import { attributesOf, toMediaDto } from './catalog.mappers.js';
import { TaxonomyService } from './taxonomy.service.js';
import { likeEscape, searchTerms, visibleListingsCte } from './visibility.js';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';

const toMinor = (soles: number): string => BigInt(Math.round(soles * 100)).toString();

/** Lecturas públicas de la tienda. Todas parten de la definición única de "oferta visible". */
@Injectable()
export class PublicCatalogService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly taxonomy: TaxonomyService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get visibleCte() {
    return visibleListingsCte(this.config.SALES_MODE === 'online');
  }

  async products(query: PublicProductsQuery): Promise<PublicProductListDto> {
    const empty = (): PublicProductListDto => ({
      ...paginated([], query.page, query.pageSize, 0),
      facets: { brands: [], merchants: [] },
    });

    const base: P.Sql[] = [];
    for (const term of searchTerms(query.q)) {
      const pattern = `%${likeEscape(term)}%`;
      base.push(
        P.sql`(p.name ILIKE ${pattern} OR b.name ILIKE ${pattern} OR c.name ILIKE ${pattern})`,
      );
    }
    if (query.category) {
      const found = await this.taxonomy.descendantIds(query.category);
      if (!found) return empty();
      base.push(P.sql`v.category_id IN (${P.join(found.ids)})`);
    }
    if (query.minPrice !== undefined)
      base.push(P.sql`v.price_minor >= ${toMinor(query.minPrice)}::bigint`);
    if (query.maxPrice !== undefined)
      base.push(P.sql`v.price_minor <= ${toMinor(query.maxPrice)}::bigint`);

    const selected: P.Sql[] = [...base];
    if (query.brand) selected.push(P.sql`b.slug = ${query.brand}`);
    if (query.merchant) selected.push(P.sql`m.slug = ${query.merchant}`);
    const where = (parts: P.Sql[]) =>
      parts.length ? P.sql`WHERE ${P.join(parts, ' AND ')}` : P.empty;

    const from = P.sql`
      FROM visible v
      JOIN "Product" p ON p.id = v.product_id
      JOIN "Category" c ON c.id = v.category_id
      LEFT JOIN "Brand" b ON b.id = v.brand_id
      JOIN "Merchant" m ON m.id = v.merchant_id`;
    const order =
      query.sort === 'price_asc'
        ? P.sql`MIN(v.price_minor) ASC, v.product_id DESC`
        : query.sort === 'price_desc'
          ? P.sql`MIN(v.price_minor) DESC, v.product_id DESC`
          : P.sql`p."moderatedAt" DESC NULLS LAST, v.product_id DESC`;

    const [pageRows, countRows, brandRows, merchantRows] = await Promise.all([
      this.prisma.$queryRaw<{ id: string; min_price: string; offers: number }[]>(P.sql`
        WITH ${this.visibleCte}
        SELECT v.product_id AS id, MIN(v.price_minor)::text AS min_price, COUNT(*)::int AS offers
        ${from} ${where(selected)}
        GROUP BY v.product_id, p."moderatedAt"
        ORDER BY ${order}
        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`),
      this.prisma.$queryRaw<{ n: number }[]>(P.sql`
        WITH ${this.visibleCte}
        SELECT COUNT(DISTINCT v.product_id)::int AS n ${from} ${where(selected)}`),
      this.prisma.$queryRaw<{ slug: string; name: string; n: number }[]>(P.sql`
        WITH ${this.visibleCte}
        SELECT b.slug AS slug, b.name AS name, COUNT(DISTINCT v.product_id)::int AS n
        ${from} ${where([...base, P.sql`b.id IS NOT NULL`])}
        GROUP BY b.slug, b.name ORDER BY n DESC, b.name LIMIT 20`),
      this.prisma.$queryRaw<{ slug: string; name: string; n: number }[]>(P.sql`
        WITH ${this.visibleCte}
        SELECT m.slug AS slug, m.name AS name, COUNT(DISTINCT v.product_id)::int AS n
        ${from} ${where(base)}
        GROUP BY m.slug, m.name ORDER BY n DESC, m.name LIMIT 20`),
    ]);

    const total = countRows[0]?.n ?? 0;
    const ids = pageRows.map((r) => r.id);
    const products = ids.length
      ? await this.prisma.product.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            slug: true,
            name: true,
            brand: { select: { name: true } },
            category: { select: { name: true, slug: true } },
            media: {
              where: { deletedAt: null },
              orderBy: { position: 'asc' },
              take: 1,
              select: { id: true },
            },
          },
        })
      : [];
    const byId = new Map(products.map((p) => [p.id, p]));
    const data: PublicProductCardDto[] = [];
    for (const row of pageRows) {
      const p = byId.get(row.id);
      if (!p) continue;
      data.push({
        slug: p.slug,
        name: p.name,
        brand: p.brand?.name ?? null,
        category: p.category,
        minPriceMinor: row.min_price,
        currency: 'PEN',
        offersCount: row.offers,
        coverMediaId: p.media[0]?.id ?? null,
      });
    }
    return {
      ...paginated(data, query.page, query.pageSize, total),
      facets: {
        brands: brandRows.map((r) => ({ slug: r.slug, name: r.name, count: r.n })),
        merchants: merchantRows.map((r) => ({ slug: r.slug, name: r.name, count: r.n })),
      },
    };
  }

  async product(slug: string): Promise<PublicProductDetailDto> {
    const product = await this.prisma.product.findFirst({
      where: { slug: slug.toLowerCase(), status: 'APPROVED' },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        brand: { select: { name: true, slug: true } },
        owner: { select: { publicStoreEnabled: true } },
        variants: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
        media: { where: { deletedAt: null }, orderBy: { position: 'asc' } },
      },
    });
    if (!product) throw notFound('Producto no encontrado');

    const offers = await this.prisma.$queryRaw<
      {
        listing_id: string;
        variant_id: string;
        price_minor: string;
        available: number;
        mslug: string;
        mname: string;
        mtype: MerchantType;
        mlevel: VerificationLevel;
        mwa: string | null;
        mphone: string;
      }[]
    >(P.sql`
      WITH ${this.visibleCte}
      SELECT v.listing_id, v.variant_id, v.price_minor::text AS price_minor, v.available,
             m.slug AS mslug, m.name AS mname, m.type AS mtype,
             m."verificationLevel" AS mlevel,
             m."whatsappNumber" AS mwa, m."contactPhone" AS mphone
      FROM visible v JOIN "Merchant" m ON m.id = v.merchant_id
      WHERE v.product_id = ${product.id}::uuid
      ORDER BY v.price_minor ASC, m.name ASC`);

    // Ficha de un negocio en modo interno: solo es pública si otra tienda pública la vende.
    if (!product.owner.publicStoreEnabled && offers.length === 0)
      throw notFound('Producto no encontrado');

    const offersByVariant = new Map<string, PublicOfferDto[]>();
    for (const o of offers) {
      const availability = publicAvailability(o.available);
      const dto: PublicOfferDto = {
        listingId: o.listing_id,
        merchant: {
          slug: o.mslug,
          name: o.mname,
          type: o.mtype,
          verificationLevel: o.mlevel,
          whatsapp: effectiveWhatsapp({ whatsappNumber: o.mwa, contactPhone: o.mphone }),
        },
        // Un comercio aprobado pero sin verificar muestra su catálogo, no recibe pedidos.
        purchasable: o.mtype === 'PLATFORM' || o.mlevel !== 'UNVERIFIED',
        priceMinor: o.price_minor,
        currency: 'PEN',
        availability: availability === 'LOW_STOCK' ? 'LOW_STOCK' : 'IN_STOCK',
        // Nunca se expone el stock exacto salvo cuando quedan pocas unidades.
        availableQty: availability === 'LOW_STOCK' ? o.available : null,
      };
      const list = offersByVariant.get(o.variant_id) ?? [];
      list.push(dto);
      offersByVariant.set(o.variant_id, list);
    }

    return {
      slug: product.slug,
      name: product.name,
      description: product.description,
      brand: product.brand,
      category: { name: product.category.name, slug: product.category.slug },
      breadcrumb: await this.taxonomy.breadcrumb(product.category.id),
      media: product.media.map(toMediaDto),
      variants: product.variants.map((v) => ({
        id: v.id,
        attributes: attributesOf(v.attributes),
        offers: offersByVariant.get(v.id) ?? [],
      })),
    };
  }

  /** Solo imágenes de fichas APROBADAS son públicas. */
  async media(mediaId: string) {
    const media = await this.prisma.mediaAsset.findFirst({
      where: {
        id: mediaId,
        deletedAt: null,
        product: {
          status: 'APPROVED',
          OR: [
            { owner: { publicStoreEnabled: true } },
            {
              variants: {
                some: { listings: { some: { merchant: { publicStoreEnabled: true } } } },
              },
            },
          ],
        },
      },
    });
    if (!media) throw notFound('Imagen no encontrada');
    return media;
  }
}
