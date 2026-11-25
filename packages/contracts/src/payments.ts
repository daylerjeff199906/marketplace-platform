/** Pagos, comisiones, libro contable y reembolsos (Fase 4). Contratos y cálculos puros compartidos. */

export const PaymentProviderName = { FAKE: 'fake', MERCADOPAGO: 'mercadopago' } as const;
export type PaymentProviderName = (typeof PaymentProviderName)[keyof typeof PaymentProviderName];

/** Máquina de estados del intento de pago (docs/08). */
export const PaymentIntentStatus = {
  CREATED: 'CREATED',
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  FAILED: 'FAILED',
  CANCELED: 'CANCELED',
  PARTIALLY_REFUNDED: 'PARTIALLY_REFUNDED',
  REFUNDED: 'REFUNDED',
  CHARGEBACK: 'CHARGEBACK',
} as const;
export type PaymentIntentStatus = (typeof PaymentIntentStatus)[keyof typeof PaymentIntentStatus];

export const PAYMENT_STATUS_LABELS: Record<PaymentIntentStatus, string> = {
  CREATED: 'Creado',
  PENDING: 'Pendiente',
  APPROVED: 'Aprobado',
  FAILED: 'Rechazado',
  CANCELED: 'Cancelado',
  PARTIALLY_REFUNDED: 'Reembolso parcial',
  REFUNDED: 'Reembolsado',
  CHARGEBACK: 'Contracargo',
};

/** Estados desde los que un intento puede seguir recibiendo confirmaciones del proveedor. */
export const PAYMENT_OPEN_STATUSES: readonly PaymentIntentStatus[] = ['CREATED', 'PENDING'];
/** Estados que implican dinero realmente cobrado. */
export const PAYMENT_CAPTURED_STATUSES: readonly PaymentIntentStatus[] = [
  'APPROVED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'CHARGEBACK',
];

export const PAYMENT_TRANSITIONS: Record<PaymentIntentStatus, readonly PaymentIntentStatus[]> = {
  CREATED: ['PENDING', 'APPROVED', 'FAILED', 'CANCELED'],
  PENDING: ['APPROVED', 'FAILED', 'CANCELED'],
  // FAILED/CANCELED son terminales: un nuevo intento reemplaza al anterior (docs/08: FAILED no pasa a APPROVED).
  FAILED: [],
  CANCELED: [],
  APPROVED: ['PARTIALLY_REFUNDED', 'REFUNDED', 'CHARGEBACK'],
  PARTIALLY_REFUNDED: ['PARTIALLY_REFUNDED', 'REFUNDED', 'CHARGEBACK'],
  REFUNDED: [],
  CHARGEBACK: [],
};
export const canTransitionPayment = (from: PaymentIntentStatus, to: PaymentIntentStatus): boolean =>
  PAYMENT_TRANSITIONS[from].includes(to);

export const ConnectionStatus = {
  CONNECTED: 'CONNECTED',
  REVOKED: 'REVOKED',
  EXPIRED: 'EXPIRED',
} as const;
export type ConnectionStatus = (typeof ConnectionStatus)[keyof typeof ConnectionStatus];
export const CONNECTION_STATUS_LABELS: Record<ConnectionStatus, string> = {
  CONNECTED: 'Conectada',
  REVOKED: 'Revocada',
  EXPIRED: 'Expirada',
};

export const RefundStatus = { COMPLETED: 'COMPLETED', FAILED: 'FAILED' } as const;
export type RefundStatus = (typeof RefundStatus)[keyof typeof RefundStatus];

export const CommissionStatus = {
  PENDING: 'PENDING',
  ACCRUED: 'ACCRUED',
  PARTIALLY_REVERSED: 'PARTIALLY_REVERSED',
  REVERSED: 'REVERSED',
} as const;
export type CommissionStatus = (typeof CommissionStatus)[keyof typeof CommissionStatus];
export const COMMISSION_STATUS_LABELS: Record<CommissionStatus, string> = {
  PENDING: 'Calculada (sin cobro)',
  ACCRUED: 'Devengada',
  PARTIALLY_REVERSED: 'Revertida parcialmente',
  REVERSED: 'Revertida',
};

export const ReconciliationType = {
  LATE_PAYMENT: 'LATE_PAYMENT',
  AMOUNT_MISMATCH: 'AMOUNT_MISMATCH',
  MERCHANT_MISMATCH: 'MERCHANT_MISMATCH',
  UNKNOWN_CHARGE: 'UNKNOWN_CHARGE',
} as const;
export type ReconciliationType = (typeof ReconciliationType)[keyof typeof ReconciliationType];
export const RECONCILIATION_TYPE_LABELS: Record<ReconciliationType, string> = {
  LATE_PAYMENT: 'Pago aprobado tras vencer la reserva',
  AMOUNT_MISMATCH: 'Importe o moneda distintos al esperado',
  MERCHANT_MISMATCH: 'Cuenta del proveedor distinta a la del comercio',
  UNKNOWN_CHARGE: 'Cobro sin pedido asociado',
};

export const LedgerAccountKind = {
  PROVIDER_RECEIVABLE: 'PROVIDER_RECEIVABLE',
  MERCHANT_EXPECTED: 'MERCHANT_EXPECTED',
  PLATFORM_FEE_REVENUE: 'PLATFORM_FEE_REVENUE',
} as const;
export type LedgerAccountKind = (typeof LedgerAccountKind)[keyof typeof LedgerAccountKind];
export const LEDGER_ACCOUNT_LABELS: Record<LedgerAccountKind, string> = {
  PROVIDER_RECEIVABLE: 'Por liquidar por el proveedor de pagos',
  MERCHANT_EXPECTED: 'Importe esperado para el comercio (no es saldo retirable)',
  PLATFORM_FEE_REVENUE: 'Comisión de la plataforma',
};

export const PAYMENT_LIMITS = {
  /** Si un pago sigue PENDING y se actualizó hace menos de esto, la reserva no se libera aún. */
  pendingGraceSeconds: 15 * 60,
  maxCommissionRateBps: 5_000,
} as const;

/* ---------------- Cálculos puros (BigInt, sin floats) ---------------- */

const half = (num: bigint, den: bigint): bigint => (num * 2n + den) / (den * 2n);

/**
 * Comisión del marketplace: base × tasa (puntos básicos) + cargo fijo, redondeo half-up en céntimos y tope
 * en la base (nunca supera lo vendido). La base la define la política (hoy: subtotal de productos, sin envío).
 */
export function computeCommissionMinor(
  baseMinor: bigint,
  rateBps: number,
  fixedFeeMinor: bigint = 0n,
): bigint {
  if (baseMinor <= 0n) return 0n;
  const fee = half(baseMinor * BigInt(rateBps), 10_000n) + fixedFeeMinor;
  return fee > baseMinor ? baseMinor : fee;
}

/**
 * Parte de la comisión que se revierte en un reembolso: proporcional al importe devuelto. El reembolso que
 * completa el total devuelve EXACTAMENTE lo que quede por revertir (sin deriva de redondeo).
 */
export function commissionReversalMinor(input: {
  feeMinor: bigint;
  grossMinor: bigint;
  refundMinor: bigint;
  alreadyRefundedMinor: bigint;
  alreadyReversedMinor: bigint;
}): bigint {
  const { feeMinor, grossMinor, refundMinor, alreadyRefundedMinor, alreadyReversedMinor } = input;
  const remaining = feeMinor - alreadyReversedMinor;
  if (remaining <= 0n || grossMinor <= 0n) return 0n;
  if (alreadyRefundedMinor + refundMinor >= grossMinor) return remaining;
  const proportional = half(feeMinor * refundMinor, grossMinor);
  return proportional > remaining ? remaining : proportional;
}

/** "12.50" (punto decimal) para proveedores que exigen decimales; solo aritmética de BigInt. */
export function minorToDecimalString(minor: bigint): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  return `${negative ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

/** Inverso estricto de `minorToDecimalString`: null si el texto no es un importe con ≤ 2 decimales. */
export function decimalStringToMinor(text: string | number): string | null {
  const s = String(text).trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return null;
  const [whole = '0', frac = ''] = s.split('.');
  return (BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'))).toString();
}
