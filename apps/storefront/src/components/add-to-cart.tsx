'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Button } from '@marketplace/ui';

/** Agrega una oferta concreta al carrito. El precio y el stock los valida el servidor, no este botón. */
export function AddToCartButton({
  listingId,
  maxQuantity = 10,
}: {
  listingId: string;
  maxQuantity?: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [quantity, setQuantity] = useState(1);
  const [pending, setPending] = useState(false);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setPending(true);
    setError(null);
    setAdded(false);
    try {
      await createApiClient({ app: 'storefront' }).buyer.addToCart(listingId, quantity);
      setAdded(true);
      router.refresh(); // actualiza el contador del encabezado
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        window.location.assign(`/ingresar?next=${encodeURIComponent(pathname)}`);
        return;
      }
      setError(
        e instanceof ApiError ? e.message : 'No pudimos agregar el producto. Intenta de nuevo.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-center gap-2">
        <label htmlFor={`qty-${listingId}`} className="sr-only">
          Cantidad
        </label>
        <input
          id={`qty-${listingId}`}
          type="number"
          min={1}
          max={maxQuantity}
          value={quantity}
          onChange={(e) =>
            setQuantity(Math.min(maxQuantity, Math.max(1, Number(e.target.value) || 1)))
          }
          className="w-16 rounded-input border border-mist bg-snow px-2 py-2.5 text-center text-[15px]"
        />
        <Button onClick={() => void add()} loading={pending}>
          Agregar al carrito
        </Button>
      </div>
      <div aria-live="polite" className="text-right text-[13px]">
        {added ? (
          <span className="text-ok-fg">
            Agregado.{' '}
            <Link href="/carrito" className="underline underline-offset-2">
              Ver carrito
            </Link>
          </span>
        ) : null}
        {error ? <span className="text-err-fg">{error}</span> : null}
      </div>
    </div>
  );
}
