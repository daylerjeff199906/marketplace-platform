'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Alert, Button } from '@marketplace/ui';

type Outcome = 'approve' | 'reject' | 'pending';

/**
 * Pasarela de PRUEBA (solo DEV/TEST). Equivale a "el banco respondió": fija el resultado en el proveedor simulado y
 * la API procesa el webhook FIRMADO por el mismo camino que usaría un proveedor real. No mueve dinero.
 */
export function FakeGateway({ intentId, checkoutId }: { intentId: string; checkoutId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function resolve(outcome: Outcome) {
    setBusy(outcome);
    setError(null);
    try {
      const res = await createApiClient({ app: 'storefront' }).buyer.fakeResolve(intentId, outcome);
      // Rechazado: vuelve a Pagos para reintentar; aprobado/pendiente: el resultado lee el estado real de la base.
      const next =
        res.intent.status === 'FAILED'
          ? `/checkout/${checkoutId}/pagos`
          : `/checkout/${checkoutId}/resultado`;
      router.push(next);
      router.refresh();
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : 'No pudimos procesar la respuesta. Intenta de nuevo.',
      );
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      {error ? <Alert tone="err">{error}</Alert> : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          onClick={() => void resolve('approve')}
          loading={busy === 'approve'}
          disabled={busy !== null}
        >
          Aprobar pago
        </Button>
        <Button
          variant="secondary"
          onClick={() => void resolve('reject')}
          loading={busy === 'reject'}
          disabled={busy !== null}
        >
          Rechazar pago
        </Button>
        <Button
          variant="secondary"
          onClick={() => void resolve('pending')}
          loading={busy === 'pending'}
          disabled={busy !== null}
        >
          Dejar pendiente
        </Button>
      </div>
    </div>
  );
}
