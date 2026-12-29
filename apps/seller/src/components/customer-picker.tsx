'use client';

import { useEffect, useState } from 'react';
import { createApiClient } from '@marketplace/api-client';
import type { CustomerDto } from '@marketplace/contracts';

export interface PickedCustomer {
  id: string;
  name: string;
}

/** Buscador de clientes del negocio (opcional en una venta): pide resultados al escribir. */
export function CustomerPicker({
  value,
  onPick,
}: {
  value: PickedCustomer | null;
  onPick: (customer: PickedCustomer | null) => void;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<{ term: string; data: CustomerDto[] }>({
    term: '',
    data: [],
  });

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      createApiClient({ app: 'seller' })
        .seller.customers({ q: term, pageSize: 8 })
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
        <span className="truncate">{value.name}</span>
        <button
          type="button"
          className="shrink-0 underline underline-offset-2"
          onClick={() => {
            onPick(null);
            setQ('');
            setResults({ term: '', data: [] });
          }}
        >
          Quitar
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
        aria-label="Buscar cliente"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Nombre, teléfono o documento (opcional)"
        className="block w-full rounded-input border border-mist bg-snow px-3.5 py-2.5"
      />
      {open && term.length >= 2 ? (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-panel border border-cloud bg-snow">
          {shown.length === 0 ? (
            <li className="px-3.5 py-2.5 text-[14px] text-fog">
              {searching ? 'Buscando…' : 'Sin resultados. Regístralo en Contactos → Clientes.'}
            </li>
          ) : (
            shown.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="block w-full px-3.5 py-2.5 text-left text-[14px] hover:bg-paper"
                  onClick={() => {
                    onPick({ id: c.id, name: c.name });
                    setOpen(false);
                  }}
                >
                  {c.name}
                  {c.phone ? <span className="text-fog"> · +{c.phone}</span> : null}
                  {c.documentNumber ? (
                    <span className="text-fog"> · {c.documentNumber}</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
