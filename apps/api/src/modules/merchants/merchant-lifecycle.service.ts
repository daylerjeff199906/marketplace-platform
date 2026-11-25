import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  MERCHANT_STATUS_LABELS,
  MERCHANT_TRANSITIONS,
  type MerchantAction,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { AppError, conflict, notFound, validationFailed } from '../../shared/http/app-error.js';
import type { RequestMeta } from '../../shared/http/request-context.js';

const EVENT_BY_ACTION: Record<MerchantAction, string> = {
  submit: 'MerchantSubmitted',
  approve: 'MerchantApproved',
  request_changes: 'MerchantChangesRequested',
  reject: 'MerchantRejected',
  suspend: 'MerchantSuspended',
  reactivate: 'MerchantReactivated',
};

export interface TransitionInput {
  merchantId: string;
  action: MerchantAction;
  actorId: string;
  reason?: string | undefined;
  meta: RequestMeta;
}

/**
 * Única vía para cambiar el estado de un comercio. Garantiza en UNA transacción:
 * transición válida, concurrencia optimista (UPDATE condicional), historial inmutable,
 * auditoría y evento de outbox. Reintentos sobre el estado ya alcanzado son idempotentes.
 */
@Injectable()
export class MerchantLifecycleService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async transition(input: TransitionInput): Promise<{ changed: boolean; status: string }> {
    const rule = MERCHANT_TRANSITIONS[input.action];
    const reason = input.reason?.trim();
    if (rule.reasonRequired && (!reason || reason.length < 5)) {
      throw validationFailed('Debes indicar un motivo (mínimo 5 caracteres)', {
        fields: { reason: ['Obligatorio'] },
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.merchant.findUnique({ where: { id: input.merchantId } });
      if (!current) throw notFound('Comercio no encontrado');
      // La tienda del operador no pasa por el flujo de revisión de terceros.
      if (current.type === 'PLATFORM') {
        throw conflict(
          'El comercio de la plataforma no admite esta operación',
          ErrorCode.MERCHANT_INVALID_TRANSITION,
        );
      }
      if (current.status === rule.to) return { changed: false, status: current.status };
      if (!rule.from.includes(current.status)) {
        throw conflict(
          `No se puede aplicar esta acción desde el estado "${MERCHANT_STATUS_LABELS[current.status]}"`,
          ErrorCode.MERCHANT_INVALID_TRANSITION,
          { from: current.status, action: input.action },
        );
      }

      const now = new Date();
      const updated = await tx.merchant.updateMany({
        where: { id: current.id, status: current.status },
        data: {
          status: rule.to,
          statusReason: rule.reasonRequired ? reason : null,
          ...(input.action === 'submit' ? { submittedAt: now } : {}),
          ...(input.action === 'approve' ? { approvedAt: now } : {}),
          ...(input.action === 'suspend' ? { suspendedAt: now } : {}),
          ...(input.action === 'reactivate' ? { suspendedAt: null } : {}),
        },
      });
      if (updated.count !== 1) {
        // Otra petición concurrente ganó la carrera: si dejó el estado deseado, esta es idempotente.
        const latest = await tx.merchant.findUnique({
          where: { id: current.id },
          select: { status: true },
        });
        if (latest?.status === rule.to) return { changed: false, status: latest.status };
        throw new AppError(
          ErrorCode.CONFLICT,
          'El comercio fue modificado por otra persona. Recarga e intenta de nuevo.',
          409,
        );
      }

      const event = await tx.merchantStatusEvent.create({
        data: {
          merchantId: current.id,
          fromStatus: current.status,
          toStatus: rule.to,
          actorId: input.actorId,
          reason: reason ?? null,
        },
      });
      await this.audit.record(
        {
          actorId: input.actorId,
          merchantId: current.id,
          action: `merchant.${input.action}`,
          resourceType: 'Merchant',
          resourceId: current.id,
          metadata: { from: current.status, to: rule.to, ...(reason ? { reason } : {}) },
          meta: input.meta,
        },
        tx,
      );
      await this.outbox.enqueue(
        {
          eventType: EVENT_BY_ACTION[input.action],
          aggregateType: 'Merchant',
          aggregateId: current.id,
          payload: {
            merchantId: current.id,
            merchantName: current.name,
            ...(reason ? { reason } : {}),
          },
          correlationId: input.meta.requestId,
          dedupeKey: `merchant-status:${event.id}`,
        },
        tx,
      );
      return { changed: true, status: rule.to };
    });
  }
}
