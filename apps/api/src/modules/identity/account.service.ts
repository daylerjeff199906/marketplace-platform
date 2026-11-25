import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import { ErrorCode, type SessionInfoDto } from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, notFound } from '../../shared/http/app-error.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';

const maskIp = (ip: string | null): string | null => {
  if (!ip) return null;
  if (ip.includes('.')) return ip.split('.').slice(0, 2).join('.') + '.•.•';
  return ip.split(':').slice(0, 2).join(':') + ':•';
};

/** Seguridad de la cuenta: cambio de contraseña y sesiones activas (válido para las tres audiencias). */
@Injectable()
export class AccountService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Cambia la contraseña verificando la actual. Revoca TODAS las demás sesiones del usuario (también las de otras
   * audiencias) y conserva la actual. No confirma si la contraseña actual era incorrecta más que con un error genérico.
   */
  async changePassword(
    auth: AuthContext,
    currentPassword: string,
    newPassword: string,
    meta: RequestMeta,
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    // Una cuenta creada con Google no tiene contraseña propia: puede definir una sin la «actual».
    if (user.hasPassword && !(await this.passwords.verify(user.passwordHash, currentPassword))) {
      throw new AppError(
        ErrorCode.INVALID_CREDENTIALS,
        'La contraseña actual no es correcta.',
        400,
      );
    }
    if (user.hasPassword && currentPassword === newPassword) {
      throw new AppError(
        ErrorCode.VALIDATION_FAILED,
        'La nueva contraseña debe ser distinta de la actual.',
        400,
      );
    }
    const passwordHash = await this.passwords.hash(newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, hasPassword: true, failedLoginCount: 0, lockedUntil: null },
      });
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null, id: { not: auth.sessionId } },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        {
          actorId: user.id,
          action: 'auth.password_change',
          resourceType: 'User',
          resourceId: user.id,
          meta,
        },
        tx,
      );
    });
  }

  async list(auth: AuthContext): Promise<SessionInfoDto[]> {
    const rows = await this.prisma.session.findMany({
      where: {
        userId: auth.user.id,
        audience: auth.audience,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastUsedAt: 'desc' },
      take: 50,
    });
    return rows.map((s) => ({
      id: s.id,
      current: s.id === auth.sessionId,
      createdAt: s.createdAt.toISOString(),
      lastUsedAt: s.lastUsedAt.toISOString(),
      userAgent: s.userAgent?.slice(0, 160) ?? null,
      ip: maskIp(s.ip),
    }));
  }

  /** Solo se pueden revocar sesiones propias; una ajena responde 404 (sin pistas). */
  async revoke(auth: AuthContext, sessionId: string, meta: RequestMeta): Promise<void> {
    const res = await this.prisma.session.updateMany({
      where: { id: sessionId, userId: auth.user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count !== 1) throw notFound('Sesión no encontrada');
    await this.audit.record({
      actorId: auth.user.id,
      action: 'auth.session_revoke',
      resourceType: 'Session',
      resourceId: sessionId,
      meta,
    });
  }

  async revokeOthers(auth: AuthContext, meta: RequestMeta): Promise<{ revoked: number }> {
    const res = await this.prisma.session.updateMany({
      where: { userId: auth.user.id, revokedAt: null, id: { not: auth.sessionId } },
      data: { revokedAt: new Date() },
    });
    await this.audit.record({
      actorId: auth.user.id,
      action: 'auth.session_revoke_others',
      resourceType: 'User',
      resourceId: auth.user.id,
      metadata: { revoked: res.count },
      meta,
    });
    return { revoked: res.count };
  }
}
