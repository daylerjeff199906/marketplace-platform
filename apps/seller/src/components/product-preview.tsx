'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ExternalLink, Eye, Pencil } from 'lucide-react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import {
  describeAttributes,
  formatMinor,
  type ListingStatus,
  type ProductDto,
} from '@marketplace/contracts';
import {
  Alert,
  Button,
  Dialog,
  ListingStatusBadge,
  StockBadge,
  buttonClasses,
} from '@marketplace/ui';
import { toApiError } from '../lib/client';

export interface PreviewOffer {
  priceMinor: string;
  status: ListingStatus;
  sellerSku: string;
  variantAttributes: Record<string, string>;
  available: number;
  /** true si la oferta ya se ve en la tienda (ACTIVE y sin bloqueos). */
  visible: boolean;
}

/**
 * Botón de ojo que abre una vista previa de cómo se ve el producto en la tienda (imágenes, nombre,
 * precio, descripción). La ficha completa se carga al abrir. Incluye el acceso a editar.
 */
export function ProductPreview({
  productId,
  productName,
  slug,
  editHref,
  storefrontUrl,
  offer,
  label,
}: {
  productId: string;
  productName: string;
  slug: string;
  editHref: string | null;
  storefrontUrl: string;
  offer: PreviewOffer | null;
  /** Texto del botón; sin él solo se muestra el ícono de ojo. */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [product, setProduct] = useState<ProductDto | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open || product) return;
    let cancelled = false;
    createApiClient({ app: 'seller' })
      .seller.product(productId)
      .then((p) => {
        if (!cancelled) setProduct(p);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(toApiError(e));
      });
    return () => {
      cancelled = true;
    };
  }, [open, product, productId]);

  const media = product ? [...product.media].sort((a, b) => a.position - b.position) : [];
  const cover = media[Math.min(active, Math.max(media.length - 1, 0))];

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        aria-label={label ? undefined : `Vista previa de ${productName}`}
        title={label ? undefined : 'Vista previa'}
        className={buttonClasses('secondary', label ? 'md' : 'sm')}
      >
        <Eye className="size-4" aria-hidden="true" />
        {label}
      </button>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="xl"
        title="Detalle del producto"
        description="Así se ve este producto en la tienda."
      >
        {error ? (
          <Alert tone="err" title="No se pudo cargar el detalle">
            {error.message}
          </Alert>
        ) : !product ? (
          <p className="py-10 text-center text-steel" aria-live="polite">
            Cargando…
          </p>
        ) : (
          <div className="space-y-5">
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <div className="aspect-square overflow-hidden rounded-card border border-cloud bg-paper">
                  {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/v1/seller/media/${cover.id}?size=medium`}
                      alt={cover.altText ?? product.name}
                      className="size-full object-contain"
                    />
                  ) : (
                    <span className="flex size-full items-center justify-center text-[13px] text-fog">
                      Sin imágenes
                    </span>
                  )}
                </div>
                {media.length > 1 ? (
                  <ul className="flex gap-2 overflow-x-auto" aria-label="Imágenes">
                    {media.map((m, i) => (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => setActive(i)}
                          aria-label={`Imagen ${i + 1}`}
                          aria-current={i === active ? 'true' : undefined}
                          className={`block size-14 overflow-hidden rounded-input border ${i === active ? 'border-forest' : 'border-cloud'}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`/api/v1/seller/media/${m.id}?size=thumb`}
                            alt=""
                            className="size-full object-cover"
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <div className="space-y-3">
                <p className="text-[13px] text-fog">
                  {product.category.name}
                  {product.brand ? ` · ${product.brand.name}` : ''}
                </p>
                <h3 className="text-xl font-semibold leading-snug">{product.name}</h3>
                {offer ? (
                  <>
                    <p className="text-2xl font-semibold tabular-nums">
                      {formatMinor(offer.priceMinor)}
                    </p>
                    {Object.keys(offer.variantAttributes).length > 0 ? (
                      <p className="text-steel">{describeAttributes(offer.variantAttributes)}</p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      <ListingStatusBadge status={offer.status} />
                      <StockBadge available={offer.available} />
                    </div>
                    <p className="text-[13px] text-fog">SKU {offer.sellerSku}</p>
                  </>
                ) : (
                  <p className="text-steel">Aún no tiene una oferta con precio.</p>
                )}
                {product.variants.length > 1 ? (
                  <div>
                    <h4 className="text-[13px] font-medium text-fog">Variantes</h4>
                    <ul className="mt-1 flex flex-wrap gap-2">
                      {product.variants.map((v) => (
                        <li
                          key={v.id}
                          className={`rounded-badge border border-cloud px-2.5 py-1 text-[13px] ${v.isActive ? 'text-obsidian' : 'text-fog line-through'}`}
                        >
                          {describeAttributes(v.attributes)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div>
                  <h4 className="text-[13px] font-medium text-fog">Descripción</h4>
                  <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-line text-steel">
                    {product.description}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-3 border-t border-cloud pt-4">
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cerrar
              </Button>
              {offer?.visible ? (
                <a
                  href={`${storefrontUrl}/producto/${slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClasses('secondary')}
                >
                  <ExternalLink className="size-4" aria-hidden="true" />
                  Ver en la tienda
                </a>
              ) : null}
              {editHref ? (
                <Link href={editHref} className={buttonClasses('primary')}>
                  <Pencil className="size-4" aria-hidden="true" />
                  Editar
                </Link>
              ) : null}
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
