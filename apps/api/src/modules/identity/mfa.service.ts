import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  type MfaRecoveryCodesDto,
  type MfaSetupDto,
  type MfaStatusDto,
} from '@marketplace/contracts';
import {
  SecretBox,
  generateRecoveryCode,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUri,
  sha256,
  verifyTotp,
} from '@marketplace/core';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { AppError, conflict, forbidden } from '../../shared/http/app-error.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { RateLimitService } from '../../shared/security/rate-limit.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';

const RECOVERY_CODES = 10;
/** Intentos de código por cuenta (no por IP): frena la fuerza bruta aunque el atacante rote de origen. */
const MAX_ATTEMPTS = 8;
const ATTEMPT_WINDOW_SEC = 15 * 60;

const invalidCode = () =>
  new AppError(ErrorCode.INVALID_MFA_CODE, 'El código no es correcto o ya venció.', 401);

/**
 * Segundo factor (TOTP) del personal de plataforma.
 * - El secreto se guarda cifrado; un código vale una sola vez (`lastStep`, con actualización atómica).
 * - Los códigos de recuperación se guardan como hash y se consumen una vez.
 * - Activar el factor cierra el resto de sesiones de la cuenta.
 */
@Injectable()
export class MfaService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly secretBox: SecretBox,
    private readonly sessions: SessionService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimitService,
  ) {}

  private requireBackoffice(auth: AuthContext): void {
    if (auth.audience !== 'ADMIN' || !auth.user.platformRole) throw forbidden();
  }

  private async attempt(userId: string): Promise<void> {
    if (!(await this.limiter.hit(`mfa:${userId}`, MAX_ATTEMPTS, ATTEMPT_WINDOW_SEC))) {
      throw new AppError(
        ErrorCode.RATE_LIMITED,
        'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.',
        429,
      );
    }
  }

  async status(auth: AuthContext): Promise<MfaStatusDto> {
    this.requireBackoffice(auth);
    const [mfa, left] = await Promise.all([
      this.prisma.userMfa.findUnique({ where: { userId: auth.user.id } }),
      this.prisma.userRecoveryCode.count({ where: { userId: auth.user.id, usedAt: null } }),
    ]);
    return {
      enrolled: Boolean(mfa?.confirmedAt),
      required: this.config.ADMIN_MFA === 'required',
      recoveryCodesLeft: left,
      state: auth.mfaState,
    };
  }

  /** Inicia (o reinicia) el enrolamiento: genera un secreto nuevo que solo cuenta cuando se confirma con un código. */
  async beginSetup(auth: AuthContext, meta: RequestMeta): Promise<MfaSetupDto> {
    this.requireBackoffice(auth);
    const existing = await this.prisma.userMfa.findUnique({ where: { userId: auth.user.id } });
    if (existing?.confirmedAt) {
      throw conflict('La verificación en dos pasos ya está activa en esta cuenta.');
    }
    const secret = generateTotpSecret();
    const secretEnc = this.secretBox.encrypt(secret);
    await this.prisma.userMfa.upsert({
      where: { userId: auth.user.id },
      create: { userId: auth.user.id, secretEnc },
      update: { secretEnc, lastStep: null },
    });
    await this.audit.record({
      actorId: auth.user.id,
      action: 'auth.mfa_setup_started',
      resourceType: 'User',
      resourceId: auth.user.id,
      meta,
    });
    return {
      secret,
      otpauthUri: otpauthUri({
        issuer: this.config.APP_NAME,
        account: auth.user.email,
        secretBase32: secret,
      }),
      issuer: this.config.APP_NAME,
      account: auth.user.email,
    };
  }

  /** Confirma el enrolamiento con un primer código válido y entrega los códigos de recuperación (una sola vez). */
  async enable(auth: AuthContext, code: string, meta: RequestMeta): Promise<MfaRecoveryCodesDto> {
    this.requireBackoffice(auth);
    await this.attempt(auth.user.id);
    const mfa = await this.prisma.userMfa.findUnique({ where: { userId: auth.user.id } });
    if (!mfa) throw conflict('Primero genera el secreto de tu app autenticadora.');
    if (mfa.confirmedAt) throw conflict('La verificación en dos pasos ya está activa.');
    const step = verifyTotp(this.secretBox.decrypt(mfa.secretEnc), code, Date.now());
    if (step === null) {
      await this.audit.record({
        actorId: auth.user.id,
        action: 'auth.mfa_setup_failed',
        resourceType: 'User',
        resourceId: auth.user.id,
        meta,
      });
      throw invalidCode();
    }
    const codes = Array.from({ length: RECOVERY_CODES }, () => generateRecoveryCode());
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.userMfa.updateMany({
        where: { id: mfa.id, confirmedAt: null },
        data: { confirmedAt: new Date(), lastStep: step },
      });
      if (claimed.count !== 1) throw conflict('La verificación en dos pasos ya está activa.');
      await tx.userRecoveryCode.deleteMany({ where: { userId: auth.user.id } });
      await tx.userRecoveryCode.createMany({
        data: codes.map((c) => ({
          userId: auth.user.id,
          codeHash: sha256(normalizeRecoveryCode(c)),
        })),
      });
      // Esta sesión queda verificada; cualquier otra sesión (posiblemente ajena) se cierra.
      await tx.session.update({
        where: { id: auth.sessionId },
        data: { mfaVerifiedAt: new Date() },
      });
      await tx.session.updateMany({
        where: { userId: auth.user.id, revokedAt: null, id: { not: auth.sessionId } },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          action: 'auth.mfa_enabled',
          resourceType: 'User',
          resourceId: auth.user.id,
          meta,
        },
        tx,
      );
    });
    return { recoveryCodes: codes };
  }

  /** Verifica un código TOTP del usuario (para el login y para acciones sensibles). */
  private async checkTotp(userId: string, code: string): Promise<boolean> {
    const mfa = await this.prisma.userMfa.findUnique({ where: { userId } });
    if (!mfa?.confirmedAt) return false;
    const step = verifyTotp(this.secretBox.decrypt(mfa.secretEnc), code, Date.now(), mfa.lastStep);
    if (step === null) return false;
    // Atómico: de dos peticiones con el mismo código solo una lo consume.
    const claimed = await this.prisma.userMfa.updateMany({
      where: { id: mfa.id, OR: [{ lastStep: null }, { lastStep: { lt: step } }] },
      data: { lastStep: step },
    });
    return claimed.count === 1;
  }

  private async consumeRecovery(userId: string, raw: string): Promise<boolean> {
    const claimed = await this.prisma.userRecoveryCode.updateMany({
      where: { userId, codeHash: sha256(normalizeRecoveryCode(raw)), usedAt: null },
      data: { usedAt: new Date() },
    });
    return claimed.count === 1;
  }

  /** Supera el desafío de esta sesión con un código de la app o con uno de recuperación. */
  async verify(
    auth: AuthContext,
    input: { code?: string; recoveryCode?: string },
    meta: RequestMeta,
  ): Promise<MfaStatusDto & { recoveryCodeUsed: boolean }> {
    this.requireBackoffice(auth);
    if (auth.mfaState === 'enroll') {
      throw new AppError(
        ErrorCode.MFA_ENROLLMENT_REQUIRED,
        'Configura la verificación en dos pasos para continuar.',
        403,
      );
    }
    if (auth.mfaState === 'ok') {
      return { ...(await this.status(auth)), recoveryCodeUsed: false };
    }
    await this.attempt(auth.user.id);
    const usedRecovery = Boolean(input.recoveryCode);
    const ok = input.recoveryCode
      ? await this.consumeRecovery(auth.user.id, input.recoveryCode)
      : await this.checkTotp(auth.user.id, input.code ?? '');
    if (!ok) {
      await this.audit.record({
        actorId: auth.user.id,
        action: 'auth.mfa_failed',
        resourceType: 'User',
        resourceId: auth.user.id,
        meta,
        metadata: { method: usedRecovery ? 'recovery' : 'totp' },
      });
      throw invalidCode();
    }
    await this.prisma.session.update({
      where: { id: auth.sessionId },
      data: { mfaVerifiedAt: new Date() },
    });
    await this.audit.record({
      actorId: auth.user.id,
      action: usedRecovery ? 'auth.mfa_recovery_used' : 'auth.mfa_verified',
      resourceType: 'User',
      resourceId: auth.user.id,
      meta,
    });
    return {
      ...(await this.status({ ...auth, mfaState: 'ok' })),
      recoveryCodeUsed: usedRecovery,
    };
  }

  private async requireVerifiedFactor(auth: AuthContext, code: string): Promise<void> {
    this.requireBackoffice(auth);
    if (auth.mfaState !== 'ok') throw forbidden();
    await this.attempt(auth.user.id);
    if (!(await this.checkTotp(auth.user.id, code))) throw invalidCode();
  }

  /** Genera códigos de recuperación nuevos (los anteriores dejan de servir). Pide un código de la app. */
  async regenerateRecoveryCodes(
    auth: AuthContext,
    code: string,
    meta: RequestMeta,
  ): Promise<MfaRecoveryCodesDto> {
    await this.requireVerifiedFactor(auth, code);
    const codes = Array.from({ length: RECOVERY_CODES }, () => generateRecoveryCode());
    await this.prisma.$transaction(async (tx) => {
      await tx.userRecoveryCode.deleteMany({ where: { userId: auth.user.id } });
      await tx.userRecoveryCode.createMany({
        data: codes.map((c) => ({
          userId: auth.user.id,
          codeHash: sha256(normalizeRecoveryCode(c)),
        })),
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          action: 'auth.mfa_recovery_regenerated',
          resourceType: 'User',
          resourceId: auth.user.id,
          meta,
        },
        tx,
      );
    });
    return { recoveryCodes: codes };
  }

  /** Desactiva el factor. No se permite si la política lo exige; pide la contraseña y un código vigente. */
  async disable(
    auth: AuthContext,
    input: { password: string; code: string },
    meta: RequestMeta,
  ): Promise<void> {
    this.requireBackoffice(auth);
    if (this.config.ADMIN_MFA === 'required') {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'La plataforma exige la verificación en dos pasos: no se puede desactivar.',
        403,
      );
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    if (!user.hasPassword || !(await this.passwords.verify(user.passwordHash, input.password))) {
      throw new AppError(ErrorCode.INVALID_CREDENTIALS, 'La contraseña no es correcta.', 400);
    }
    await this.requireVerifiedFactor(auth, input.code);
    await this.prisma.$transaction(async (tx) => {
      await tx.userMfa.deleteMany({ where: { userId: auth.user.id } });
      await tx.userRecoveryCode.deleteMany({ where: { userId: auth.user.id } });
      await tx.session.updateMany({
        where: { userId: auth.user.id, revokedAt: null, id: { not: auth.sessionId } },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        {
          actorId: auth.user.id,
          action: 'auth.mfa_disabled',
          resourceType: 'User',
          resourceId: auth.user.id,
          meta,
        },
        tx,
      );
    });
  }

  /** Restablecimiento operativo (dispositivo perdido y sin códigos): lo ejecuta infraestructura, queda auditado. */
  async resetForOperator(email: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { emailNormalized: email.trim().toLowerCase() },
      select: { id: true },
    });
    if (!user) return false;
    await this.prisma.$transaction(async (tx) => {
      await tx.userMfa.deleteMany({ where: { userId: user.id } });
      await tx.userRecoveryCode.deleteMany({ where: { userId: user.id } });
      await this.sessions.revokeAllForUser(user.id, tx);
      await this.audit.record(
        {
          actorId: null,
          action: 'auth.mfa_reset_by_operator',
          resourceType: 'User',
          resourceId: user.id,
        },
        tx,
      );
    });
    return true;
  }
}
