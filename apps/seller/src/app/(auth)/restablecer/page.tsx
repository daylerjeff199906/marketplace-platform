import type { Metadata } from 'next';
import { ResetPasswordForm } from '@marketplace/ui/auth';
import { AuthFrame } from '../../../components/auth-frame';

export const metadata: Metadata = { title: 'Nueva contraseña' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <AuthFrame
      title="Crea tu nueva contraseña"
      subtitle="Elige una contraseña segura; cerraremos tus sesiones anteriores."
    >
      <ResetPasswordForm token={token ?? ''} audience="SELLER" />
    </AuthFrame>
  );
}
