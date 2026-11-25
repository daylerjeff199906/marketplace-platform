import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import { SecretBox, randomToken, sha256 } from '@marketplace/core';
import {
  ErrorCode,
  MERCHANT_ROLE_PERMISSIONS,
  type TeamInvitationDto,
} from '@marketplace/contracts';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { AppError, conflict, notFound } from '../../shared/http/app-error.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';

const INVITATION_TTL_MS = 7 * 86_400_000;
const MAX_MEMBERS = 25;

/**
 * Equipo del comercio. Solo el PROPIETARIO administra (permiso `team:manage`); no se puede invitar ni degradar a otro
 * propietario y el titular no puede quitarse a sí mismo. El comercio sale siempre de la sesión (nunca del cliente).
 */
@Injectable()
export class TeamService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly secretBox: SecretBox,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async list(ctx: Pick<MerchantContext, 'merchantId'>) {
    const [members, invitations] = await Promise.all([
      this.prisma.merchantMember.findMany({
        where: { merchantId: ctx.merchantId },
        include: { user: { select: { id: true, displayName: true, email: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.merchantInvitation.findMany({
        where: {
          merchantId: ctx.merchantId,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      members: members.map((m) => ({
        userId: m.user.id,
        name: m.user.displayName,
        email: m.user.email,
        role: m.role,
        status: m.status,
        permissions: [...MERCHANT_ROLE_PERMISSIONS[m.role]],
      })),
      invitations: invitations.map((i): TeamInvitationDto => ({
        id: i.id,
        email: i.email,
        role: i.role as 'MANAGER' | 'STAFF',
        expiresAt: i.expiresAt.toISOString(),
        createdAt: i.createdAt.toISOString(),
      })),
    };
  }

  async invite(
    auth: AuthContext,
    ctx: Pick<MerchantContext, 'merchantId'>,
    input: { email: string; role: 'MANAGER' | 'STAFF' },
    meta: RequestMeta,
  ): Promise<TeamInvitationDto> {
    const email = input.email.toLowerCase();
    const merchant = await this.prisma.merchant.findUniqueOrThrow({
      where: { id: ctx.merchantId },
      select: { name: true, status: true },
    });
    if (merchant.status === 'SUSPENDED' || merchant.status === 'REJECTED') {
      throw conflict(
        'Tu comercio no puede invitar miembros en su estado actual.',
        ErrorCode.MERCHANT_NOT_APPROVED,
      );
    }
    const active = await this.prisma.merchantMember.count({
      where: { merchantId: ctx.merchantId, status: 'ACTIVE' },
    });
    if (active >= MAX_MEMBERS)
      throw conflict(
        `El equipo alcanzó el máximo de ${MAX_MEMBERS} miembros.`,
        ErrorCode.VALIDATION_FAILED,
      );
    const already = await this.prisma.merchantMember.findFirst({
      where: { merchantId: ctx.merchantId, status: 'ACTIVE', user: { emailNormalized: email } },
      select: { id: true },
    });
    if (already) throw conflict('Esa persona ya es parte del equipo.', ErrorCode.INVALID_STATE);

    const token = randomToken(32);
    try {
      const inv = await this.prisma.$transaction(async (tx) => {
        const row = await tx.merchantInvitation.create({
          data: {
            merchantId: ctx.merchantId,
            email,
            role: input.role,
            tokenHash: sha256(token),
            invitedById: auth.user.id,
            expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
          },
        });
        await this.outbox.enqueue(
          {
            eventType: 'TeamInvitationCreated',
            aggregateType: 'MerchantInvitation',
            aggregateId: row.id,
            payload: {
              email,
              merchantName: merchant.name,
              role: input.role,
              tokenEnc: this.secretBox.encrypt(token),
              inviter: auth.user.displayName,
            },
            correlationId: meta.requestId,
            dedupeKey: `team-invitation:${row.id}`,
          },
          tx,
        );
        await this.audit.record(
          {
            actorId: auth.user.id,
            merchantId: ctx.merchantId,
            action: 'team.invite',
            resourceType: 'MerchantInvitation',
            resourceId: row.id,
            metadata: { role: input.role },
            meta,
          },
          tx,
        );
        return row;
      });
      return {
        id: inv.id,
        email,
        role: input.role,
        expiresAt: inv.expiresAt.toISOString(),
        createdAt: inv.createdAt.toISOString(),
      };
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict(
          'Ya hay una invitación pendiente para ese correo. Revócala para enviar otra.',
          ErrorCode.INVALID_STATE,
        );
      throw e;
    }
  }

  async revokeInvitation(
    auth: AuthContext,
    ctx: Pick<MerchantContext, 'merchantId'>,
    id: string,
    meta: RequestMeta,
  ): Promise<void> {
    const res = await this.prisma.merchantInvitation.updateMany({
      where: { id, merchantId: ctx.merchantId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count !== 1) throw notFound('Invitación no encontrada');
    await this.audit.record({
      actorId: auth.user.id,
      merchantId: ctx.merchantId,
      action: 'team.invite_revoke',
      resourceType: 'MerchantInvitation',
      resourceId: id,
      meta,
    });
  }

  /** La persona invitada acepta con SU sesión: el correo de la sesión debe coincidir y estar verificado. */
  async accept(
    auth: AuthContext,
    token: string,
    meta: RequestMeta,
  ): Promise<{ merchantId: string }> {
    const inv = await this.prisma.merchantInvitation.findUnique({
      where: { tokenHash: sha256(token) },
    });
    const invalid = () =>
      new AppError(ErrorCode.INVALID_TOKEN, 'La invitación no es válida o ya venció.', 400);
    if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt <= new Date()) throw invalid();
    if (inv.email !== auth.user.email.toLowerCase()) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Esta invitación fue enviada a otro correo. Ingresa con la cuenta invitada.',
        403,
      );
    }
    if (!auth.user.emailVerifiedAt) {
      throw new AppError(
        ErrorCode.EMAIL_NOT_VERIFIED,
        'Confirma tu correo electrónico para aceptar la invitación.',
        403,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const used = await tx.merchantInvitation.updateMany({
        where: { id: inv.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (used.count !== 1) throw invalid(); // un solo uso, incluso con aceptaciones simultáneas
      const existing = await tx.merchantMember.findUnique({
        where: { merchantId_userId: { merchantId: inv.merchantId, userId: auth.user.id } },
      });
      if (existing?.status === 'ACTIVE')
        throw conflict('Ya eres parte de este equipo.', ErrorCode.INVALID_STATE);
      if (existing) {
        await tx.merchantMember.update({
          where: { id: existing.id },
          data: { role: inv.role, status: 'ACTIVE', invitedById: inv.invitedById },
        });
      } else {
        await tx.merchantMember.create({
          data: {
            merchantId: inv.merchantId,
            userId: auth.user.id,
            role: inv.role,
            invitedById: inv.invitedById,
          },
        });
      }
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: inv.merchantId,
          action: 'team.invite_accept',
          resourceType: 'MerchantInvitation',
          resourceId: inv.id,
          metadata: { role: inv.role },
          meta,
        },
        tx,
      );
    });
    return { merchantId: inv.merchantId };
  }

  private async target(ctx: Pick<MerchantContext, 'merchantId'>, userId: string) {
    const m = await this.prisma.merchantMember.findUnique({
      where: { merchantId_userId: { merchantId: ctx.merchantId, userId } },
    });
    if (!m || m.status === 'REVOKED') throw notFound('Miembro no encontrado');
    if (m.role === 'OWNER')
      throw conflict('El propietario no se puede modificar ni quitar.', ErrorCode.FORBIDDEN);
    return m;
  }

  async changeRole(
    auth: AuthContext,
    ctx: Pick<MerchantContext, 'merchantId'>,
    userId: string,
    role: 'MANAGER' | 'STAFF',
    meta: RequestMeta,
  ): Promise<void> {
    const m = await this.target(ctx, userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.merchantMember.update({ where: { id: m.id }, data: { role } });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'team.role_change',
          resourceType: 'MerchantMember',
          resourceId: m.id,
          metadata: { from: m.role, to: role, userId },
          meta,
        },
        tx,
      );
    });
  }

  /** Quitar a alguien lo bloquea de inmediato: se revoca su membresía y se limpia el comercio activo de sus sesiones. */
  async remove(
    auth: AuthContext,
    ctx: Pick<MerchantContext, 'merchantId'>,
    userId: string,
    meta: RequestMeta,
  ): Promise<void> {
    const m = await this.target(ctx, userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.merchantMember.update({ where: { id: m.id }, data: { status: 'REVOKED' } });
      await tx.session.updateMany({
        where: { userId, activeMerchantId: ctx.merchantId, revokedAt: null },
        data: { activeMerchantId: null },
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          merchantId: ctx.merchantId,
          action: 'team.remove',
          resourceType: 'MerchantMember',
          resourceId: m.id,
          metadata: { userId, role: m.role },
          meta,
        },
        tx,
      );
    });
  }
}
