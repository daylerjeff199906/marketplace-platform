import type { ReactNode } from 'react';
import { AuthShell } from '@marketplace/ui/auth';
import { getConfig } from '../lib/api';

/** Marco de las pantallas de acceso del comprador, dentro de la cabecera y el pie de la tienda. */
export async function AuthCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const config = await getConfig();
  return (
    <AuthShell
      embedded
      appName={config?.appName ?? 'dondeki'}
      audience="buyer"
      title={title}
      {...(subtitle ? { subtitle } : {})}
      {...(footer ? { footer } : {})}
    >
      {children}
    </AuthShell>
  );
}
