'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { createApiClient, type ApiError } from '@marketplace/api-client';
import { Alert, Button, Dialog, TextareaField } from '@marketplace/ui';
import { fieldError, toApiError } from '../lib/client';

/** Anular una compra: revierte lo recibido y deja el motivo. Solo posible si esa mercadería sigue en el inventario. */
export function PurchaseActions({ purchaseId }: { purchaseId: string }) {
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
      await createApiClient({ app: 'seller' }).seller.cancelPurchase(purchaseId, reason);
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
        Anular compra
      </Button>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title="Anular compra"
        description="Se restará del inventario lo que esta compra sumó. La compra queda registrada como anulada."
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
              Anular compra
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
