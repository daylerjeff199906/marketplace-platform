'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { SessionInfoDto } from '@marketplace/contracts';
import { Alert, Button, DataTable, StatusBadge, TextField } from '@marketplace/ui';

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Ocurrió un error inesperado.');
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

/** Cambio de contraseña y sesiones activas de la cuenta. */
export function SecurityPanel({
  sessions,
  hasPassword = true,
  googleLinked = false,
}: {
  sessions: SessionInfoDto[];
  hasPassword?: boolean;
  googleLinked?: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'seller' }).account;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    const next = String(d.get('next') ?? '');
    if (next !== String(d.get('confirm') ?? '')) {
      setError('La confirmación no coincide con la nueva contraseña.');
      return;
    }
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await api.changePassword(String(d.get('current') ?? ''), next);
      form.reset();
      setNotice('Contraseña actualizada. Cerramos tus otras sesiones.');
      router.refresh();
    } catch (err) {
      setError(msg(err));
    } finally {
      setPending(false);
    }
  }

  async function revoke(id: string) {
    setError(null);
    try {
      await api.revokeSession(id);
      router.refresh();
    } catch (e) {
      setError(msg(e));
    }
  }

  async function revokeOthers() {
    setError(null);
    try {
      const r = await api.revokeOtherSessions();
      setNotice(`Cerraste ${r.revoked} sesión${r.revoked === 1 ? '' : 'es'}.`);
      router.refresh();
    } catch (e) {
      setError(msg(e));
    }
  }

  return (
    <div className="space-y-6">
      {error ? <Alert tone="err">{error}</Alert> : null}
      {notice ? <Alert tone="ok">{notice}</Alert> : null}

      <form
        noValidate
        onSubmit={(e) => void changePassword(e)}
        className="max-w-md space-y-4 rounded-panel border border-cloud bg-snow p-5"
      >
        <h2 className="text-lg font-semibold">
          {hasPassword ? 'Cambiar contraseña' : 'Definir una contraseña'}
        </h2>
        {googleLinked ? (
          <p className="text-[14px] text-steel">
            Entras con tu cuenta de Google.{' '}
            {hasPassword
              ? 'También tienes una contraseña propia como segundo método de acceso.'
              : 'Puedes definir además una contraseña propia como segundo método de acceso.'}
          </p>
        ) : null}
        {hasPassword ? (
          <TextField
            label="Contraseña actual"
            name="current"
            type="password"
            autoComplete="current-password"
            required
          />
        ) : null}
        <TextField
          label="Nueva contraseña"
          name="next"
          type="password"
          autoComplete="new-password"
          minLength={10}
          hint="Mínimo 10 caracteres."
          required
        />
        <TextField
          label="Confirmar nueva contraseña"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
        />
        <Button type="submit" loading={pending}>
          {hasPassword ? 'Actualizar contraseña' : 'Guardar contraseña'}
        </Button>
      </form>

      <section aria-labelledby="sesiones">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="sesiones" className="text-lg font-semibold">
            Sesiones activas
          </h2>
          {sessions.length > 1 ? (
            <Button variant="secondary" onClick={() => void revokeOthers()}>
              Cerrar las demás sesiones
            </Button>
          ) : null}
        </div>
        <DataTable<SessionInfoDto>
          caption="Sesiones activas de tu cuenta"
          rows={sessions}
          rowKey={(s) => s.id}
          empty={<p>Sin sesiones.</p>}
          columns={[
            {
              key: 'd',
              header: 'Dispositivo',
              cell: (s) => (
                <span className="block max-w-[320px] truncate text-[13px]">
                  {s.userAgent ?? 'Desconocido'}
                </span>
              ),
            },
            { key: 'ip', header: 'IP', cell: (s) => s.ip ?? '—' },
            { key: 'c', header: 'Inicio', cell: (s) => fmt(s.createdAt) },
            { key: 'u', header: 'Última actividad', cell: (s) => fmt(s.lastUsedAt) },
            {
              key: 'a',
              header: '',
              cell: (s) =>
                s.current ? (
                  <StatusBadge tone="ok">Esta sesión</StatusBadge>
                ) : (
                  <Button variant="ghost" onClick={() => void revoke(s.id)}>
                    Cerrar
                  </Button>
                ),
            },
          ]}
        />
      </section>
    </div>
  );
}
