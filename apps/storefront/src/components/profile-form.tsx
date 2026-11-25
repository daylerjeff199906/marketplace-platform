'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { Alert, Button, TextField } from '@marketplace/ui';

export function ProfileForm({ displayName, phone }: { displayName: string; phone: string | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    setSaved(false);
    try {
      const rawPhone = String(data.get('phone') ?? '').trim();
      await createApiClient({ app: 'storefront' }).me.update({
        displayName: String(data.get('displayName')),
        phone: rawPhone === '' ? null : rawPhone,
      });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado.'),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error ? (
        <Alert tone="err" title="No pudimos guardar">
          {error.message}
        </Alert>
      ) : null}
      {saved ? <Alert tone="ok" title="Cambios guardados" /> : null}
      <TextField
        label="Nombre"
        name="displayName"
        defaultValue={displayName}
        required
        error={error?.fieldErrors.displayName?.[0]}
      />
      <TextField
        label="Teléfono"
        name="phone"
        type="tel"
        defaultValue={phone ?? ''}
        autoComplete="tel"
        error={error?.fieldErrors.phone?.[0]}
      />
      <Button type="submit" loading={pending}>
        Guardar cambios
      </Button>
    </form>
  );
}
