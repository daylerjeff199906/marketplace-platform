import { Inject, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import type { PrismaClient } from '@marketplace/database';
import type { MfaSessionState, SessionAudience } from '@marketplace/contracts';
import { randomToken, sha256 } from '@marketplace/core';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { COOKIE_NAMES } from '../../shared/http/audience.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';

const TOUCH_INTERVAL_MS = 5 * 60_000;
/** Una sesión que aún no superó el segundo factor caduca pronto: no es un acceso, es un paso del login. */
const MFA_PENDING_TTL_MS = 15 * 60_000;

@Injectable()
export class SessionService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  ttlMs(audience: SessionAudience): number {
    const hours =
      audience === 'ADMIN' ? this.config.ADMIN_SESSION_TTL_HOURS : this.config.SESSION_TTL_HOURS;
    return hours * 3_600_000;
  }

  /** Crea una sesión opaca; solo el hash SHA-256 se persiste. */
  async create(userId: string, audience: SessionAudience, meta: Partial<RequestMeta>) {
    const token = randomToken(32);
    const ttl = this.ttlMs(audience);
    await this.prisma.session.create({
      data: {
        userId,
        audience,
        tokenHash: sha256(token),
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
        expiresAt: new Date(Date.now() + ttl),
      },
    });
    return { token, ttlMs: ttl };
  }

  /**
   * Estado del segundo factor de una sesión. Solo el backoffice lo exige: con un factor confirmado, cada sesión debe
   * superar el desafío; sin él, la política `required` obliga a configurarlo antes de operar.
   */
  async mfaStateFor(
    userId: string,
    audience: SessionAudience,
    verifiedAt: Date | null,
  ): Promise<MfaSessionState> {
    if (audience !== 'ADMIN' || verifiedAt) return 'ok';
    const mfa = await this.prisma.userMfa.findUnique({
      where: { userId },
      select: { confirmedAt: true },
    });
    if (mfa?.confirmedAt) return 'challenge';
    return this.config.ADMIN_MFA === 'required' ? 'enroll' : 'ok';
  }

  async authenticate(token: string, audience: SessionAudience): Promise<AuthContext | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: true },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.audience !== audience ||
      session.user.status !== 'ACTIVE'
    ) {
      return null;
    }
    const mfaState = await this.mfaStateFor(session.userId, audience, session.mfaVerifiedAt);
    if (mfaState !== 'ok' && Date.now() - session.createdAt.getTime() > MFA_PENDING_TTL_MS) {
      return null;
    }
    if (Date.now() - session.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastUsedAt: new Date() },
      });
    }
    return {
      sessionId: session.id,
      audience: session.audience,
      activeMerchantId: session.activeMerchantId,
      mfaState,
      user: {
        id: session.user.id,
        email: session.user.email,
        displayName: session.user.displayName,
        phone: session.user.phone,
        platformRole: session.user.platformRole,
        emailVerifiedAt: session.user.emailVerifiedAt,
      },
    };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllForUser(
    userId: string,
    db: Pick<PrismaClient, 'session'> = this.prisma,
  ): Promise<void> {
    await db.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  setCookie(res: Response, audience: SessionAudience, token: string, ttlMs: number): void {
    res.cookie(COOKIE_NAMES[audience], token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.COOKIE_SECURE ?? this.config.NODE_ENV === 'production',
      path: '/',
      maxAge: ttlMs,
    });
  }

  clearCookie(res: Response, audience: SessionAudience): void {
    res.clearCookie(COOKIE_NAMES[audience], {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.COOKIE_SECURE ?? this.config.NODE_ENV === 'production',
      path: '/',
    });
  }
}
