import type { Metadata } from 'next';
import { ForgotPasswordForm } from '@marketplace/ui/auth';
import { AuthCard } from '../../components/auth-card';

export const metadata: Metadata = { title: 'Recuperar contraseña' };

export default function Page() {
  return (
    <AuthCard title="Recuperar contraseña" subtitle="Te enviaremos un enlace para crear una nueva.">
      <ForgotPasswordForm audience="STOREFRONT" />
    </AuthCard>
  );
}
