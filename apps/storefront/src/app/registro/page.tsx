import type { Metadata } from 'next';
import { RegisterForm } from '@marketplace/ui/auth';
import { AuthCard } from '../../components/auth-card';

export const metadata: Metadata = { title: 'Crear cuenta' };

export default function Page() {
  return (
    <AuthCard
      title="Crea tu cuenta"
      subtitle="Una sola cuenta para todos los negocios de la plataforma."
    >
      <RegisterForm audience="STOREFRONT" />
    </AuthCard>
  );
}
