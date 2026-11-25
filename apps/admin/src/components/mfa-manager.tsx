'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { MfaStatusDto } from '@marketplace/contracts';
import { Alert, Button, PasswordField, StatusBadge, TextField } from '@marketplace/ui';
import { MfaEnrollFlow } from '@marketplace/ui/auth';

const api = createApiClient({ app: 'admin' });

const toError = (e: unknown) =>
  e instanceof ApiError
    ? e
    : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado. Intenta de nuevo.');

/** Seguridad de la cuenta del personal: activar, regenerar códigos de recuperación y (si la política lo permite) desactivar. */
export function MfaManager({ status }: { status: MfaStatusDto }) {
  const router = useRouter();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState<'regen' | 'disable' | null>(null);
  const [justEnabled, setJustEnabled] = useState(false);

  async function regenerate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const code = String(new FormData(form).get('code') ?? '').trim();
    setPending('regen');
    setError(null);
    try {
      setCodes((await api.auth.mfa.regenerateCodes(code)).recoveryCodes);
      form.reset();
      router.refresh();
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(null);
    }
  }

  async function disable(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    setPending('disable');
    setError(null);
    try {
      await api.auth.mfa.disable({
        password: String(d.get('password') ?? ''),
        code: String(d.get('code') ?? '').trim(),
      });
      router.refresh();
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(null);
    }
  }

  if (!status.enrolled) {
    return (
      <section aria-labelledby="mfa-title" className="max-w-xl space-y-4">
        <div className="flex items-center gap-3">
          <h2 id="mfa-title" className="text-[18px] font-semibold">
            Verificación en dos pasos
          </h2>
          {justEnabled ? (
            <StatusBadge tone="ok">Activa</StatusBadge>
          ) : (
            <StatusBadge tone="warn">Desactivada</StatusBadge>
          )}
        </div>
        <p className="text-sm text-steel">
          Protege el panel con un código de tu app autenticadora además de tu contraseña.
        </p>
        <MfaEnrollFlow onDone={() => router.refresh()} onEnabled={() => setJustEnabled(true)} />
      </section>
    );
  }

  return (
    <section aria-labelledby="mfa-title" className="max-w-xl space-y-6">
      <div className="flex items-center gap-3">
        <h2 id="mfa-title" className="text-[18px] font-semibold">
          Verificación en dos pasos
        </h2>
        <StatusBadge tone="ok">Activa</StatusBadge>
      </div>
      {error ? (
        <Alert tone="err" title="No pudimos completar la acción">
          {error.message}
        </Alert>
      ) : null}

      <div className="space-y-3 rounded-card border border-cloud bg-snow p-5">
        <h3 className="font-medium">Códigos de recuperación</h3>
        <p className="text-sm text-steel">
          Te quedan <strong>{status.recoveryCodesLeft}</strong> códigos sin usar. Generar nuevos
          invalida los anteriores.
        </p>
        {codes ? (
          <>
            <ul
              aria-label="Códigos de recuperación nuevos"
              className="grid grid-cols-2 gap-2 rounded-card border border-cloud bg-paper p-4 font-mono text-[15px]"
            >
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <p className="text-sm text-steel">Guárdalos ahora: no volverán a mostrarse.</p>
          </>
        ) : null}
        <form method="post" onSubmit={regenerate} className="flex items-end gap-2" noValidate>
          <div className="flex-1">
            <TextField
              label="Código de tu app"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              required
              placeholder="000 000"
            />
          </div>
          <Button type="submit" variant="secondary" loading={pending === 'regen'}>
            Generar nuevos
          </Button>
        </form>
      </div>

      {status.required ? (
        <p className="text-sm text-steel">
          La plataforma exige la verificación en dos pasos para el personal, por lo que no se puede
          desactivar. Si pierdes tu dispositivo y tus códigos, pide a infraestructura que
          restablezca tu acceso.
        </p>
      ) : (
        <form
          method="post"
          onSubmit={disable}
          className="space-y-3 rounded-card border border-cloud bg-snow p-5"
          noValidate
        >
          <h3 className="font-medium">Desactivar</h3>
          <p className="text-sm text-steel">
            Se cerrarán tus otras sesiones. Necesitas tu contraseña y un código vigente.
          </p>
          <PasswordField
            label="Contraseña"
            name="password"
            autoComplete="current-password"
            required
          />
          <TextField
            label="Código de tu app"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            required
            placeholder="000 000"
          />
          <Button type="submit" variant="danger" loading={pending === 'disable'}>
            Desactivar verificación
          </Button>
        </form>
      )}
    </section>
  );
}
