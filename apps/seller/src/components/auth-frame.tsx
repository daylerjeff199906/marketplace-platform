import type { ReactNode } from 'react';
import { AuthShell } from '@marketplace/ui/auth';
import { getConfig } from '../lib/api';

/** Marco de las pantallas de acceso del panel de negocios (nombre de la plataforma tomado de la configuración). */
export async function AuthFrame({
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
      appName={config?.appName ?? 'dondeki'}
      audience="seller"
      title={title}
      {...(subtitle ? { subtitle } : {})}
      {...(footer ? { footer } : {})}
    >
      {children}
    </AuthShell>
  );
}
