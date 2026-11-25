import { Prisma } from '@marketplace/database';

/**
 * ÚNICA definición de "oferta comprable/visible" (docs/02: no mostrar oferta suspendida, sin stock o
 * de un comercio no aprobado). Cualquier consulta pública parte de esta CTE para no duplicar la regla:
 *
 *   oferta ACTIVE + variante activa + ficha APROBADA + categoría activa + comercio APROBADO y con tienda pública
 *   + al menos una imagen + (solo en compra en línea) stock disponible > 0 en almacenes activos.
 * En modo vitrina (`SALES_MODE=catalog`) no se exige stock: se muestra el catálogo y se pide por WhatsApp.
 *
 * Los saldos se leen sin bloqueo: es una vista informativa; la reserva (checkout) revalida de forma atómica.
 */
export const visibleListingsCte = (requireStock: boolean) => Prisma.sql`
  visible AS (
    SELECT
      l.id AS listing_id,
      l."priceMinor" AS price_minor,
      l."variantId" AS variant_id,
      l."merchantId" AS merchant_id,
      v."productId" AS product_id,
      p."categoryId" AS category_id,
      p."brandId" AS brand_id,
      avail.qty AS available
    FROM "Listing" l
    JOIN "ProductVariant" v ON v.id = l."variantId" AND v."isActive"
    JOIN "Product" p ON p.id = v."productId" AND p.status = 'APPROVED'
    JOIN "Category" c ON c.id = p."categoryId" AND c."isActive"
    JOIN "Merchant" m ON m.id = l."merchantId" AND m.status = 'APPROVED' AND m."publicStoreEnabled"
    JOIN LATERAL (
      SELECT COALESCE(SUM(b."onHand" - b.reserved), 0)::int AS qty
      FROM "InventoryBalance" b
      JOIN "Warehouse" w ON w.id = b."warehouseId" AND w."isActive"
      WHERE b."listingId" = l.id
    ) avail ON ${requireStock ? Prisma.sql`avail.qty > 0` : Prisma.sql`true`}
    WHERE l.status = 'ACTIVE'
      AND EXISTS (
        SELECT 1 FROM "MediaAsset" ma WHERE ma."productId" = p.id AND ma."deletedAt" IS NULL
      )
  )
`;

/** Escapa % _ \ para usarlos de forma literal dentro de ILIKE. */
export function likeEscape(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Divide una búsqueda en términos (máx. 5) para que cada uno deba aparecer en nombre/marca/categoría. */
export function searchTerms(q: string | undefined): string[] {
  return (q ?? '')
    .split(/\s+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2)
    .slice(0, 5);
}
