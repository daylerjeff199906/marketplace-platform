'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import { Alert, Button, Dialog, TextareaField } from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

/** Anular una venta: repone el stock al almacén de origen y deja el motivo. */
export function SaleActions({ saleId }: { saleId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function cancel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      await createApiClient({ app: 'seller' }).seller.cancelSale(saleId, reason);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        Anular venta
      </Button>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title="Anular venta"
        description="Las cantidades vuelven a tu inventario. La venta queda registrada como anulada y deja de sumar a tus totales."
      >
        <form noValidate onSubmit={(e) => void cancel(e)} className="space-y-4">
          {error ? (
            <Alert tone="err" title="No se pudo anular">
              {error.message}
            </Alert>
          ) : null}
          <TextareaField
            label="Motivo"
            name="reason"
            required
            maxLength={300}
            error={fieldError(error, 'reason')}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Anular venta
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
