import type { PrismaClient, VerificationLevel } from './generated/client.js';

type Db = Pick<PrismaClient, 'merchant' | 'merchantTaxProfile'>;

/**
 * Nivel de verificación efectivo de un comercio, derivado SIEMPRE de evidencia revisada por un administrador:
 * la plataforma o un RUC verificado => BUSINESS_VERIFIED; identidad verificada => IDENTITY_VERIFIED; si no, UNVERIFIED.
 * Se recalcula tras cada decisión (identidad o RUC) y queda guardado para poder filtrarlo en consultas públicas.
 */
export async function recomputeVerification(
  db: Db,
  merchantId: string,
): Promise<VerificationLevel> {
  const m = await db.merchant.findUniqueOrThrow({
    where: { id: merchantId },
    select: { type: true, identityDocStatus: true, verificationLevel: true },
  });
  const taxVerified = await db.merchantTaxProfile.count({
    where: { merchantId, status: 'VERIFIED' },
  });
  const level: VerificationLevel =
    m.type === 'PLATFORM' || taxVerified > 0
      ? 'BUSINESS_VERIFIED'
      : m.identityDocStatus === 'VERIFIED'
        ? 'IDENTITY_VERIFIED'
        : 'UNVERIFIED';
  if (level !== m.verificationLevel) {
    await db.merchant.update({ where: { id: merchantId }, data: { verificationLevel: level } });
  }
  return level;
}
