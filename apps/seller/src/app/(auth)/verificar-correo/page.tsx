import type { Metadata } from 'next';
import { VerifyEmailStatus } from '@marketplace/ui/auth';
import { AuthFrame } from '../../../components/auth-frame';

export const metadata: Metadata = { title: 'Confirmar correo' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <AuthFrame title="Confirma tu correo">
      <VerifyEmailStatus token={token ?? ''} audience="SELLER" nextHref="/dashboard" />
    </AuthFrame>
  );
}
