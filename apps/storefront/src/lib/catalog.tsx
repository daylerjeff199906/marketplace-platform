import type { CategoryNodeDto } from '@marketplace/contracts';

export const mediaUrl = (id: string) => `/api/v1/public/media/${id}`;

export function buildHref(
  path: string,
  params: Record<string, string | number | undefined | null>,
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  return qs.size ? `${path}?${qs}` : path;
}

/** Busca una categoría por slug en el árbol y devuelve la ruta desde la raíz. */
export function findCategoryPath(nodes: CategoryNodeDto[], slug: string): CategoryNodeDto[] | null {
  for (const node of nodes) {
    if (node.slug === slug) return [node];
    const inner = findCategoryPath(node.children, slug);
    if (inner) return [node, ...inner];
  }
  return null;
}

type Search = Record<string, string | string[] | undefined>;
export const first = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v;

/** Parámetros de listado leídos de la URL (los valores se validan de nuevo en la API). */
export function listingParams(sp: Search) {
  const num = (v: string | undefined) =>
    v && /^\d+([.,]\d{1,2})?$/.test(v) ? v.replace(',', '.') : undefined;
  return {
    q: first(sp.q)?.slice(0, 80),
    brand: first(sp.brand),
    merchant: first(sp.merchant),
    minPrice: num(first(sp.minPrice)),
    maxPrice: num(first(sp.maxPrice)),
    sort: ['price_asc', 'price_desc'].includes(first(sp.sort) ?? '') ? first(sp.sort) : undefined,
    page: Math.max(1, Number(first(sp.page)) || 1),
  };
}
