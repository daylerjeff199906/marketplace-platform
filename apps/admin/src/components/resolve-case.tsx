'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Alert, Button, Dialog, TextareaField } from '@marketplace/ui';

/** Cierra un caso de conciliación dejando la resolución por escrito (queda en auditoría). */
export function ResolveCaseButton({ caseId }: { caseId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const resolution = String(new FormData(e.currentTarget).get('resolution') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      await createApiClient({ app: 'admin' }).admin.resolveCase(caseId, resolution);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ocurrió un error inesperado.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Resolver
      </Button>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title="Resolver caso de conciliación"
        description="Describe qué se hizo (por ejemplo, reembolso al comprador o ajuste acordado). Un caso resuelto no se reabre."
      >
        <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="err">{error}</Alert> : null}
          <TextareaField
            label="Resolución (obligatoria)"
            name="resolution"
            required
            minLength={5}
            maxLength={500}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Marcar como resuelto
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
