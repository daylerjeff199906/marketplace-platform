'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Button } from '@marketplace/ui';

/** Duplica una ficha propia como borrador (sin imágenes ni ofertas) y abre el asistente de publicación. */
export function DuplicateProduct({ productId }: { productId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function duplicate() {
    setPending(true);
    setError(null);
    try {
      const copy = await createApiClient({ app: 'seller' }).seller.duplicateProduct(productId);
      router.push(`/products?view=products&highlight=${copy.id}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No pudimos duplicar la ficha.');
      setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button variant="secondary" loading={pending} onClick={() => void duplicate()}>
        Duplicar ficha
      </Button>
      {error ? (
        <span className="max-w-[220px] text-right text-[12px] text-err-fg">{error}</span>
      ) : null}
    </span>
  );
}
