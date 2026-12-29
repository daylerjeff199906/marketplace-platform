import type { createApiClient } from '@marketplace/api-client';
import type { ListingDto, ProductStatus } from '@marketplace/contracts';

export interface PublishTarget {
  /** Ficha propia todavía en borrador o rechazada: hay que enviarla antes que sus ofertas. */
  productId: string | null;
  listingIds: string[];
}

const pendingStatus = (status: string) => status === 'DRAFT' || status === 'REJECTED';

/** Qué falta publicar de estas ofertas (todas de la misma ficha); `null` si no hay nada. */
export function publishTarget(
  product: { id: string; status: ProductStatus; editable: boolean },
  listings: ReadonlyArray<Pick<ListingDto, 'id' | 'status'>>,
): PublishTarget | null {
  const listingIds = listings.filter((l) => pendingStatus(l.status)).map((l) => l.id);
  const usable =
    product.status === 'APPROVED' || (product.editable && product.status !== 'ARCHIVED');
  if (listingIds.length === 0 || !usable) return null;
  return {
    productId: product.editable && pendingStatus(product.status) ? product.id : null,
    listingIds,
  };
}

export async function publish(
  api: ReturnType<typeof createApiClient>,
  { productId, listingIds }: PublishTarget,
): Promise<void> {
  if (productId) await api.seller.submitProduct(productId);
  for (const id of listingIds) await api.seller.listingAction(id, 'submit');
}
