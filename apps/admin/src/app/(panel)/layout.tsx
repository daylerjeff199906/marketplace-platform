import type { ReactNode } from 'react';
import { AppShell } from '@marketplace/ui';
import { PLATFORM_ROLE_LABELS } from '@marketplace/contracts';
import { getConfig, requireAdmin } from '../../lib/api';
import { adminNav } from '../../lib/nav';

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const [me, config] = await Promise.all([requireAdmin(), getConfig()]);
  return (
    <AppShell
      app="admin"
      brand={config?.appName ?? 'dondeki'}
      badge="Admin"
      nav={adminNav(me.platformRole)}
      userMenu={[
        { href: '/security', label: 'Seguridad' },
        { href: '/audit', label: 'Auditoría' },
      ]}
      user={{
        name: me.displayName,
        detail: me.platformRole ? PLATFORM_ROLE_LABELS[me.platformRole] : '',
      }}
    >
      {children}
    </AppShell>
  );
}
