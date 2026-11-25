import type { Metadata } from 'next';
import { ActivateAccountForm } from '@marketplace/ui/auth';
import { AuthFrame } from '../../../components/auth-frame';

export const metadata: Metadata = { title: 'Activar mi cuenta' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <AuthFrame
      title="Activa tu cuenta"
      subtitle="Crea tu contraseña y entra a tu panel para completar tu negocio y publicar tus productos."
    >
      <ActivateAccountForm token={token ?? ''} redirectTo="/dashboard" />
    </AuthFrame>
  );
}
