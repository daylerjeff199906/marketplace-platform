import type { NavGroup } from '@marketplace/ui';

/** Navegación del panel de vendedor (docs/07_SELLER_PANEL.md). `pending` = módulo de una fase posterior. */
export const SELLER_NAV: NavGroup[] = [
  { label: 'Resumen', items: [{ href: '/dashboard', label: 'Dashboard' }] },
  {
    label: 'Catálogo',
    items: [
      { href: '/products', label: 'Publicaciones' },
      { href: '/products/bulk', label: 'Carga masiva' },
      { href: '/inventory', label: 'Inventario' },
      { href: '/warehouses', label: 'Almacenes' },
      { href: '/purchases', label: 'Compras' },
    ],
  },
  {
    label: 'Contactos',
    items: [
      { href: '/customers', label: 'Clientes' },
      { href: '/suppliers', label: 'Proveedores' },
    ],
  },
  {
    label: 'Ventas',
    items: [
      { href: '/sales', label: 'Ventas directas' },
      { href: '/orders', label: 'Pedidos' },
      { href: '/returns', label: 'Devoluciones' },
      { href: '/payments', label: 'Pagos' },
      { href: '/commissions', label: 'Comisiones' },
      { href: '/settlements', label: 'Liquidaciones', pending: true },
      { href: '/billing', label: 'Facturación' },
      { href: '/reports', label: 'Reportes' },
    ],
  },
  {
    label: 'Configuración',
    items: [
      { href: '/settings/store', label: 'Mi tienda' },
      { href: '/settings/shipping', label: 'Envíos' },
      { href: '/settings/tax', label: 'Datos fiscales' },
      { href: '/settings/changes', label: 'Titular y RUC' },
      { href: '/settings/verification', label: 'Verificación' },
      { href: '/settings/documents', label: 'Documentos' },
      { href: '/settings/team', label: 'Equipo' },
      { href: '/settings/payments', label: 'Cuenta de cobro' },
      { href: '/settings/security', label: 'Seguridad' },
      { href: '/help', label: 'Ayuda' },
    ],
  },
];

/** Rutas que solo tienen sentido con venta en línea; en modo vitrina no se muestran en el menú. */
const ONLINE_ONLY = new Set([
  '/orders',
  '/returns',
  '/payments',
  '/commissions',
  '/settlements',
  '/billing',
  '/reports',
  '/settings/shipping',
  '/settings/tax',
  '/settings/changes',
  '/settings/payments',
]);

export function navFor(salesMode: 'catalog' | 'online'): NavGroup[] {
  if (salesMode === 'online') return SELLER_NAV;
  return SELLER_NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => !ONLINE_ONLY.has(i.href)),
  })).filter((g) => g.items.length > 0);
}

export const PENDING_PHASES: Record<string, { title: string; phase: string; description: string }> =
  {
    settlements: {
      title: 'Liquidaciones',
      phase: 'Fase 5 (facturación y operación)',
      description: 'Estimados y liquidaciones confirmadas por el proveedor de pagos.',
    },
  };
