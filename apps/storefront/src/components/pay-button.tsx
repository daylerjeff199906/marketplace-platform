'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Alert, Button } from '@marketplace/ui';

/** Inicia (o reanuda) el cobro de UN pedido y lleva al comprador a la pasarela. */
export function PayButton({ orderId, label }: { orderId: string; label: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setPending(true);
    setError(null);
    try {
      const intent = await createApiClient({ app: 'storefront' }).buyer.startPayment(orderId);
      if (intent.simulated || !intent.redirectUrl) {
        router.push(`/pagar/${intent.id}`);
      } else {
        // Pasarela real: el comprador paga en el sitio del proveedor y vuelve a /checkout/:id/resultado.
        window.location.assign(intent.redirectUrl);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No pudimos iniciar el pago. Intenta de nuevo.');
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <Button onClick={() => void pay()} loading={pending}>
        {label}
      </Button>
      {error ? (
        <Alert tone="err" className="w-full">
          {error}
        </Alert>
      ) : null}
    </div>
  );
}
