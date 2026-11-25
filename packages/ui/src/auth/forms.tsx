'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, createApiClient, type ClientApp } from '@marketplace/api-client';
import type { SessionAudience } from '@marketplace/contracts';
import { Alert } from '../feedback';
import { CheckboxField, PasswordField, TextField } from '../forms';
import { Button, buttonClasses } from '../primitives';

type PublicAudience = Exclude<SessionAudience, 'ADMIN'>;
const APP_BY_AUDIENCE: Record<SessionAudience, ClientApp> = {
  STOREFRONT: 'storefront',
  SELLER: 'seller',
  ADMIN: 'admin',
};

const GOOGLE_ERRORS: Record<string, string> = {
  google_invalid: 'No pudimos completar el ingreso con Google. Inténtalo de nuevo.',
  google_unverified_email: 'Google no confirmó tu correo electrónico, así que no podemos usarlo.',
  google_blocked: 'Esta cuenta está deshabilitada. Contacta a soporte.',
  google_unavailable: 'El ingreso con Google no está disponible por ahora.',
  google_invite_only:
    'Las cuentas de negocio se crean por invitación. Pide tu enlace de activación al equipo de la plataforma.',
};

/**
 * «Continuar con Google». Solo aparece si la API lo tiene activo (`/public/config`). Es una navegación completa:
 * la API redirige a Google, valida la respuesta en el servidor y vuelve con la sesión ya abierta. El backoffice no la usa.
 */
export function GoogleSignIn({
  audience,
  returnTo,
  lead = false,
}: {
  audience: PublicAudience;
  returnTo: string;
  /** true: va antes del formulario (botón y luego «o con tu correo»); false: después, con «o» arriba. */
  lead?: boolean;
}) {
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/v1/public/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((c: { googleSignIn?: boolean } | null) => alive && setEnabled(Boolean(c?.googleSignIn)))
      .catch(() => undefined);
    const code = new URLSearchParams(window.location.search).get('error');
    // Fuera del cuerpo síncrono del efecto: lee la URL (sistema externo) una vez montado.
    if (code?.startsWith('google_'))
      void Promise.resolve().then(
        () => alive && setError(GOOGLE_ERRORS[code] ?? GOOGLE_ERRORS.google_invalid!),
      );
    return () => {
      alive = false;
    };
  }, []);
  if (!enabled && !error) return null;
  const href = `/api/v1/auth/google/start?audience=${audience}&returnTo=${encodeURIComponent(returnTo)}`;
  return (
    <div className={lead ? 'mb-6 space-y-4' : 'mt-6 space-y-4'}>
      {error ? <Alert tone="err">{error}</Alert> : null}
      {enabled ? (
        <>
          {lead ? null : <OrDivider label="o" />}
          <a href={href} className={buttonClasses('secondary', 'md', 'w-full gap-2')}>
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.9 2.4 30.4 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"
              />
              <path
                fill="#FBBC05"
                d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"
              />
            </svg>
            Continuar con Google
          </a>
          {lead ? <OrDivider label="o con tu correo" /> : null}
        </>
      ) : null}
    </div>
  );
}

function OrDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 text-[13px] text-fog" aria-hidden="true">
      <span className="h-px flex-1 bg-cloud" />
      {label}
      <span className="h-px flex-1 bg-cloud" />
    </div>
  );
}

function useSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e
          : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado. Intenta de nuevo.'),
      );
    } finally {
      setPending(false);
    }
  }
  return { pending, error, run, setError };
}

const field = (error: ApiError | null, name: string) => error?.fieldErrors[name]?.[0];

function FormError({ error }: { error: ApiError | null }) {
  if (!error) return null;
  return (
    <Alert
      tone="err"
      title={error.status === 0 ? 'Sin conexión' : 'No pudimos completar la acción'}
    >
      {error.message}
    </Alert>
  );
}

export function LoginForm({
  audience,
  redirectTo,
  forgotHref = '/olvide-clave',
  registerHref,
}: {
  audience: SessionAudience;
  redirectTo: string;
  /** null oculta el enlace (p. ej. backoffice: las credenciales de staff las gestiona un super administrador). */
  forgotHref?: string | null;
  registerHref?: string;
}) {
  const router = useRouter();
  const { pending, error, run } = useSubmit();
  const api = createApiClient({ app: APP_BY_AUDIENCE[audience] });

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void run(async () => {
      const me = await api.auth.login({
        email: String(data.get('email')),
        password: String(data.get('password')),
        audience,
      });
      // Backoffice con verificación en dos pasos: antes de operar hay que superar (o configurar) el segundo factor.
      router.replace(me.mfaState !== 'ok' ? '/verificacion' : redirectTo);
      router.refresh();
    });
  }

  return (
    <>
      {audience !== 'ADMIN' ? (
        <GoogleSignIn audience={audience} returnTo={redirectTo} lead />
      ) : null}
      <form method="post" onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormError error={error} />
        <TextField
          label="Correo electrónico"
          name="email"
          type="email"
          autoComplete="email"
          required
          error={field(error, 'email')}
        />
        <PasswordField
          label="Contraseña"
          name="password"
          autoComplete="current-password"
          required
          error={field(error, 'password')}
        />
        {forgotHref !== null ? (
          <div className="-mt-1 text-right text-sm">
            <Link
              href={forgotHref}
              className="text-steel underline underline-offset-2 hover:text-obsidian"
            >
              Olvidé mi contraseña
            </Link>
          </div>
        ) : null}
        <Button type="submit" loading={pending} className="w-full">
          Ingresar
        </Button>
        {registerHref ? (
          <p className="text-center text-sm text-steel">
            ¿Aún no tienes cuenta?{' '}
            <Link
              href={registerHref}
              className="font-medium text-obsidian underline underline-offset-2"
            >
              Crear una cuenta
            </Link>
          </p>
        ) : null}
      </form>
    </>
  );
}

export function RegisterForm({
  audience,
  loginHref = '/ingresar',
}: {
  audience: PublicAudience;
  loginHref?: string;
}) {
  const { pending, error, run } = useSubmit();
  const [done, setDone] = useState<string | null>(null);
  const api = createApiClient({ app: APP_BY_AUDIENCE[audience] });

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void run(async () => {
      await api.auth.register({
        email: String(data.get('email')),
        password: String(data.get('password')),
        displayName: String(data.get('displayName')),
        audience,
      });
      setDone(String(data.get('email')));
    });
  }

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="ok" title="Revisa tu correo">
          Si <strong>{done}</strong> es válido, enviamos un enlace para confirmar tu cuenta. Puedes
          iniciar sesión mientras tanto; algunas acciones requieren el correo confirmado.
        </Alert>
        <Link href={loginHref} className={buttonClasses('primary', 'md', 'w-full')}>
          Ir a iniciar sesión
        </Link>
      </div>
    );
  }

  return (
    <>
      <GoogleSignIn
        audience={audience}
        returnTo={audience === 'SELLER' ? '/onboarding' : '/cuenta'}
        lead
      />
      <form method="post" onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormError error={error} />
        <TextField
          label="Nombre completo"
          name="displayName"
          autoComplete="name"
          required
          error={field(error, 'displayName')}
        />
        <TextField
          label="Correo electrónico"
          name="email"
          type="email"
          autoComplete="email"
          required
          error={field(error, 'email')}
        />
        <PasswordField
          label="Contraseña"
          name="password"
          autoComplete="new-password"
          required
          minLength={10}
          hint="Mínimo 10 caracteres."
          error={field(error, 'password')}
        />
        <Button type="submit" loading={pending} className="w-full">
          Crear cuenta
        </Button>
        <p className="text-center text-sm text-steel">
          ¿Ya tienes cuenta?{' '}
          <Link href={loginHref} className="font-medium text-obsidian underline underline-offset-2">
            Ingresar
          </Link>
        </p>
      </form>
    </>
  );
}

export function ForgotPasswordForm({
  audience,
  loginHref = '/ingresar',
}: {
  audience: SessionAudience;
  loginHref?: string;
}) {
  const { pending, error, run } = useSubmit();
  const [sent, setSent] = useState(false);
  const api = createApiClient({ app: APP_BY_AUDIENCE[audience] });

  if (sent) {
    return (
      <div className="space-y-4">
        <Alert tone="ok" title="Solicitud recibida">
          Si la cuenta existe, enviaremos instrucciones al correo registrado. El enlace vence en 30
          minutos.
        </Alert>
        <Link href={loginHref} className={buttonClasses('secondary', 'md', 'w-full')}>
          Volver a ingresar
        </Link>
      </div>
    );
  }
  return (
    <form
      method="post"
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        void run(async () => {
          await api.auth.forgot({ email: String(data.get('email')), audience });
          setSent(true);
        });
      }}
    >
      <FormError error={error} />
      <TextField
        label="Correo electrónico"
        name="email"
        type="email"
        autoComplete="email"
        required
        error={field(error, 'email')}
      />
      <Button type="submit" loading={pending} className="w-full">
        Enviar instrucciones
      </Button>
    </form>
  );
}

export function ResetPasswordForm({
  token,
  audience,
  loginHref = '/ingresar',
}: {
  token: string;
  audience: SessionAudience;
  loginHref?: string;
}) {
  const { pending, error, run } = useSubmit();
  const [done, setDone] = useState(false);
  const api = createApiClient({ app: APP_BY_AUDIENCE[audience] });

  if (!token)
    return (
      <Alert tone="err" title="Enlace incompleto">
        Solicita un nuevo enlace de recuperación.
      </Alert>
    );
  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="ok" title="Contraseña actualizada">
          Cerramos tus sesiones anteriores por seguridad. Ya puedes ingresar con tu nueva
          contraseña.
        </Alert>
        <Link href={loginHref} className={buttonClasses('primary', 'md', 'w-full')}>
          Ingresar
        </Link>
      </div>
    );
  }
  return (
    <form
      method="post"
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        void run(async () => {
          await api.auth.reset({ token, password: String(data.get('password')) });
          setDone(true);
        });
      }}
    >
      <FormError error={error} />
      <PasswordField
        label="Nueva contraseña"
        name="password"
        autoComplete="new-password"
        required
        minLength={10}
        hint="Mínimo 10 caracteres."
        error={field(error, 'password')}
      />
      <Button type="submit" loading={pending} className="w-full">
        Guardar contraseña
      </Button>
    </form>
  );
}

export function VerifyEmailStatus({
  token,
  audience,
  nextHref,
}: {
  token: string;
  audience: PublicAudience;
  nextHref: string;
}) {
  const [state, setState] = useState<'loading' | 'ok' | 'error'>(token ? 'loading' : 'error');
  const [message, setMessage] = useState('El enlace está incompleto.');
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    createApiClient({ app: APP_BY_AUDIENCE[audience] })
      .auth.verifyEmail(token)
      .then(() => setState('ok'))
      .catch((e: unknown) => {
        setMessage(e instanceof ApiError ? e.message : 'No pudimos verificar el enlace.');
        setState('error');
      });
  }, [token, audience]);

  let content: ReactNode;
  if (state === 'loading') content = <Alert title="Verificando tu correo…" />;
  else if (state === 'ok')
    content = (
      <Alert tone="ok" title="Correo confirmado">
        Tu cuenta quedó verificada.
      </Alert>
    );
  else
    content = (
      <Alert tone="err" title="No pudimos confirmar tu correo">
        {message} Inicia sesión y solicita un nuevo enlace.
      </Alert>
    );
  return (
    <div className="space-y-4" aria-live="polite">
      {content}
      {state !== 'loading' ? (
        <Link href={nextHref} className={buttonClasses('primary', 'md', 'w-full')}>
          Continuar
        </Link>
      ) : null}
    </div>
  );
}

/** Reenvío del correo de verificación (usuarios con sesión y correo sin confirmar). */
export function ResendVerification({ audience }: { audience: PublicAudience }) {
  const { pending, error, run } = useSubmit();
  const [sent, setSent] = useState(false);
  const api = createApiClient({ app: APP_BY_AUDIENCE[audience] });
  if (sent)
    return <p className="text-sm text-ok-fg">Enviamos un nuevo enlace. Revisa tu bandeja.</p>;
  return (
    <div>
      {error ? <p className="mb-2 text-sm text-err-fg">{error.message}</p> : null}
      <Button
        size="sm"
        variant="secondary"
        loading={pending}
        onClick={() =>
          void run(async () => {
            await api.auth.resendVerification(audience);
            setSent(true);
          })
        }
      >
        Reenviar correo de confirmación
      </Button>
    </div>
  );
}

/**
 * Activación de una cuenta de negocio creada por el administrador. Saluda al titular con los datos del enlace,
 * le pide su contraseña y lo deja dentro de su panel.
 */
type SetupPreview = { displayName: string; email: string; businesses: string[] };

export function ActivateAccountForm({ token, redirectTo }: { token: string; redirectTo: string }) {
  const router = useRouter();
  const { pending, error, run } = useSubmit();
  const [mismatch, setMismatch] = useState<string | undefined>();
  const [termsError, setTermsError] = useState<string | undefined>();
  const [preview, setPreview] = useState<
    { state: 'loading' } | { state: 'error'; message: string } | ({ state: 'ok' } & SetupPreview)
  >(token ? { state: 'loading' } : { state: 'error', message: 'El enlace está incompleto.' });
  const api = createApiClient({ app: 'seller' });

  useEffect(() => {
    if (!token) return;
    let alive = true;
    createApiClient({ app: 'seller' })
      .auth.setupPreview(token)
      .then((p) => alive && setPreview({ state: 'ok', ...p }))
      .catch((e: unknown) => {
        if (!alive) return;
        setPreview({
          state: 'error',
          message: e instanceof ApiError ? e.message : 'No pudimos validar el enlace.',
        });
      });
    return () => {
      alive = false;
    };
  }, [token]);

  if (preview.state === 'loading') return <Alert title="Validando tu enlace…" />;
  if (preview.state === 'error')
    return (
      <div className="space-y-4">
        <Alert tone="err" title="Este enlace ya no sirve">
          {preview.message} Pide uno nuevo al equipo de la plataforma.
        </Alert>
        <Link href="/ingresar" className={buttonClasses('secondary', 'md', 'w-full')}>
          Ir a iniciar sesión
        </Link>
      </div>
    );

  return (
    <form
      method="post"
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const password = String(data.get('password'));
        if (password !== String(data.get('confirm'))) {
          setMismatch('Las contraseñas no coinciden.');
          return;
        }
        setMismatch(undefined);
        if (data.get('acceptTerms') !== 'on') {
          setTermsError('Debes aceptar los términos para continuar.');
          return;
        }
        setTermsError(undefined);
        void run(async () => {
          await api.auth.setupAccount({ token, password, acceptTerms: true });
          router.replace(redirectTo);
          router.refresh();
        });
      }}
    >
      <div className="rounded-card border border-cloud bg-paper p-4 text-sm">
        <p className="font-medium">{preview.displayName}</p>
        <p className="text-steel">{preview.email}</p>
        {preview.businesses.length > 0 ? (
          <p className="mt-2 text-steel">
            Negocio: <span className="text-obsidian">{preview.businesses.join(', ')}</span>
          </p>
        ) : null}
      </div>
      <FormError error={error} />
      <PasswordField
        label="Crea tu contraseña"
        name="password"
        autoComplete="new-password"
        required
        minLength={10}
        hint="Mínimo 10 caracteres."
        error={field(error, 'password')}
      />
      <PasswordField
        label="Repite tu contraseña"
        name="confirm"
        autoComplete="new-password"
        required
        error={mismatch}
      />
      <CheckboxField
        name="acceptTerms"
        label="Acepto los términos y condiciones para vendedores y la política de tratamiento de datos."
        error={termsError}
      />
      <Button type="submit" loading={pending} className="w-full">
        Activar y entrar a mi panel
      </Button>
    </form>
  );
}
