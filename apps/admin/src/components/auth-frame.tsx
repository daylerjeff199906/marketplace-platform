import type { ReactNode } from 'react';
import { AuthShell } from '@marketplace/ui/auth';
import { getConfig } from '../lib/api';

/** Marco de las pantallas de acceso del backoffice. */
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
      appName={`${config?.appName ?? 'sumatia'} · Admin`}
      audience="admin"
      title={title}
      {...(subtitle ? { subtitle } : {})}
      {...(footer ? { footer } : {})}
    >
      {children}
    </AuthShell>
  );
}
