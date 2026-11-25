import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, buttonClasses } from '@marketplace/ui';
import { AcceptInvitation } from '../../components/accept-invitation';
import { serverApi } from '../../lib/api';

export const metadata: Metadata = { title: 'Invitación al equipo', robots: { index: false } };

type Props = { searchParams: Promise<{ token?: string }> };

/** Aceptar una invitación exige ingresar con el MISMO correo al que se envió. */
export default async function InvitationPage({ searchParams }: Props) {
  const { token } = await searchParams;
  let email: string | null = null;
  try {
    email = (await (await serverApi()).me.get()).email;
  } catch {
    email = null;
  }
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-[28px] font-semibold leading-tight">Invitación al equipo</h1>
      {!token ? (
        <Alert tone="err" className="mt-6">
          El enlace no es válido. Pide una nueva invitación al propietario del comercio.
        </Alert>
      ) : !email ? (
        <div className="mt-6 space-y-4">
          <p className="text-steel">
            Para aceptar la invitación, ingresa (o crea tu cuenta) con el correo al que se envió y
            vuelve a abrir este enlace.
          </p>
          <div className="flex gap-2">
            <Link href="/ingresar" className={buttonClasses('primary')}>
              Ingresar
            </Link>
            <Link href="/registro" className={buttonClasses('secondary')}>
              Crear cuenta
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          <p className="text-steel">
            Vas a aceptar la invitación con la cuenta <strong>{email}</strong>.
          </p>
          <AcceptInvitation token={token} />
        </div>
      )}
    </main>
  );
}
