import type { Metadata } from 'next';
import { VerifyEmailStatus } from '@marketplace/ui/auth';
import { AuthCard } from '../../components/auth-card';

export const metadata: Metadata = { title: 'Confirmar correo', robots: { index: false } };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <AuthCard title="Confirmar correo">
      <VerifyEmailStatus token={token ?? ''} audience="STOREFRONT" nextHref="/cuenta" />
    </AuthCard>
  );
}
