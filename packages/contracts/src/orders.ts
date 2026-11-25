/** Carrito, checkout y pedidos por vendedor (Fase 3). Contratos compartidos. */

export const CartStatus = { ACTIVE: 'ACTIVE', CONVERTED: 'CONVERTED' } as const;
export type CartStatus = (typeof CartStatus)[keyof typeof CartStatus];

export const CheckoutStatus = {
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  PARTIALLY_PAID: 'PARTIALLY_PAID',
  PAID: 'PAID',
  CANCELED: 'CANCELED',
  EXPIRED: 'EXPIRED',
} as const;
export type CheckoutStatus = (typeof CheckoutStatus)[keyof typeof CheckoutStatus];

export const SellerOrderStatus = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  PAID: 'PAID',
  PREPARING: 'PREPARING',
  SHIPPED: 'SHIPPED',
  DELIVERED: 'DELIVERED',
  CANCELED: 'CANCELED',
  EXPIRED: 'EXPIRED',
} as const;
export type SellerOrderStatus = (typeof SellerOrderStatus)[keyof typeof SellerOrderStatus];

export const CHECKOUT_STATUS_LABELS: Record<CheckoutStatus, string> = {
  PAYMENT_PENDING: 'Pago pendiente',
  PARTIALLY_PAID: 'Pagado parcialmente',
  PAID: 'Pagado',
  CANCELED: 'Cancelado',
  EXPIRED: 'Expirado',
};

export const SELLER_ORDER_STATUS_LABELS: Record<SellerOrderStatus, string> = {
  PENDING_PAYMENT: 'Pago pendiente',
  PAID: 'Pagado',
  PREPARING: 'En preparación',
  SHIPPED: 'Despachado',
  DELIVERED: 'Entregado',
  CANCELED: 'Cancelado',
  EXPIRED: 'Expirado',
};

/**
 * Ciclo del pedido por vendedor (docs/02). `PAID` solo lo fijará la confirmación de un pago real (Fase 4):
 * ningún actor puede saltarse el cobro. Los caminos de cancelación/devolución son flujos propios.
 */
export const SELLER_ORDER_TRANSITIONS: Record<SellerOrderStatus, readonly SellerOrderStatus[]> = {
  PENDING_PAYMENT: ['PAID', 'CANCELED', 'EXPIRED'],
  PAID: ['PREPARING'],
  PREPARING: ['SHIPPED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELED: [],
  EXPIRED: [],
};

export const canTransitionOrder = (from: SellerOrderStatus, to: SellerOrderStatus): boolean =>
  SELLER_ORDER_TRANSITIONS[from].includes(to);

/** Estados en los que el vendedor ya puede ver los datos de entrega del comprador (pedido cobrado). */
export const ORDER_FULFILLABLE_STATUSES: readonly SellerOrderStatus[] = [
  'PAID',
  'PREPARING',
  'SHIPPED',
  'DELIVERED',
];

export const CHECKOUT_LIMITS = {
  maxQuantityPerLine: 20,
  maxCartLines: 50,
  maxAddresses: 10,
  /** Tiempo para completar el pago antes de liberar el stock reservado. */
  reservationTtlSeconds: 30 * 60,
  /** IGV vigente (18 %): los precios minoristas se publican con IGV incluido. */
  igvRateNumerator: 18n,
  igvRateDenominator: 118n,
} as const;

/**
 * IGV contenido en un importe con impuesto incluido: total × 18 / 118, redondeo half-up en céntimos,
 * solo con BigInt (sin floats). Es una cifra informativa: el emisor tributario y el tratamiento fiscal
 * real de cada comercio los define la Fase 5 (docs/09).
 */
export function includedIgvMinor(totalMinor: bigint): bigint {
  const num =
    totalMinor * CHECKOUT_LIMITS.igvRateNumerator * 2n + CHECKOUT_LIMITS.igvRateDenominator;
  return num / (CHECKOUT_LIMITS.igvRateDenominator * 2n);
}

/** Departamento (2 primeros dígitos del ubigeo INEI): 15 = Lima, 07 = Callao. */
export const departmentOfUbigeo = (ubigeo: string): string => ubigeo.slice(0, 2);

/** Departamentos del Perú (código INEI) para las tarifas manuales de envío del MVP. */
export const PERU_DEPARTMENTS: Record<string, string> = {
  '01': 'Amazonas',
  '02': 'Áncash',
  '03': 'Apurímac',
  '04': 'Arequipa',
  '05': 'Ayacucho',
  '06': 'Cajamarca',
  '07': 'Callao',
  '08': 'Cusco',
  '09': 'Huancavelica',
  '10': 'Huánuco',
  '11': 'Ica',
  '12': 'Junín',
  '13': 'La Libertad',
  '14': 'Lambayeque',
  '15': 'Lima',
  '16': 'Loreto',
  '17': 'Madre de Dios',
  '18': 'Moquegua',
  '19': 'Pasco',
  '20': 'Piura',
  '21': 'Puno',
  '22': 'San Martín',
  '23': 'Tacna',
  '24': 'Tumbes',
  '25': 'Ucayali',
};
