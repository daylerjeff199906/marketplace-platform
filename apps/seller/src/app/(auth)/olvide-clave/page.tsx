import type { Metadata } from 'next';
import Link from 'next/link';
import { ForgotPasswordForm } from '@marketplace/ui/auth';
import { AuthFrame } from '../../../components/auth-frame';

export const metadata: Metadata = { title: 'Recuperar contraseña' };

export default function Page() {
  return (
    <AuthFrame
      title="Recupera tu contraseña"
      subtitle="Escribe el correo de tu cuenta y te enviaremos un enlace para crear una nueva."
      footer={
        <Link href="/ingresar" className="font-medium text-obsidian underline underline-offset-2">
          ← Volver a ingresar
        </Link>
      }
    >
      <ForgotPasswordForm audience="SELLER" />
    </AuthFrame>
  );
}
