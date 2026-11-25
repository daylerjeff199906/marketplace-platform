import { PlatformPermission, platformRoleHas, type PlatformRole } from '@marketplace/contracts';
import type { NavGroup } from '@marketplace/ui';

interface Item {
  href: string;
  label: string;
  pending?: boolean;
  permission?: PlatformPermission;
}

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: 'Resumen',
    items: [
      { href: '/dashboard', label: 'Dashboard', permission: PlatformPermission.DASHBOARD_READ },
    ],
  },
  {
    label: 'Comercios',
    items: [
      {
        href: '/merchants/applications',
        label: 'Solicitudes',
        permission: PlatformPermission.MERCHANTS_READ,
      },
      {
        href: '/merchants/changes',
        label: 'Cambios de RUC y titular',
        permission: PlatformPermission.MERCHANTS_READ,
      },
      { href: '/merchants', label: 'Comercios', permission: PlatformPermission.MERCHANTS_READ },
    ],
  },
  {
    label: 'Catálogo',
    items: [
      {
        href: '/catalog/products',
        label: 'Productos',
        permission: PlatformPermission.CATALOG_READ,
      },
      {
        href: '/catalog/categories',
        label: 'Categorías',
        permission: PlatformPermission.CATALOG_READ,
      },
      { href: '/catalog/brands', label: 'Marcas', permission: PlatformPermission.CATALOG_READ },
      {
        href: '/catalog/listings/moderation',
        label: 'Moderación de ofertas',
        permission: PlatformPermission.CATALOG_READ,
      },
    ],
  },
  {
    label: 'Operaciones',
    items: [
      { href: '/orders', label: 'Pedidos', permission: PlatformPermission.ORDERS_READ },
      { href: '/checkouts', label: 'Checkouts', permission: PlatformPermission.ORDERS_READ },
      { href: '/shipments', label: 'Despachos', permission: PlatformPermission.SHIPMENTS_READ },
      { href: '/returns', label: 'Devoluciones', permission: PlatformPermission.RETURNS_READ },
    ],
  },
  {
    label: 'Finanzas',
    items: [
      { href: '/payments', label: 'Pagos', permission: PlatformPermission.PAYMENTS_READ },
      {
        href: '/payments/reconciliation',
        label: 'Conciliación',
        permission: PlatformPermission.PAYMENTS_READ,
      },
      {
        href: '/commissions',
        label: 'Comisiones',
        permission: PlatformPermission.COMMISSIONS_READ,
      },
      { href: '/ledger', label: 'Libro contable', permission: PlatformPermission.PAYMENTS_READ },
      { href: '/settlements', label: 'Liquidaciones', pending: true },
    ],
  },
  {
    label: 'Tributación',
    items: [
      {
        href: '/billing/invoices',
        label: 'Comprobantes',
        permission: PlatformPermission.BILLING_READ,
      },
      { href: '/billing/issuers', label: 'Emisores', permission: PlatformPermission.BILLING_READ },
      {
        href: '/billing/providers',
        label: 'Proveedores',
        permission: PlatformPermission.BILLING_READ,
      },
    ],
  },
  {
    label: 'Soporte',
    items: [
      { href: '/support/cases', label: 'Casos', pending: true },
      { href: '/audit', label: 'Auditoría', permission: PlatformPermission.AUDIT_READ },
    ],
  },
  {
    label: 'Configuración',
    items: [
      { href: '/settings/platform', label: 'Plataforma', pending: true },
      { href: '/settings/shipping', label: 'Envíos', pending: true },
      { href: '/settings/staff', label: 'Personal', pending: true },
      { href: '/settings/integrations', label: 'Integraciones', pending: true },
    ],
  },
];

/** Menú filtrado por permisos (la API vuelve a validar cada acción). */
export function adminNav(role: PlatformRole | null): NavGroup[] {
  return GROUPS.map((g) => ({
    label: g.label,
    items: g.items
      .filter((i) => !i.permission || platformRoleHas(role, i.permission))
      .map(({ href, label, pending }) => ({ href, label, ...(pending ? { pending } : {}) })),
  })).filter((g) => g.items.length > 0);
}

export const PENDING_PHASES: Record<string, { title: string; phase: string }> = {
  settlements: { title: 'Liquidaciones', phase: 'Fase 5' },
  'support/cases': { title: 'Casos de soporte', phase: 'Fase 5' },
  'settings/platform': { title: 'Configuración de plataforma', phase: 'Fase 6' },
  'settings/shipping': { title: 'Tarifas de envío (plataforma)', phase: 'Fase 6' },
  'settings/staff': { title: 'Personal interno', phase: 'Fase 6' },
  'settings/integrations': { title: 'Integraciones', phase: 'Fase 5' },
};
