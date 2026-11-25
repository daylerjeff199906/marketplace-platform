import type { Metadata } from 'next';
import Link from 'next/link';
import { LoginForm } from '@marketplace/ui/auth';
import { AuthFrame } from '../../../components/auth-frame';

export const metadata: Metadata = { title: 'Ingresar' };

export default function Page() {
  return (
    <AuthFrame
      title="Ingresa al panel"
      subtitle="Acceso restringido al personal de la plataforma."
      footer={
        <p>
          ¿Sin acceso? Las credenciales del personal las gestiona un super administrador.{' '}
          <Link
            href="/olvide-clave"
            className="font-medium text-obsidian underline underline-offset-2"
          >
            Recuperar contraseña
          </Link>
        </p>
      }
    >
      <LoginForm audience="ADMIN" redirectTo="/dashboard" forgotHref="/olvide-clave" />
    </AuthFrame>
  );
}
