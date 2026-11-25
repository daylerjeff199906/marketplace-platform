import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import { PRISMA, type DbClient } from '../prisma/prisma.module.js';
import type { RequestMeta } from '../http/request-context.js';

export interface AuditEntry {
  actorId?: string | null;
  merchantId?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  /** Solo campos no sensibles (nunca contraseñas, tokens, RUC completo). */
  metadata?: Prisma.InputJsonValue;
  meta?: Partial<RequestMeta>;
}

@Injectable()
export class AuditService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  /** Pasar `tx` para registrar dentro de la misma transacción que el cambio auditado. */
  async record(entry: AuditEntry, db: DbClient = this.prisma): Promise<void> {
    await db.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        merchantId: entry.merchantId ?? null,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        requestId: entry.meta?.requestId ?? null,
        ip: entry.meta?.ip ?? null,
        metadata: entry.metadata ?? undefined,
      },
    });
  }
}
