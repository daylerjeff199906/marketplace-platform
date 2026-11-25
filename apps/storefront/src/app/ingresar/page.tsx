import type { Metadata } from 'next';
import { LoginForm } from '@marketplace/ui/auth';
import { AuthCard } from '../../components/auth-card';

export const metadata: Metadata = { title: 'Ingresar' };

/** Solo rutas internas ("/algo"): evita redirecciones abiertas hacia otros sitios. */
function safeNext(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  return v && /^\/(?!\/)[\w\-./?=&%]*$/.test(v) ? v : '/cuenta';
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { next } = await searchParams;
  return (
    <AuthCard
      title="Te damos la bienvenida"
      subtitle="Ingresa a tu cuenta para guardar y seguir tus pedidos."
    >
      <LoginForm audience="STOREFRONT" redirectTo={safeNext(next)} registerHref="/registro" />
    </AuthCard>
  );
}
