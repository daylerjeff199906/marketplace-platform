'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import type { MfaSetupDto } from '@marketplace/contracts';
import { Alert } from '../feedback';
import { TextField } from '../forms';
import { Button } from '../primitives';

const api = createApiClient({ app: 'admin' });

function toApiError(e: unknown): ApiError {
  return e instanceof ApiError
    ? e
    : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado. Intenta de nuevo.');
}

function ErrorAlert({ error }: { error: ApiError | null }) {
  if (!error) return null;
  return (
    <Alert tone="err" title={error.status === 0 ? 'Sin conexión' : 'No pudimos verificarlo'}>
      {error.message}
    </Alert>
  );
}

/** Secreto en grupos de 4 para teclearlo sin equivocarse. */
const groupSecret = (secret: string) => secret.replace(/(.{4})/g, '$1 ').trim();

/**
 * Desafío del segundo factor al iniciar sesión: el código de 6 dígitos de la app autenticadora o, si se perdió el
 * dispositivo, un código de recuperación (de un solo uso).
 */
export function MfaChallengeForm({ redirectTo }: { redirectTo: string }) {
  const router = useRouter();
  const [recovery, setRecovery] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get('code') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      const res = await api.auth.mfa.verify(recovery ? { recoveryCode: value } : { code: value });
      if (res.recoveryCodeUsed) {
        setNotice(
          `Usaste un código de recuperación. Te quedan ${res.recoveryCodesLeft}; genera nuevos desde Seguridad.`,
        );
        // Deja ver el aviso un instante antes de entrar al panel.
        await new Promise((r) => setTimeout(r, 1800));
      }
      router.replace(redirectTo);
      router.refresh();
    } catch (err) {
      setError(toApiError(err));
      setPending(false);
    }
  }

  async function signOut() {
    await api.auth.logout().catch(() => undefined);
    router.replace('/ingresar');
    router.refresh();
  }

  return (
    <form method="post" onSubmit={onSubmit} className="space-y-4" noValidate>
      <ErrorAlert error={error} />
      {notice ? <Alert tone="warn">{notice}</Alert> : null}
      {recovery ? (
        <TextField
          key="recovery"
          label="Código de recuperación"
          name="code"
          autoComplete="off"
          required
          placeholder="XXXXX-XXXXX"
          hint="Cada código sirve una sola vez."
        />
      ) : (
        <TextField
          key="totp"
          label="Código de 6 dígitos"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          maxLength={7}
          placeholder="000 000"
          hint="Ábrelo en tu app autenticadora (Google Authenticator, Authy, 1Password…)."
        />
      )}
      <Button type="submit" loading={pending} className="w-full">
        Verificar
      </Button>
      <div className="flex items-center justify-between text-sm text-steel">
        <button
          type="button"
          onClick={() => {
            setRecovery((v) => !v);
            setError(null);
          }}
          className="underline underline-offset-2 hover:text-obsidian"
        >
          {recovery ? 'Usar mi app autenticadora' : 'Usar un código de recuperación'}
        </button>
        <button
          type="button"
          onClick={() => void signOut()}
          className="underline underline-offset-2 hover:text-obsidian"
        >
          Salir
        </button>
      </div>
    </form>
  );
}

/**
 * Configuración del segundo factor en tres pasos: generar el secreto → confirmarlo con un primer código → guardar los
 * códigos de recuperación (se muestran una sola vez). Sirve tanto para el enrolamiento obligatorio como voluntario.
 */
export function MfaEnrollFlow({
  onDone,
  onEnabled,
}: {
  onDone: () => void;
  /** Se llama en cuanto el factor queda activo (antes de guardar los códigos de recuperación). */
  onEnabled?: () => void;
}) {
  const [setup, setSetup] = useState<MfaSetupDto | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState<'secret' | 'codes' | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function begin() {
    setPending(true);
    setError(null);
    try {
      setSetup(await api.auth.mfa.setup());
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      setCodes((await api.auth.mfa.enable(code)).recoveryCodes);
      onEnabled?.();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setPending(false);
    }
  }

  function copy(kind: 'secret' | 'codes', text: string) {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    });
  }

  function download(list: string[]) {
    const body = `Códigos de recuperación — ${setup?.issuer ?? ''} (${setup?.account ?? ''})\nCada código sirve una sola vez.\n\n${list.join('\n')}\n`;
    const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'codigos-de-recuperacion.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  if (codes) {
    return (
      <div className="space-y-4">
        <Alert tone="ok" title="Verificación en dos pasos activada">
          Guarda estos códigos en un lugar seguro. Si pierdes tu teléfono, son la única forma de
          entrar sin la app. <strong>No volverán a mostrarse.</strong>
        </Alert>
        <ul
          aria-label="Códigos de recuperación"
          className="grid grid-cols-2 gap-2 rounded-card border border-cloud bg-paper p-4 font-mono text-[15px]"
        >
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => copy('codes', codes.join('\n'))}>
            {copied === 'codes' ? 'Copiados' : 'Copiar'}
          </Button>
          <Button variant="secondary" onClick={() => download(codes)}>
            Descargar .txt
          </Button>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={saved}
            onChange={(e) => setSaved(e.target.checked)}
            className="mt-1"
          />
          Ya guardé mis códigos de recuperación.
        </label>
        <Button className="w-full" disabled={!saved} onClick={onDone}>
          Continuar
        </Button>
      </div>
    );
  }

  if (!setup) {
    return (
      <div className="space-y-4">
        <ErrorAlert error={error} />
        <p className="text-sm text-steel">
          Necesitas una app autenticadora en tu teléfono (Google Authenticator, Microsoft
          Authenticator, Authy o 1Password). Te pediremos un código de 6 dígitos cada vez que
          ingreses.
        </p>
        <Button className="w-full" loading={pending} onClick={() => void begin()}>
          Comenzar
        </Button>
      </div>
    );
  }

  return (
    <form method="post" onSubmit={confirm} className="space-y-4" noValidate>
      <ErrorAlert error={error} />
      <ol className="list-decimal space-y-3 pl-5 text-sm text-steel">
        <li>
          En tu app autenticadora agrega una cuenta con <strong>clave manual</strong> e ingresa este
          secreto (o{' '}
          <a href={setup.otpauthUri} className="underline underline-offset-2">
            ábrelo directamente en tu teléfono
          </a>
          ):
          <div className="mt-2 flex items-center gap-2">
            <code
              data-testid="mfa-secret"
              className="block flex-1 rounded-input border border-mist bg-paper px-3 py-2 text-[15px] tracking-wider text-obsidian"
            >
              {groupSecret(setup.secret)}
            </code>
            <Button type="button" variant="secondary" onClick={() => copy('secret', setup.secret)}>
              {copied === 'secret' ? 'Copiado' : 'Copiar'}
            </Button>
          </div>
        </li>
        <li>Escribe el código de 6 dígitos que muestra la app para confirmar.</li>
      </ol>
      <TextField
        label="Código de 6 dígitos"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        maxLength={7}
        placeholder="000 000"
      />
      <Button type="submit" loading={pending} className="w-full">
        Activar verificación
      </Button>
    </form>
  );
}

/** Enrolamiento obligatorio: al terminar entra al panel. */
export function MfaEnrollRedirect({ redirectTo }: { redirectTo: string }) {
  const router = useRouter();
  return (
    <MfaEnrollFlow
      onDone={() => {
        router.replace(redirectTo);
        router.refresh();
      }}
    />
  );
}
