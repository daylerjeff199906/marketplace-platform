'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import {
  RETURN_EVIDENCE_LIMITS,
  RETURN_REASONS,
  type SellerOrderDto,
} from '@marketplace/contracts';
import { Alert, Button, Dialog, SelectField, TextareaField, TextField } from '@marketplace/ui';

/** Solicitud de devolución del comprador: eliges artículos y cantidades; el vendedor la aprueba y confirma la recepción. */
export function ReturnRequestButton({ order }: { order: SellerOrderDto }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    const files = Array.from(
      form.querySelector<HTMLInputElement>('input[name="evidence"]')?.files ?? [],
    ).slice(0, RETURN_EVIDENCE_LIMITS.maxPerSide);
    const items = order.items
      .map((i) => ({ orderItemId: i.id, quantity: Number(d.get(`qty-${i.id}`) ?? 0) }))
      .filter((i) => i.quantity > 0);
    if (items.length === 0) {
      setError('Elige al menos un artículo para devolver.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const created = await createApiClient({ app: 'storefront' }).buyer.requestReturn(order.id, {
        reason: String(d.get('reason') ?? 'OTHER'),
        note: String(d.get('note') ?? '').trim() || null,
        items,
      });
      // La solicitud ya existe: si algún archivo falla, el comprador puede reintentar desde «Mis devoluciones».
      const failed: string[] = [];
      for (const file of files) {
        const body = new FormData();
        body.set('file', file);
        const res = await fetch(`/api/v1/returns/${created.id}/evidence`, {
          method: 'POST',
          body,
          credentials: 'include',
          headers: { 'x-client-app': 'storefront' },
        }).catch(() => null);
        if (!res?.ok) failed.push(file.name);
      }
      if (failed.length > 0) {
        setWarning(
          `Tu solicitud se envió, pero no pudimos subir: ${failed.join(', ')}. Puedes adjuntarlos desde «Mis devoluciones».`,
        );
        return;
      }
      setOpen(false);
      router.push('/cuenta/devoluciones');
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos enviar la solicitud. Intenta de nuevo.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Solicitar devolución
      </Button>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title="Solicitar devolución"
        description="Indica qué artículos quieres devolver. El vendedor revisará tu solicitud; el reembolso se procesa cuando reciba el producto."
      >
        <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="err">{error}</Alert> : null}
          {warning ? (
            <Alert tone="warn">
              {warning}{' '}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  setOpen(false);
                  router.push('/cuenta/devoluciones');
                  router.refresh();
                }}
              >
                Ir a mis devoluciones
              </button>
            </Alert>
          ) : null}
          <ul className="space-y-2">
            {order.items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">
                  {i.productName} <span className="text-fog">(compraste {i.quantity})</span>
                </span>
                <TextField
                  label="Cantidad"
                  name={`qty-${i.id}`}
                  type="number"
                  min={0}
                  max={i.quantity}
                  defaultValue={0}
                  className="w-24"
                />
              </li>
            ))}
          </ul>
          <SelectField label="Motivo" name="reason" defaultValue="DEFECTIVE">
            {Object.entries(RETURN_REASONS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </SelectField>
          <TextareaField label="Comentario (opcional)" name="note" maxLength={500} />
          <div>
            <label htmlFor="return-evidence" className="mb-1 block text-sm font-medium">
              Fotos o PDF que muestren el problema (opcional)
            </label>
            <input
              id="return-evidence"
              name="evidence"
              type="file"
              multiple
              accept="image/jpeg,image/png,application/pdf"
              className="block text-sm"
            />
            <p className="mt-1 text-[12px] text-fog">
              Hasta {RETURN_EVIDENCE_LIMITS.maxPerSide} archivos de 5 MB. Ayudan a que te respondan
              más rápido.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Volver
            </Button>
            <Button type="submit" loading={pending}>
              Enviar solicitud
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function CancelReturnButton({ returnId }: { returnId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function cancel() {
    setPending(true);
    setError(null);
    try {
      await createApiClient({ app: 'storefront' }).buyer.cancelReturn(returnId);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No pudimos cancelar. Intenta de nuevo.');
    } finally {
      setPending(false);
    }
  }
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button variant="secondary" loading={pending} onClick={() => void cancel()}>
        Cancelar solicitud
      </Button>
      {error ? <span className="text-[12px] text-err-fg">{error}</span> : null}
    </span>
  );
}
