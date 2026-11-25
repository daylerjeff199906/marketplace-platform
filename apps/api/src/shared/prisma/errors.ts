/** Prisma P2002: violación de restricción única. `target` lista las columnas/índice implicados. */
export function isUniqueViolation(error: unknown, ...targetFragments: string[]): boolean {
  const e = error as { code?: string; meta?: { target?: unknown; driverAdapterError?: unknown } };
  if (e?.code !== 'P2002') return false;
  if (targetFragments.length === 0) return true;
  const haystack = JSON.stringify(e.meta ?? {}).toLowerCase();
  return targetFragments.some((f) => haystack.includes(f.toLowerCase()));
}

/** Violación de CHECK / trigger de dominio en PostgreSQL (SQLSTATE 23514) envuelta por Prisma. */
export function isCheckViolation(error: unknown): boolean {
  const text = JSON.stringify(error, Object.getOwnPropertyNames(error as object)).toLowerCase();
  return text.includes('23514') || text.includes('check constraint');
}
