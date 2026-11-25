import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert, Card } from '@marketplace/ui';
import { ResendVerificationSlot } from '../../components/account-parts';
import { LogoutButton } from '../../components/logout-button';
import { ProfileForm } from '../../components/profile-form';
import { getMe } from '../../lib/api';

export const metadata: Metadata = { title: 'Mi cuenta', robots: { index: false } };

export default async function AccountPage() {
  const me = await getMe();
  if (!me) redirect('/ingresar');
  return (
    <div className="mx-auto max-w-[760px] px-4 py-12 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-semibold leading-tight">Mi cuenta</h1>
          <p className="mt-1 text-steel">{me.email}</p>
        </div>
        <LogoutButton />
      </div>
      <div className="mt-8 space-y-6">
        {!me.emailVerified ? (
          <Alert
            tone="warn"
            title="Confirma tu correo electrónico"
            action={<ResendVerificationSlot />}
          >
            Enviamos un enlace a {me.email}. Algunas acciones requieren el correo confirmado.
          </Alert>
        ) : null}
        <Card radius="editorial">
          <h2 className="text-xl font-semibold">Datos personales</h2>
          <div className="mt-4">
            <ProfileForm displayName={me.displayName} phone={me.phone} />
          </div>
        </Card>
        <Card radius="editorial">
          <h2 className="text-xl font-semibold">Compras</h2>
          <ul className="mt-3 space-y-2">
            <li>
              <Link href="/cuenta/pedidos" className="underline underline-offset-2">
                Mis pedidos
              </Link>{' '}
              <span className="text-steel">· seguimiento por vendedor</span>
            </li>
            <li>
              <Link href="/cuenta/devoluciones" className="underline underline-offset-2">
                Mis devoluciones
              </Link>
            </li>
            <li>
              <Link href="/cuenta/direcciones" className="underline underline-offset-2">
                Mis direcciones de entrega
              </Link>
            </li>
            <li>
              <Link href="/carrito" className="underline underline-offset-2">
                Mi carrito
              </Link>
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
