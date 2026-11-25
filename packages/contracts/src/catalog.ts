/** Catálogo e inventario (Fase 2). Contratos compartidos por API, worker y frontends. */

export const ProductStatus = {
  DRAFT: 'DRAFT',
  PENDING_REVIEW: 'PENDING_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type ProductStatus = (typeof ProductStatus)[keyof typeof ProductStatus];

export const ListingStatus = {
  DRAFT: 'DRAFT',
  PENDING_REVIEW: 'PENDING_REVIEW',
  ACTIVE: 'ACTIVE',
  PAUSED: 'PAUSED',
  REJECTED: 'REJECTED',
} as const;
export type ListingStatus = (typeof ListingStatus)[keyof typeof ListingStatus];

export const InventoryMovementType = {
  RECEIPT: 'RECEIPT',
  ADJUSTMENT: 'ADJUSTMENT',
  TRANSFER_IN: 'TRANSFER_IN',
  TRANSFER_OUT: 'TRANSFER_OUT',
  SALE: 'SALE',
  RETURN: 'RETURN',
} as const;
export type InventoryMovementType =
  (typeof InventoryMovementType)[keyof typeof InventoryMovementType];

export const ReservationStatus = {
  ACTIVE: 'ACTIVE',
  CONSUMED: 'CONSUMED',
  RELEASED: 'RELEASED',
  EXPIRED: 'EXPIRED',
} as const;
export type ReservationStatus = (typeof ReservationStatus)[keyof typeof ReservationStatus];

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  DRAFT: 'Borrador',
  PENDING_REVIEW: 'En moderación',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
  ARCHIVED: 'Archivado',
};

export const LISTING_STATUS_LABELS: Record<ListingStatus, string> = {
  DRAFT: 'Borrador',
  PENDING_REVIEW: 'En moderación',
  ACTIVE: 'Activa',
  PAUSED: 'Pausada',
  REJECTED: 'Rechazada',
};

export const MOVEMENT_TYPE_LABELS: Record<InventoryMovementType, string> = {
  RECEIPT: 'Ingreso',
  ADJUSTMENT: 'Ajuste',
  TRANSFER_IN: 'Transferencia (entrada)',
  TRANSFER_OUT: 'Transferencia (salida)',
  SALE: 'Venta',
  RETURN: 'Devolución',
};

/** Reglas de negocio con números (docs/02_BUSINESS_LOGIC.md). */
export const CATALOG_LIMITS = {
  maxVariantsPerProduct: 50,
  maxImagesPerProduct: 8,
  maxImageBytes: 5 * 1024 * 1024,
  /** Existencias disponibles a partir de las cuales se muestra "Últimas unidades". */
  lowStockThreshold: 5,
  /** Precio máximo (S/ 1 000 000,00) para detectar errores de digitación. */
  maxPriceMinor: 100_000_000n,
  maxCategoryDepth: 3,
  reservationDefaultTtlSeconds: 15 * 60,
} as const;

export const ALLOWED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIME)[number];

export type ModerationAction = 'approve' | 'reject' | 'archive';

/** Transiciones válidas de la ficha de producto (moderación). */
export const PRODUCT_TRANSITIONS: Record<ProductStatus, readonly ProductStatus[]> = {
  DRAFT: ['PENDING_REVIEW', 'ARCHIVED'],
  PENDING_REVIEW: ['APPROVED', 'REJECTED', 'ARCHIVED'],
  APPROVED: ['PENDING_REVIEW', 'ARCHIVED'],
  REJECTED: ['PENDING_REVIEW', 'ARCHIVED'],
  ARCHIVED: [],
};

/** Transiciones válidas de una oferta. `ACTIVE` solo la alcanza la moderación o reanudar tras pausa. */
export const LISTING_TRANSITIONS: Record<ListingStatus, readonly ListingStatus[]> = {
  DRAFT: ['PENDING_REVIEW'],
  PENDING_REVIEW: ['ACTIVE', 'REJECTED'],
  ACTIVE: ['PAUSED'],
  PAUSED: ['ACTIVE'],
  REJECTED: ['PENDING_REVIEW'],
};

export const canTransitionProduct = (from: ProductStatus, to: ProductStatus): boolean =>
  PRODUCT_TRANSITIONS[from].includes(to);
export const canTransitionListing = (from: ListingStatus, to: ListingStatus): boolean =>
  LISTING_TRANSITIONS[from].includes(to);

/** Disponibilidad pública: nunca se expone el stock exacto salvo cuando quedan pocas unidades. */
export function publicAvailability(available: number): 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK' {
  if (available <= 0) return 'OUT_OF_STOCK';
  return available <= CATALOG_LIMITS.lowStockThreshold ? 'LOW_STOCK' : 'IN_STOCK';
}

/**
 * Formatea importes en unidad mínima (céntimos) sin usar floats: parte entera y decimales por
 * aritmética de BigInt. Solo PEN por ahora (docs/02: moneda inicial).
 */
export function formatMinor(minor: string | bigint, currency: 'PEN' = 'PEN'): string {
  const value = typeof minor === 'bigint' ? minor : BigInt(minor);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const cents = (abs % 100n).toString().padStart(2, '0');
  const symbol = currency === 'PEN' ? 'S/' : currency;
  return `${negative ? '-' : ''}${symbol} ${whole},${cents}`;
}

/**
 * Convierte el texto "12,50" / "12.5" / "1250" escrito por una persona a céntimos (BigInt como string).
 * Devuelve null si no es un importe válido con a lo sumo 2 decimales.
 */
export function parseSolesToMinor(input: string): string | null {
  const normalized = input.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole = '0', frac = ''] = normalized.split('.');
  return (BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'))).toString();
}

/** Clave estable de una combinación de atributos (clave única por producto). */
export function variantKeyOf(attributes: Record<string, string>): string {
  const entries = Object.entries(attributes)
    .map(([k, v]) => [k.trim().toLowerCase(), v.trim().toLowerCase()] as const)
    .filter(([k, v]) => k && v)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return entries.length ? entries.map(([k, v]) => `${k}=${v}`).join('|') : 'default';
}

export function describeAttributes(attributes: Record<string, string>): string {
  const values = Object.entries(attributes).map(([k, v]) => `${k}: ${v}`);
  return values.length ? values.join(' · ') : 'Única';
}

export function slugify(value: string, max = 60): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}
