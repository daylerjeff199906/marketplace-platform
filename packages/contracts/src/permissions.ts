import { MerchantRole, PlatformRole } from './enums.js';

/** Permisos granulares de backoffice. La autorización real se aplica SIEMPRE en el servidor. */
export const PlatformPermission = {
  DASHBOARD_READ: 'dashboard:read',
  MERCHANTS_READ: 'merchants:read',
  MERCHANTS_READ_SENSITIVE: 'merchants:read-sensitive',
  MERCHANTS_REVIEW: 'merchants:review',
  MERCHANTS_SUSPEND: 'merchants:suspend',
  AUDIT_READ: 'audit:read',
  CATALOG_READ: 'catalog:read',
  CATALOG_MODERATE: 'catalog:moderate',
  CATALOG_MANAGE: 'catalog:manage',
  ORDERS_READ: 'orders:read',
  PAYMENTS_READ: 'payments:read',
  PAYMENTS_REFUND: 'payments:refund',
  COMMISSIONS_READ: 'commissions:read',
  COMMISSIONS_MANAGE: 'commissions:manage',
  BILLING_READ: 'billing:read',
  BILLING_MANAGE: 'billing:manage',
  SHIPMENTS_READ: 'shipments:read',
  RETURNS_READ: 'returns:read',
  RETURNS_MANAGE: 'returns:manage',
} as const;
export type PlatformPermission = (typeof PlatformPermission)[keyof typeof PlatformPermission];

const P = PlatformPermission;

export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformRole, readonly PlatformPermission[]> = {
  SUPER_ADMIN: Object.values(P),
  OPERATIONS_ADMIN: [
    P.DASHBOARD_READ,
    P.MERCHANTS_READ,
    P.MERCHANTS_READ_SENSITIVE,
    P.MERCHANTS_REVIEW,
    P.MERCHANTS_SUSPEND,
    P.AUDIT_READ,
    P.CATALOG_READ,
    P.CATALOG_MODERATE,
    P.CATALOG_MANAGE,
    P.ORDERS_READ,
    P.PAYMENTS_READ,
    P.COMMISSIONS_READ,
    P.BILLING_READ,
    P.BILLING_MANAGE,
    P.SHIPMENTS_READ,
    P.RETURNS_READ,
    P.RETURNS_MANAGE,
  ],
  FINANCE_ADMIN: [
    P.DASHBOARD_READ,
    P.MERCHANTS_READ,
    P.MERCHANTS_READ_SENSITIVE,
    P.AUDIT_READ,
    P.CATALOG_READ,
    P.ORDERS_READ,
    P.PAYMENTS_READ,
    P.PAYMENTS_REFUND,
    P.COMMISSIONS_READ,
    P.COMMISSIONS_MANAGE,
    P.BILLING_READ,
    P.BILLING_MANAGE,
    P.RETURNS_READ,
  ],
  CATALOG_MODERATOR: [
    P.DASHBOARD_READ,
    P.MERCHANTS_READ,
    P.CATALOG_READ,
    P.CATALOG_MODERATE,
    P.CATALOG_MANAGE,
  ],
  SUPPORT_AGENT: [
    P.DASHBOARD_READ,
    P.MERCHANTS_READ,
    P.CATALOG_READ,
    P.ORDERS_READ,
    P.PAYMENTS_READ,
    P.BILLING_READ,
    P.SHIPMENTS_READ,
    P.RETURNS_READ,
    P.RETURNS_MANAGE,
  ],
  READ_ONLY: [
    P.DASHBOARD_READ,
    P.MERCHANTS_READ,
    P.CATALOG_READ,
    P.ORDERS_READ,
    P.PAYMENTS_READ,
    P.COMMISSIONS_READ,
    P.BILLING_READ,
    P.SHIPMENTS_READ,
    P.RETURNS_READ,
  ],
};

export function platformRoleHas(
  role: PlatformRole | null | undefined,
  permission: PlatformPermission,
): boolean {
  return role ? PLATFORM_ROLE_PERMISSIONS[role].includes(permission) : false;
}

/** Permisos dentro de un Merchant (scope de comercio). */
export const MerchantPermission = {
  MERCHANT_READ: 'merchant:read',
  MERCHANT_UPDATE: 'merchant:update',
  MERCHANT_SUBMIT: 'merchant:submit',
  TAX_UPDATE: 'tax:update',
  TEAM_READ: 'team:read',
  TEAM_MANAGE: 'team:manage',
  CATALOG_READ: 'catalog:read',
  CATALOG_WRITE: 'catalog:write',
  INVENTORY_READ: 'inventory:read',
  INVENTORY_WRITE: 'inventory:write',
  WAREHOUSE_MANAGE: 'warehouse:manage',
  ORDERS_READ: 'orders:read',
  ORDERS_FULFILL: 'orders:fulfill',
  SHIPPING_MANAGE: 'shipping:manage',
  PAYMENTS_READ: 'payments:read',
  PAYMENTS_CONNECT: 'payments:connect',
  COMMISSIONS_READ: 'commissions:read',
  BILLING_READ: 'billing:read',
  RETURNS_MANAGE: 'returns:manage',
  CUSTOMERS_READ: 'customers:read',
  CUSTOMERS_WRITE: 'customers:write',
  SUPPLIERS_READ: 'suppliers:read',
  SUPPLIERS_WRITE: 'suppliers:write',
  PURCHASES_READ: 'purchases:read',
  PURCHASES_WRITE: 'purchases:write',
  SALES_READ: 'sales:read',
  SALES_WRITE: 'sales:write',
  SALES_CANCEL: 'sales:cancel',
} as const;
export type MerchantPermission = (typeof MerchantPermission)[keyof typeof MerchantPermission];

const M = MerchantPermission;

export const MERCHANT_ROLE_PERMISSIONS: Record<MerchantRole, readonly MerchantPermission[]> = {
  OWNER: Object.values(M),
  MANAGER: [
    M.MERCHANT_READ,
    M.MERCHANT_UPDATE,
    M.TEAM_READ,
    M.CATALOG_READ,
    M.CATALOG_WRITE,
    M.INVENTORY_READ,
    M.INVENTORY_WRITE,
    M.WAREHOUSE_MANAGE,
    M.ORDERS_READ,
    M.ORDERS_FULFILL,
    M.SHIPPING_MANAGE,
    M.PAYMENTS_READ,
    M.COMMISSIONS_READ,
    M.BILLING_READ,
    M.RETURNS_MANAGE,
    M.CUSTOMERS_READ,
    M.CUSTOMERS_WRITE,
    M.SUPPLIERS_READ,
    M.SUPPLIERS_WRITE,
    M.PURCHASES_READ,
    M.PURCHASES_WRITE,
    M.SALES_READ,
    M.SALES_WRITE,
    M.SALES_CANCEL,
  ],
  // docs/07: el personal de stock opera inventario pero no edita fichas ni almacenes.
  // El personal de bodega prepara y despacha pedidos, sin acceso a tarifas ni a datos financieros.
  STAFF: [
    M.MERCHANT_READ,
    M.CATALOG_READ,
    M.INVENTORY_READ,
    M.INVENTORY_WRITE,
    M.ORDERS_READ,
    M.ORDERS_FULFILL,
    M.RETURNS_MANAGE,
    M.CUSTOMERS_READ,
    // El personal de bodega recibe la mercadería; no administra proveedores.
    M.SUPPLIERS_READ,
    M.PURCHASES_READ,
    M.PURCHASES_WRITE,
    // Quien atiende el mostrador registra ventas; anularlas es decisión del propietario o el gerente.
    M.SALES_READ,
    M.SALES_WRITE,
  ],
};

export function merchantRoleHas(
  role: MerchantRole | null | undefined,
  permission: MerchantPermission,
): boolean {
  return role ? MERCHANT_ROLE_PERMISSIONS[role].includes(permission) : false;
}
