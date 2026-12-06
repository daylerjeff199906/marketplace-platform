import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell } from '@marketplace/ui';
import { MERCHANT_ROLE_LABELS } from '@marketplace/contracts';
import { MerchantSwitcher } from '../../components/merchant-switcher';
import { navFor } from '../../lib/nav';
import { getConfig, requireMerchant, serverApi, STOREFRONT_URL } from '../../lib/api';

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const { me, merchant } = await requireMerchant();
  // El panel operativo es para comercios aprobados (o suspendidos, que conservan acceso a su histórico).
  if (merchant.status === 'DRAFT' || merchant.status === 'NEEDS_INFO') redirect('/onboarding');
  if (merchant.status === 'IN_REVIEW' || merchant.status === 'REJECTED')
    redirect('/onboarding/status');

  const config = await getConfig();
  const unread = await (
    await serverApi()
  ).seller
    .notifications()
    .then((n) => n.unreadCount)
    .catch(() => 0);
  return (
    <AppShell
      app="seller"
      brand={config?.appName ?? 'dondeki'}
      badge="Mi negocio"
      nav={navFor(config?.salesMode ?? 'online')}
      user={{ name: me.displayName, detail: MERCHANT_ROLE_LABELS[merchant.myRole] }}
      headerSlot={<MerchantSwitcher memberships={me.memberships} activeId={merchant.id} />}
      notifications={{ href: '/notifications', unread }}
      userMenu={[
        { href: '/settings/store', label: 'Mi tienda' },
        { href: '/settings/verification', label: 'Verificación' },
        { href: '/settings/team', label: 'Equipo' },
        { href: '/settings/security', label: 'Seguridad de la cuenta' },
        { href: '/help', label: 'Ayuda' },
        ...(merchant.publicStoreEnabled
          ? [
              {
                href: `${STOREFRONT_URL}/tiendas/${merchant.slug}`,
                label: 'Ver mi tienda pública',
                external: true,
              },
            ]
          : []),
      ]}
    >
      {children}
    </AppShell>
  );
}
