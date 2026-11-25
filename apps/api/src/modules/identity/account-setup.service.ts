import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import { ErrorCode } from '@marketplace/contracts';
import { sha256 } from '@marketplace/core';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError } from '../../shared/http/app-error.js';
import type { RequestMeta } from '../../shared/http/request-context.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';

const invalidLink = () =>
  new AppError(ErrorCode.INVALID_TOKEN, 'El enlace no es válido o ya expiró. Pide uno nuevo.', 400);

/**
 * Activación de una cuenta de negocio creada por el administrador. El titular recibe un enlace de un solo uso (vence en
 * 7 días), define su contraseña y acepta los términos; entra directo a su panel. El enlace prueba que controla el
 * medio por el que se lo enviaron, por eso el correo queda confirmado.
 */
@Injectable()
export class AccountSetupService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  private async findToken(token: string) {
    const record = await this.prisma.userToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (
      !record ||
      record.purpose !== 'ACCOUNT_SETUP' ||
      record.usedAt ||
      record.expiresAt <= new Date()
    ) {
      throw invalidLink();
    }
    return record;
  }

  /** Datos para saludar en la pantalla de activación (el enlace es el secreto: no hay nada que enumerar). */
  async preview(
    token: string,
  ): Promise<{ displayName: string; email: string; businesses: string[] }> {
    const record = await this.findToken(token);
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: record.userId },
      include: {
        memberships: {
          where: { role: 'OWNER', status: 'ACTIVE' },
          include: { merchant: { select: { name: true } } },
        },
      },
    });
    if (user.status !== 'ACTIVE') throw invalidLink();
    return {
      displayName: user.displayName,
      email: user.email,
      businesses: user.memberships.map((m) => m.merchant.name),
    };
  }

  async complete(input: { token: string; password: string }, meta: RequestMeta) {
    const record = await this.findToken(input.token);
    const passwordHash = await this.passwords.hash(input.password);
    const userId = await this.prisma.$transaction(async (tx) => {
      // Un solo uso: solo una petición concurrente puede consumirlo.
      const consumed = await tx.userToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count !== 1) throw invalidLink();
      const user = await tx.user.findUniqueOrThrow({ where: { id: record.userId } });
      if (user.status !== 'ACTIVE') throw invalidLink();
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          hasPassword: true,
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        },
      });
      // Aceptar la activación equivale a aceptar los términos de los negocios que le asignaron.
      await tx.merchant.updateMany({
        where: {
          termsAcceptedAt: null,
          members: { some: { userId: user.id, role: 'OWNER', status: 'ACTIVE' } },
        },
        data: { termsAcceptedAt: new Date() },
      });
      // Un enlace de activación invalida cualquier sesión previa de esa cuenta.
      await this.sessions.revokeAllForUser(user.id, tx);
      await this.audit.record(
        {
          actorId: user.id,
          action: 'auth.account_activated',
          resourceType: 'User',
          resourceId: user.id,
          meta,
        },
        tx,
      );
      return user.id;
    });
    const session = await this.sessions.create(userId, 'SELLER', meta);
    return { userId, ...session };
  }
}
