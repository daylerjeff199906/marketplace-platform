import { Inject, Injectable } from '@nestjs/common';
import { recomputeVerification, type PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  PlatformPermission,
  platformRoleHas,
  type SellerMerchantDto,
} from '@marketplace/contracts';
import type { IdentityDocInput } from '@marketplace/validators';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { AppError, conflict, notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { MerchantsService } from './merchants.service.js';

/**
 * Documento de identidad OPCIONAL del vendedor y su verificación manual. Informarlo lo deja «por verificar»; solo un
 * administrador con permiso lo confirma o rechaza (y eso mueve el nivel de verificación). Nunca se registra el número
 * en auditoría ni en correos.
 */
@Injectable()
export class VerificationService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly merchants: MerchantsService,
  ) {}

  async submit(
    auth: AuthContext,
    ctx: MerchantContext,
    input: IdentityDocInput,
    meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    const merchant = await this.prisma.merchant.findUnique({ where: { id: ctx.merchantId } });
    if (!merchant) throw notFound('Comercio no encontrado');
    if (
      merchant.type === 'PLATFORM' ||
      merchant.status === 'SUSPENDED' ||
      merchant.status === 'REJECTED'
    ) {
      throw conflict(
        'No se puede informar un documento en el estado actual del comercio.',
        ErrorCode.INVALID_STATE,
      );
    }
    const same =
      merchant.identityDocType === input.type &&
      merchant.identityDocNumber === input.number &&
      merchant.identityDocStatus !== 'REJECTED';
    if (!same) {
      await this.prisma.$transaction(async (tx) => {
        await tx.merchant.update({
          where: { id: merchant.id },
          data: {
            identityDocType: input.type,
            identityDocNumber: input.number,
            identityDocStatus: 'PENDING',
            identityReviewNote: null,
            identityVerifiedAt: null,
            // Un documento que vuelve a «por verificar» ya no sostiene el nivel «Identidad verificada».
            ...(merchant.verificationLevel === 'IDENTITY_VERIFIED'
              ? { verificationLevel: 'UNVERIFIED' as const }
              : {}),
          },
        });
        // Cambiar un documento ya verificado invalida la verificación hasta que se revise de nuevo.
        await recomputeVerification(tx, merchant.id);
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: merchant.id,
            action: 'merchant.identity_submitted',
            resourceType: 'Merchant',
            resourceId: merchant.id,
            metadata: {
              type: input.type,
              replacedVerified: merchant.identityDocStatus === 'VERIFIED',
            },
            meta,
          },
          tx,
        );
      });
    }
    return this.merchants.getCurrent(ctx);
  }

  async remove(
    auth: AuthContext,
    ctx: MerchantContext,
    meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    const merchant = await this.prisma.merchant.findUnique({ where: { id: ctx.merchantId } });
    if (!merchant) throw notFound('Comercio no encontrado');
    if (merchant.identityDocStatus === 'VERIFIED') {
      throw conflict(
        'Un documento verificado no se puede retirar. Contacta a soporte si necesitas cambiarlo.',
        ErrorCode.INVALID_STATE,
      );
    }
    if (merchant.identityDocStatus !== 'NOT_PROVIDED') {
      await this.prisma.$transaction(async (tx) => {
        await tx.merchant.update({
          where: { id: merchant.id },
          data: {
            identityDocType: null,
            identityDocNumber: null,
            identityDocStatus: 'NOT_PROVIDED',
            identityReviewNote: null,
            identityVerifiedAt: null,
          },
        });
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: merchant.id,
            action: 'merchant.identity_removed',
            resourceType: 'Merchant',
            resourceId: merchant.id,
            meta,
          },
          tx,
        );
      });
    }
    return this.merchants.getCurrent(ctx);
  }

  /** Decisión del administrador sobre el documento informado. Rechazar exige motivo. */
  async review(
    auth: AuthContext,
    merchantId: string,
    decision: 'VERIFIED' | 'REJECTED',
    reason: string | undefined,
    meta: RequestMeta,
  ): Promise<{ verificationLevel: string; identityDocStatus: string }> {
    if (!platformRoleHas(auth.user.platformRole, PlatformPermission.MERCHANTS_REVIEW)) {
      throw new AppError(ErrorCode.FORBIDDEN, 'No tienes permiso para verificar identidades.', 403);
    }
    const merchant = await this.prisma.merchant.findUnique({ where: { id: merchantId } });
    if (!merchant || merchant.type === 'PLATFORM') throw notFound('Comercio no encontrado');
    if (!merchant.identityDocNumber || merchant.identityDocStatus === 'NOT_PROVIDED') {
      throw conflict(
        'El vendedor aún no informó un documento de identidad.',
        ErrorCode.INVALID_STATE,
      );
    }
    if (decision === 'REJECTED' && !reason) {
      throw conflict('Indica el motivo del rechazo.', ErrorCode.VALIDATION_FAILED);
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.merchant.updateMany({
        where: { id: merchantId, identityDocStatus: { not: decision } },
        data: {
          identityDocStatus: decision,
          identityReviewNote: reason ?? null,
          identityVerifiedAt: decision === 'VERIFIED' ? new Date() : null,
          ...(decision === 'REJECTED' && merchant.verificationLevel === 'IDENTITY_VERIFIED'
            ? { verificationLevel: 'UNVERIFIED' as const }
            : {}),
        },
      });
      // Reintento de la misma decisión: sin efectos repetidos.
      if (claimed.count === 0) return merchant.verificationLevel;
      const level = await recomputeVerification(tx, merchantId);
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId,
          action:
            decision === 'VERIFIED' ? 'merchant.identity_verified' : 'merchant.identity_rejected',
          resourceType: 'Merchant',
          resourceId: merchantId,
          metadata: { from: merchant.identityDocStatus, level, ...(reason ? { reason } : {}) },
          meta,
        },
        tx,
      );
      await this.outbox.enqueue(
        {
          eventType: 'MerchantIdentityReviewed',
          aggregateType: 'Merchant',
          aggregateId: merchantId,
          payload: {
            merchantId,
            merchantName: merchant.name,
            verified: decision === 'VERIFIED',
            note: reason ?? null,
          },
          correlationId: meta.requestId,
          dedupeKey: `identity-reviewed:${merchantId}:${decision}:${Date.now()}`,
        },
        tx,
      );
      return level;
    });
    return { verificationLevel: result, identityDocStatus: decision };
  }
}
