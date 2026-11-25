import type { Metadata } from 'next';
import Link from 'next/link';
import { LoginForm } from '@marketplace/ui/auth';
import { AuthFrame } from '../../../components/auth-frame';
import { getConfig } from '../../../lib/api';

export const metadata: Metadata = { title: 'Ingresar' };

export default async function Page() {
  const config = await getConfig();
  const invite = config?.sellerSignup === 'invite';
  return (
    <AuthFrame
      title="Ingresa a tu panel"
      subtitle="Administra tu negocio, tus productos y tu vitrina."
      footer={
        invite ? (
          <p>
            ¿Tu negocio aún no tiene cuenta? Las cuentas se crean por invitación.{' '}
            <Link
              href="/registro"
              className="font-medium text-obsidian underline underline-offset-2"
            >
              Cómo pedir acceso
            </Link>
          </p>
        ) : undefined
      }
    >
      <LoginForm
        audience="SELLER"
        redirectTo="/dashboard"
        {...(invite ? {} : { registerHref: '/registro' })}
      />
    </AuthFrame>
  );
}
