/**
 * Cálculo de envío por peso y volumen (V10). Reglas puras, sin red ni base de datos, para que servidor y pruebas
 * usen exactamente lo mismo. Todo en enteros: gramos, centímetros y unidad mínima de moneda (nunca float).
 */

/** Peso volumétrico estándar de mensajería: 5 000 cm³ equivalen a 1 kg. */
export const VOLUMETRIC_CM3_PER_KG = 5000;

export const SHIPPING_LIMITS = {
  /** Peso que se asume por unidad cuando la variante no declara el suyo (editable por comercio). */
  defaultItemGrams: 500,
  maxItemGrams: 1_000_000,
  maxDimensionCm: 500,
  maxRateWeightGrams: 1_000_000,
} as const;

export interface ShippableLine {
  quantity: number;
  weightGrams: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
}

/** Gramos facturables de una unidad: el mayor entre el peso real y el volumétrico (si hay medidas completas). */
export function unitBillableGrams(
  line: Omit<ShippableLine, 'quantity'>,
  defaultItemGrams: number = SHIPPING_LIMITS.defaultItemGrams,
): number {
  const real = line.weightGrams ?? defaultItemGrams;
  const hasDims = line.lengthCm && line.widthCm && line.heightCm;
  // 1 cm³ = 1000 / 5000 g = 0,2 g de peso volumétrico; se redondea hacia arriba por unidad.
  const volumetric = hasDims
    ? Math.ceil((line.lengthCm! * line.widthCm! * line.heightCm! * 1000) / VOLUMETRIC_CM3_PER_KG)
    : 0;
  return Math.max(real, volumetric);
}

/** Gramos facturables totales de un pedido de un comercio. */
export function billableGrams(
  lines: readonly ShippableLine[],
  defaultItemGrams: number = SHIPPING_LIMITS.defaultItemGrams,
): number {
  return lines.reduce((sum, l) => sum + unitBillableGrams(l, defaultItemGrams) * l.quantity, 0);
}

export interface RateRule {
  priceMinor: bigint;
  freeOverMinor: bigint | null;
  /** Peso que cubre el precio base. null = tarifa plana (el peso no encarece). */
  baseWeightGrams: number | null;
  /** Costo por cada kg adicional (o fracción) sobre el peso base. */
  extraPerKgMinor: bigint;
  /** Peso máximo que el comercio despacha en este destino. null = sin tope. */
  maxWeightGrams: number | null;
}

export type ShippingCost =
  | { ok: true; costMinor: bigint; extraKg: number }
  | { ok: false; reason: 'TOO_HEAVY'; maxWeightGrams: number };

/** Costo de envío de un pedido según la tarifa del destino. */
export function shippingCost(rule: RateRule, subtotalMinor: bigint, grams: number): ShippingCost {
  if (rule.maxWeightGrams !== null && grams > rule.maxWeightGrams) {
    return { ok: false, reason: 'TOO_HEAVY', maxWeightGrams: rule.maxWeightGrams };
  }
  // El envío gratis por monto prevalece sobre el recargo por peso.
  if (rule.freeOverMinor !== null && subtotalMinor >= rule.freeOverMinor) {
    return { ok: true, costMinor: 0n, extraKg: 0 };
  }
  const extraKg =
    rule.baseWeightGrams !== null && grams > rule.baseWeightGrams
      ? Math.ceil((grams - rule.baseWeightGrams) / 1000)
      : 0;
  return { ok: true, costMinor: rule.priceMinor + rule.extraPerKgMinor * BigInt(extraKg), extraKg };
}

/** «1,25 kg» / «850 g» para mostrar. */
export function formatWeight(grams: number): string {
  if (grams < 1000) return `${grams} g`;
  // Sin depender del idioma del entorno: coma decimal, máximo 2 decimales, sin ceros sobrantes.
  const kg = (grams / 1000)
    .toFixed(2)
    .replace(/\.?0+$/, '')
    .replace('.', ',');
  return `${kg} kg`;
}

export const FULFILLMENT_LABELS = {
  DELIVERY: 'Envío a domicilio',
  PICKUP: 'Recojo en tienda',
} as const;
export type FulfillmentMethod = keyof typeof FULFILLMENT_LABELS;

/** Transportista que se registra automáticamente en pedidos de recojo en tienda. */
export const PICKUP_CARRIER = 'Recojo en tienda';
