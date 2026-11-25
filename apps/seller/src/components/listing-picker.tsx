'use client';

import { useEffect, useState } from 'react';
import { createApiClient } from '@marketplace/api-client';
import { describeAttributes, type ListingDto } from '@marketplace/contracts';

export const listingLabel = (l: ListingDto) =>
  `${l.product.name} · ${describeAttributes(l.variantAttributes)} · ${l.sellerSku}`;

/** Buscador de ofertas del negocio: pide resultados al escribir (no carga todo el catálogo). */
export function ListingPicker({
  value,
  onPick,
}: {
  value: string | null;
  onPick: (listing: ListingDto | null) => void;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  // Se guarda el término al que corresponden los resultados: mientras no coincida con lo escrito, se está buscando.
  const [results, setResults] = useState<{ term: string; data: ListingDto[] }>({
    term: '',
    data: [],
  });

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      createApiClient({ app: 'seller' })
        .seller.listings({ q: term, pageSize: 8 })
        .then((r) => live && setResults({ term, data: r.data }))
        .catch(() => undefined);
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  if (value) {
    return (
      <span className="flex items-center justify-between gap-2 rounded-input border border-mist bg-paper px-3.5 py-2.5 text-[14px]">
        <span className="truncate">{value}</span>
        <button
          type="button"
          className="shrink-0 underline underline-offset-2"
          onClick={() => {
            onPick(null);
            setQ('');
            setResults({ term: '', data: [] });
          }}
        >
          Cambiar
        </button>
      </span>
    );
  }
  const term = q.trim();
  const searching = term.length >= 2 && results.term !== term;
  const shown = searching ? [] : results.data;
  return (
    <div className="relative">
      <input
        aria-label="Buscar producto"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Buscar por nombre o SKU"
        className="block w-full rounded-input border border-mist bg-snow px-3.5 py-2.5"
      />
      {open && term.length >= 2 ? (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-panel border border-cloud bg-snow">
          {shown.length === 0 ? (
            <li className="px-3.5 py-2.5 text-[14px] text-fog">
              {searching ? 'Buscando…' : 'Sin resultados'}
            </li>
          ) : (
            shown.map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  className="block w-full px-3.5 py-2.5 text-left text-[14px] hover:bg-paper"
                  onClick={() => {
                    onPick(l);
                    setOpen(false);
                  }}
                >
                  {listingLabel(l)}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
