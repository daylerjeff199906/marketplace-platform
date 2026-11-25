'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { SHIPMENT_EVENT_STATUSES } from '@marketplace/contracts';
import { Alert, Button, SelectField, TextField } from '@marketplace/ui';

/** Seguimiento manual del envío: cada novedad que registras la ve el comprador en su pedido. */
export function TrackingForm({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    setPending(true);
    setError(null);
    try {
      await createApiClient({ app: 'seller' }).seller.addTrackingEvent(orderId, {
        status: String(d.get('status')),
        message: String(d.get('message') ?? '').trim() || null,
      });
      form.reset();
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos registrar la novedad.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-3">
      {error ? <Alert tone="err">{error}</Alert> : null}
      <SelectField label="Novedad" name="status" defaultValue="IN_TRANSIT">
        {Object.entries(SHIPMENT_EVENT_STATUSES).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </SelectField>
      <TextField label="Detalle (opcional)" name="message" maxLength={300} />
      <Button type="submit" variant="secondary" loading={pending}>
        Registrar novedad
      </Button>
    </form>
  );
}
