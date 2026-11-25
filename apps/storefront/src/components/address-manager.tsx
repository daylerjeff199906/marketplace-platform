'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { AddressDto } from '@marketplace/contracts';
import { Alert, Button, EmptyState, StatusBadge } from '@marketplace/ui';
import { AddressForm } from './address-form';

export function AddressManager({ addresses }: { addresses: AddressDto[] }) {
  const router = useRouter();
  const api = createApiClient({ app: 'storefront' }).buyer;
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(id: string, action: () => Promise<unknown>) {
    setPending(id);
    setError(null);
    try {
      await action();
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No pudimos completar la acción.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-4">
      <div aria-live="polite">{error ? <Alert tone="err">{error}</Alert> : null}</div>
      {addresses.length === 0 && !adding ? (
        <EmptyState
          title="Aún no tienes direcciones"
          description="Guarda una dirección para comprar más rápido."
          action={<Button onClick={() => setAdding(true)}>Agregar dirección</Button>}
        />
      ) : (
        <ul className="space-y-3">
          {addresses.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-panel border border-cloud bg-snow p-4"
            >
              <div>
                <p className="font-medium">
                  {a.recipientName} · {a.phone}{' '}
                  {a.isDefault ? <StatusBadge tone="ok">Predeterminada</StatusBadge> : null}
                </p>
                <p className="text-steel">
                  {a.addressLine}, {a.department} (ubigeo {a.ubigeo})
                </p>
                {a.reference ? <p className="text-[13px] text-fog">Ref.: {a.reference}</p> : null}
              </div>
              <div className="flex gap-2">
                {!a.isDefault ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending === a.id}
                    onClick={() =>
                      void run(a.id, () => api.updateAddress(a.id, { isDefault: true }))
                    }
                  >
                    Hacer predeterminada
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="danger"
                  disabled={pending === a.id}
                  aria-label={`Eliminar dirección ${a.addressLine}`}
                  onClick={() => void run(a.id, () => api.deleteAddress(a.id))}
                >
                  Eliminar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <AddressForm
          defaultFirst={addresses.length === 0}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            router.refresh();
          }}
        />
      ) : addresses.length > 0 ? (
        <Button variant="secondary" onClick={() => setAdding(true)}>
          Agregar dirección
        </Button>
      ) : null}
    </div>
  );
}
