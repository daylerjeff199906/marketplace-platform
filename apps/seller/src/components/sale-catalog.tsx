'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ImageOff, Plus, Search } from 'lucide-react';
import { createApiClient } from '@marketplace/api-client';
import { describeAttributes, formatMinor, type ListingDto } from '@marketplace/contracts';
import { Alert, Button, buttonClasses } from '@marketplace/ui';
import { toApiError } from '../lib/client';

const PAGE_SIZE = 24;

interface Results {
  /** Término y página a los que corresponden los datos: si no coinciden, se está cargando. */
  term: string;
  page: number;
  data: ListingDto[];
  totalPages: number;
}

/** Productos del negocio para armar una venta: foto, precio, stock y un toque para agregar. */
export function SaleCatalog({
  inSale,
  onAdd,
}: {
  /** Unidades ya puestas en la venta, por oferta. */
  inSale: Map<string, number>;
  onAdd: (listing: ListingDto) => void;
}) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null);
  const term = q.trim();

  useEffect(() => {
    let live = true;
    const t = setTimeout(
      () => {
        createApiClient({ app: 'seller' })
          .seller.listings({ q: term || undefined, page, pageSize: PAGE_SIZE })
          .then((r) => {
            if (!live) return;
            setError(null);
            setResults((prev) => ({
              term,
              page,
              totalPages: r.meta.totalPages,
              data: page > 1 && prev?.term === term ? [...prev.data, ...r.data] : r.data,
            }));
          })
          .catch((e: unknown) => live && setError(toApiError(e).message));
      },
      term ? 250 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term, page]);

  const loading = !error && (results?.term !== term || results.page !== page);
  const items = results?.data ?? [];

  return (
    <section aria-labelledby="catalogo" className="min-w-0 space-y-3">
      <h2 id="catalogo" className="sr-only">
        Elegir productos
      </h2>
      <label className="relative block">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fog"
          aria-hidden="true"
        />
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          aria-label="Buscar producto"
          placeholder="Buscar por nombre o SKU"
          className="block min-h-11 w-full rounded-input border border-mist bg-snow pl-9 pr-3"
        />
      </label>

      {error ? (
        <Alert tone="err" title="No se pudieron cargar los productos">
          {error}
        </Alert>
      ) : null}

      {!loading && items.length === 0 && !error ? (
        <div className="space-y-3 rounded-panel border border-dashed border-mist bg-snow px-4 py-10 text-center">
          <p className="text-steel">
            {term ? 'Ningún producto coincide con la búsqueda.' : 'Aún no tienes productos.'}
          </p>
          {term ? null : (
            <Link href="/products/new" className={buttonClasses('primary')}>
              Nuevo producto
            </Link>
          )}
        </div>
      ) : null}

      <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {items.map((l) => {
          const name = l.product.name;
          const available = l.stock.available;
          const added = inSale.get(l.id) ?? 0;
          return (
            <li
              key={l.id}
              className={`flex flex-col overflow-hidden rounded-card border bg-snow ${added ? 'border-forest' : 'border-cloud'}`}
            >
              <div className="relative aspect-square bg-paper">
                {l.coverMediaId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/v1/seller/media/${l.coverMediaId}?size=medium`}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                ) : (
                  <span className="flex size-full items-center justify-center text-fog">
                    <ImageOff className="size-6" aria-hidden="true" />
                  </span>
                )}
                <span
                  className={`absolute left-2 top-2 rounded-badge px-2 py-0.5 text-[12px] font-medium ${available > 0 ? 'bg-obsidian text-snow' : 'bg-err-bg text-err-fg'}`}
                >
                  {available > 0 ? `${available} en stock` : 'Sin stock'}
                </span>
                {added ? (
                  <span className="absolute right-2 top-2 rounded-badge bg-lime px-2 py-0.5 text-[12px] font-semibold text-obsidian">
                    {added} en venta
                  </span>
                ) : null}
              </div>
              <div className="flex flex-1 flex-col gap-1 p-3">
                <p className="line-clamp-2 font-medium leading-snug" title={name}>
                  {name}
                </p>
                <p className="truncate text-[13px] text-fog">
                  {describeAttributes(l.variantAttributes)} · {l.sellerSku}
                </p>
                <p className="mb-1 mt-auto font-semibold tabular-nums">
                  {formatMinor(l.priceMinor)}
                </p>
                {available > 0 ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={added >= available}
                    onClick={() => onAdd(l)}
                    aria-label={`Agregar ${name}, ${describeAttributes(l.variantAttributes)}`}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    Agregar
                  </Button>
                ) : (
                  <Link
                    href={`/inventory?q=${encodeURIComponent(l.sellerSku)}`}
                    className={buttonClasses('ghost', 'sm')}
                  >
                    Cargar stock
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <p aria-live="polite" className="text-center text-[13px] text-fog">
        {loading ? 'Cargando productos…' : ''}
      </p>
      {results && results.term === term && results.page < results.totalPages ? (
        <div className="flex justify-center">
          <Button variant="secondary" loading={loading} onClick={() => setPage((p) => p + 1)}>
            Ver más productos
          </Button>
        </div>
      ) : null}
    </section>
  );
}
