import type { Metadata } from 'next';
import Link from 'next/link';
import { ForgotPasswordForm } from '@marketplace/ui/auth';
import { AuthFrame } from '../../../components/auth-frame';

export const metadata: Metadata = { title: 'Recuperar contraseña' };

export default function Page() {
  return (
    <AuthFrame
      title="Recupera tu contraseña"
      subtitle="Escribe tu correo de administración y te enviaremos un enlace si la cuenta existe."
      footer={
        <Link href="/ingresar" className="font-medium text-obsidian underline underline-offset-2">
          ← Volver a ingresar
        </Link>
      }
    >
      <ForgotPasswordForm audience="ADMIN" />
    </AuthFrame>
  );
}
