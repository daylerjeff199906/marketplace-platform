'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Alert, Button, Dialog } from '@marketplace/ui';

export function CancelCheckoutButton({
  checkoutId,
  partial = false,
}: {
  checkoutId: string;
  partial?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setPending(true);
    setError(null);
    try {
      await createApiClient({ app: 'storefront' }).buyer.cancelCheckout(checkoutId);
      setOpen(false);
      router.push(`/checkout/${checkoutId}/resultado`);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No pudimos cancelar. Intenta de nuevo.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {partial ? 'Cancelar pedidos pendientes' : 'Cancelar pedido'}
      </Button>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={partial ? '¿Cancelar los pedidos pendientes?' : '¿Cancelar este pedido?'}
        description={
          partial
            ? 'Liberaremos el stock de los pedidos sin pagar. Los pedidos ya pagados no se tocan.'
            : 'Liberaremos el stock reservado y se cancelarán los pedidos de todos los vendedores de este checkout.'
        }
      >
        <div className="space-y-4">
          {error ? <Alert tone="err">{error}</Alert> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Volver
            </Button>
            <Button variant="danger" loading={pending} onClick={() => void cancel()}>
              Sí, cancelar
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
