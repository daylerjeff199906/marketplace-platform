import type { Metadata } from 'next';
import Link from 'next/link';
import { whatsappLink } from '@marketplace/contracts';
import { buttonClasses } from '@marketplace/ui';
import { RegisterForm } from '@marketplace/ui/auth';
import { AuthFrame } from '../../../components/auth-frame';
import { getConfig } from '../../../lib/api';

export const metadata: Metadata = { title: 'Crear cuenta de negocio' };

const STEPS = [
  'Escríbenos y cuéntanos de tu negocio.',
  'Creamos tu cuenta y te enviamos un enlace de activación.',
  'Creas tu contraseña, subes tus productos con precios y los publicas.',
];

export default async function Page() {
  const config = await getConfig();
  if (config?.sellerSignup === 'invite') {
    const wa = config.platformWhatsapp
      ? whatsappLink(
          config.platformWhatsapp,
          `Hola, quiero publicar mi negocio en ${config.appName}.`,
        )
      : null;
    return (
      <AuthFrame
        title="Las cuentas se crean por invitación"
        subtitle="Así cuidamos la calidad de los negocios que se muestran."
        footer={
          <Link href="/ingresar" className="font-medium text-obsidian underline underline-offset-2">
            ← Ya tengo cuenta: ingresar
          </Link>
        }
      >
        <ol className="space-y-4 text-[15px]">
          {STEPS.map((text, i) => (
            <li key={text} className="flex gap-3">
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-pill bg-obsidian text-[13px] font-medium text-snow">
                {i + 1}
              </span>
              <span>{text}</span>
            </li>
          ))}
        </ol>
        {wa ? (
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses('primary', 'md', 'mt-7 w-full')}
          >
            Escribir por WhatsApp
          </a>
        ) : (
          <p className="mt-7 rounded-card border border-cloud bg-paper p-4 text-[14px] text-steel">
            Contacta al equipo de la plataforma para recibir tu enlace de activación.
          </p>
        )}
      </AuthFrame>
    );
  }
  return (
    <AuthFrame
      title="Crea tu cuenta"
      subtitle="Primero tu usuario; luego completas los datos de tu negocio y la plataforma los revisa. Después subes tus productos y los publicas."
    >
      <RegisterForm audience="SELLER" />
    </AuthFrame>
  );
}
