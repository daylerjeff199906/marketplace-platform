import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  PLATFORM_ROLE_PERMISSIONS,
  type MeDto,
  type MfaSessionState,
  type SessionAudience,
} from '@marketplace/contracts';
import { SecretBox, randomToken, sha256 } from '@marketplace/core';
import { normalizeEmail, type LoginInput, type RegisterInput } from '@marketplace/validators';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { RateLimitService } from '../../shared/security/rate-limit.js';
import { AppError } from '../../shared/http/app-error.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const VERIFY_TTL_MS = 48 * 3_600_000;
const RESET_TTL_MS = 30 * 60_000;

@Injectable()
export class AuthService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly limiter: RateLimitService,
    private readonly secretBox: SecretBox,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Registro anti-enumeración: la respuesta es idéntica exista o no el correo.
   * Si ya existe, se envía un aviso al titular en lugar de crear otra cuenta.
   */
  async register(input: RegisterInput, meta: RequestMeta): Promise<void> {
    // Registro cerrado: los negocios se crean desde el backoffice y se activan con un enlace.
    if (input.audience === 'SELLER' && this.config.SELLER_SIGNUP === 'invite') {
      throw new AppError(
        ErrorCode.SIGNUP_CLOSED,
        'El registro de negocios es por invitación. Solicita tu acceso y te enviaremos un enlace.',
        403,
      );
    }
    const emailNormalized = normalizeEmail(input.email);
    const passwordHash = await this.passwords.hash(input.password);
    const existing = await this.prisma.user.findUnique({ where: { emailNormalized } });

    if (existing) {
      const day = new Date().toISOString().slice(0, 10);
      await this.outbox.enqueue({
        eventType: 'AccountAlreadyExists',
        aggregateType: 'User',
        aggregateId: existing.id,
        payload: { userId: existing.id, audience: input.audience },
        correlationId: meta.requestId,
        dedupeKey: `account-exists:${existing.id}:${day}`,
      });
      return;
    }

    const token = randomToken(32);
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email.trim(),
          emailNormalized,
          passwordHash,
          displayName: input.displayName,
        },
      });
      await tx.userToken.create({
        data: {
          userId: user.id,
          purpose: 'EMAIL_VERIFY',
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
        },
      });
      await this.outbox.enqueue(
        {
          eventType: 'EmailVerificationRequested',
          aggregateType: 'User',
          aggregateId: user.id,
          payload: {
            userId: user.id,
            audience: input.audience,
            tokenEnc: this.secretBox.encrypt(token),
          },
          correlationId: meta.requestId,
          dedupeKey: `email-verify:${sha256(token)}`,
        },
        tx,
      );
      await this.audit.record(
        {
          actorId: user.id,
          action: 'auth.registered',
          resourceType: 'User',
          resourceId: user.id,
          meta,
        },
        tx,
      );
    });
  }

  async login(input: LoginInput, meta: RequestMeta) {
    const emailNormalized = normalizeEmail(input.email);
    const within = await this.limiter.hit(`login-email:${sha256(emailNormalized)}`, 10, 15 * 60);
    if (!within)
      throw new AppError(
        ErrorCode.RATE_LIMITED,
        'Demasiados intentos. Intenta de nuevo más tarde.',
        429,
      );

    const invalid = () =>
      new AppError(ErrorCode.INVALID_CREDENTIALS, 'Correo o contraseña incorrectos', 401);
    const user = await this.prisma.user.findUnique({ where: { emailNormalized } });
    if (!user || user.status !== 'ACTIVE') {
      await this.passwords.burn(input.password);
      throw invalid();
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError(
        ErrorCode.ACCOUNT_LOCKED,
        'Demasiados intentos fallidos. Intenta de nuevo en unos minutos o restablece tu contraseña.',
        429,
      );
    }

    const ok = await this.passwords.verify(user.passwordHash, input.password);
    if (!ok) {
      const updated = await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: { increment: 1 } },
        select: { failedLoginCount: true },
      });
      if (updated.failedLoginCount >= MAX_FAILED_LOGINS) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
        });
        await this.audit.record({
          actorId: user.id,
          action: 'auth.account_locked',
          resourceType: 'User',
          resourceId: user.id,
          meta,
        });
      }
      throw invalid();
    }
    // Cuentas sin rol de plataforma no pueden abrir sesión de backoffice (respuesta indistinguible).
    if (input.audience === 'ADMIN' && !user.platformRole) throw invalid();

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    const session = await this.sessions.create(user.id, input.audience, meta);
    if (input.audience === 'ADMIN') {
      await this.audit.record({
        actorId: user.id,
        action: 'auth.admin_login',
        resourceType: 'User',
        resourceId: user.id,
        meta,
      });
    }
    const mfaState = await this.sessions.mfaStateFor(user.id, input.audience, null);
    return { ...session, user: await this.buildMeById(user.id, null, mfaState) };
  }

  async logout(auth: AuthContext): Promise<void> {
    await this.sessions.revoke(auth.sessionId);
  }

  async requestPasswordReset(
    email: string,
    audience: SessionAudience,
    meta: RequestMeta,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { emailNormalized: normalizeEmail(email) },
    });
    if (!user || user.status !== 'ACTIVE') return;
    // El backoffice solo recupera cuentas con un rol de plataforma (respuesta idéntica: no se revela nada).
    if (audience === 'ADMIN' && !user.platformRole) return;
    const token = randomToken(32);
    await this.prisma.$transaction(async (tx) => {
      await tx.userToken.updateMany({
        where: { userId: user.id, purpose: 'PASSWORD_RESET', usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.userToken.create({
        data: {
          userId: user.id,
          purpose: 'PASSWORD_RESET',
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + RESET_TTL_MS),
        },
      });
      await this.outbox.enqueue(
        {
          eventType: 'PasswordResetRequested',
          aggregateType: 'User',
          aggregateId: user.id,
          payload: { userId: user.id, audience, tokenEnc: this.secretBox.encrypt(token) },
          correlationId: meta.requestId,
          dedupeKey: `password-reset:${sha256(token)}`,
        },
        tx,
      );
      await this.audit.record(
        {
          actorId: user.id,
          action: 'auth.password_reset_requested',
          resourceType: 'User',
          resourceId: user.id,
          meta,
        },
        tx,
      );
    });
  }

  async resetPassword(token: string, newPassword: string, meta: RequestMeta): Promise<void> {
    const record = await this.prisma.userToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (
      !record ||
      record.purpose !== 'PASSWORD_RESET' ||
      record.usedAt ||
      record.expiresAt <= new Date()
    ) {
      throw new AppError(ErrorCode.INVALID_TOKEN, 'El enlace no es válido o ya expiró', 400);
    }
    const passwordHash = await this.passwords.hash(newPassword);
    await this.prisma.$transaction(async (tx) => {
      // Un solo uso: solo una petición concurrente puede consumir el token.
      const consumed = await tx.userToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count !== 1)
        throw new AppError(ErrorCode.INVALID_TOKEN, 'El enlace no es válido o ya expiró', 400);
      const user = await tx.user.findUniqueOrThrow({ where: { id: record.userId } });
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          failedLoginCount: 0,
          lockedUntil: null,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        },
      });
      await this.sessions.revokeAllForUser(user.id, tx);
      await this.audit.record(
        {
          actorId: user.id,
          action: 'auth.password_reset',
          resourceType: 'User',
          resourceId: user.id,
          meta,
        },
        tx,
      );
    });
  }

  async verifyEmail(token: string, meta: RequestMeta): Promise<void> {
    const record = await this.prisma.userToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (
      !record ||
      record.purpose !== 'EMAIL_VERIFY' ||
      record.usedAt ||
      record.expiresAt <= new Date()
    ) {
      throw new AppError(ErrorCode.INVALID_TOKEN, 'El enlace no es válido o ya expiró', 400);
    }
    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.userToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count !== 1)
        throw new AppError(ErrorCode.INVALID_TOKEN, 'El enlace no es válido o ya expiró', 400);
      await tx.user.updateMany({
        where: { id: record.userId, emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      });
      await this.audit.record(
        {
          actorId: record.userId,
          action: 'auth.email_verified',
          resourceType: 'User',
          resourceId: record.userId,
          meta,
        },
        tx,
      );
    });
  }

  async resendVerification(
    auth: AuthContext,
    audience: SessionAudience,
    meta: RequestMeta,
  ): Promise<void> {
    if (auth.user.emailVerifiedAt) return;
    const token = randomToken(32);
    await this.prisma.$transaction(async (tx) => {
      await tx.userToken.updateMany({
        where: { userId: auth.user.id, purpose: 'EMAIL_VERIFY', usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.userToken.create({
        data: {
          userId: auth.user.id,
          purpose: 'EMAIL_VERIFY',
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
        },
      });
      await this.outbox.enqueue(
        {
          eventType: 'EmailVerificationRequested',
          aggregateType: 'User',
          aggregateId: auth.user.id,
          payload: { userId: auth.user.id, audience, tokenEnc: this.secretBox.encrypt(token) },
          correlationId: meta.requestId,
          dedupeKey: `email-verify:${sha256(token)}`,
        },
        tx,
      );
    });
  }

  async updateMe(
    auth: AuthContext,
    patch: { displayName?: string; phone?: string | null },
  ): Promise<MeDto> {
    await this.prisma.user.update({
      where: { id: auth.user.id },
      data: {
        ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
        ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
      },
    });
    return this.buildMeById(auth.user.id, auth.activeMerchantId, auth.mfaState);
  }

  async me(auth: AuthContext): Promise<MeDto> {
    return this.buildMeById(auth.user.id, auth.activeMerchantId, auth.mfaState);
  }

  private async buildMeById(
    userId: string,
    activeMerchantId: string | null,
    mfaState: MfaSessionState = 'ok',
  ): Promise<MeDto> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        memberships: {
          where: { status: 'ACTIVE' },
          include: { merchant: { select: { id: true, name: true, slug: true, status: true } } },
          orderBy: { createdAt: 'asc' },
        },
        identities: { select: { provider: true } },
      },
    });
    const memberships = user.memberships.map((m) => ({
      merchantId: m.merchant.id,
      merchantName: m.merchant.name,
      merchantSlug: m.merchant.slug,
      merchantStatus: m.merchant.status,
      role: m.role,
    }));
    const active =
      memberships.find((m) => m.merchantId === activeMerchantId)?.merchantId ??
      (memberships.length === 1 ? (memberships[0]?.merchantId ?? null) : null);
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      phone: user.phone,
      emailVerified: user.emailVerifiedAt !== null,
      platformRole: user.platformRole,
      platformPermissions: user.platformRole
        ? [...PLATFORM_ROLE_PERMISSIONS[user.platformRole]]
        : [],
      memberships,
      activeMerchantId: active,
      hasPassword: user.hasPassword,
      googleLinked: user.identities.some((i) => i.provider === 'google'),
      mfaState,
    };
  }
}
