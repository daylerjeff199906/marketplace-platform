import type { Metadata } from 'next';
import { ResetPasswordForm } from '@marketplace/ui/auth';
import { AuthCard } from '../../components/auth-card';

export const metadata: Metadata = { title: 'Nueva contraseña', robots: { index: false } };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <AuthCard title="Nueva contraseña">
      <ResetPasswordForm token={token ?? ''} audience="STOREFRONT" />
    </AuthCard>
  );
}
