import { randomBytes } from 'node:crypto';
import { ErrorCode, slugify, type ProductStatus } from '@marketplace/contracts';
import { conflict } from '../../shared/http/app-error.js';
import type { MerchantContext } from '../../shared/http/request-context.js';
import type { DbClient } from '../../shared/prisma/prisma.module.js';

/** Un comercio que no está APROBADO no publica fichas ni ofertas (invariante de negocio, docs/02). */
export function assertMerchantApproved(ctx: MerchantContext): void {
  if (ctx.merchantStatus !== 'APPROVED') {
    throw conflict(
      'Tu comercio aún no está aprobado: no puedes crear ni modificar publicaciones.',
      ErrorCode.MERCHANT_NOT_APPROVED,
    );
  }
}

/**
 * Efecto de editar CONTENIDO público (nombre, descripción, categoría, marca, imágenes) sobre la moderación:
 * una ficha aprobada vuelve a revisión para que nadie publique contenido sin pasar por moderación.
 */
export function statusAfterContentChange(
  status: ProductStatus,
  moderation: 'on' | 'off' = 'on',
): {
  status: ProductStatus;
  resubmit: boolean;
} {
  if (status === 'ARCHIVED') {
    throw conflict('La ficha está archivada y no admite cambios.', ErrorCode.INVALID_STATE);
  }
  // Con la moderación desactivada, editar una ficha publicada no la devuelve a la cola.
  if (status === 'APPROVED') {
    return moderation === 'off'
      ? { status, resubmit: false }
      : { status: 'PENDING_REVIEW', resubmit: true };
  }
  return { status, resubmit: false };
}

/** Slug único legible: `nombre-del-producto`, con sufijo aleatorio si ya existe. */
export async function uniqueProductSlug(db: DbClient, name: string): Promise<string> {
  const base = slugify(name) || 'producto';
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate =
      attempt === 0 ? base : `${base.slice(0, 50)}-${randomBytes(3).toString('hex')}`;
    const exists = await db.product.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  return `${base.slice(0, 40)}-${randomBytes(6).toString('hex')}`;
}
