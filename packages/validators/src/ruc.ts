const WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;
const VALID_PREFIXES = ['10', '15', '17', '20'] as const;

/**
 * Valida SOLO la estructura de un RUC peruano (11 dígitos, prefijo y dígito verificador módulo 11).
 * NO comprueba estado/condición ante SUNAT: eso requiere consulta externa o documentación
 * presentada (docs/09_SUNAT_BILLING.md). Un RUC "estructuralmente válido" no está "habilitado".
 */
export function isValidRucFormat(ruc: string): boolean {
  if (!/^\d{11}$/.test(ruc)) return false;
  if (!VALID_PREFIXES.includes(ruc.slice(0, 2) as (typeof VALID_PREFIXES)[number])) return false;
  const digits = ruc.split('').map(Number);
  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * (digits[i] ?? 0), 0);
  const remainder = 11 - (sum % 11);
  const check = remainder === 10 ? 0 : remainder === 11 ? 1 : remainder;
  return check === digits[10];
}

export function maskRuc(ruc: string): string {
  return ruc.length === 11 ? `${ruc.slice(0, 2)}*******${ruc.slice(-2)}` : '***';
}
