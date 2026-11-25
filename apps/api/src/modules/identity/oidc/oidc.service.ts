import { createHash } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@marketplace/database';
import type { SessionAudience } from '@marketplace/contracts';
import { SecretBox, randomToken } from '@marketplace/core';
import { normalizeEmail } from '@marketplace/validators';
import { APP_CONFIG, type AppConfig } from '../../../config/app-config.js';
import { PRISMA } from '../../../shared/prisma/prisma.module.js';
import { AuditService } from '../../../shared/events/audit.service.js';
import type { RequestMeta } from '../../../shared/http/request-context.js';
import { PasswordService } from '../password.service.js';
import { SessionService } from '../session.service.js';
import { OIDC_PROVIDER, type OidcProfile, type OidcProvider } from './oidc.types.js';

/** Motivos de fallo que la UI puede mostrar sin revelar detalles internos. */
export type OidcFailure =
  'unavailable' | 'invalid' | 'unverified_email' | 'blocked' | 'invite_only';
export class OidcError extends Error {
  constructor(readonly reason: OidcFailure) {
    super(reason);
  }
}

export const OIDC_COOKIE = 'mp_oidc';
const STATE_TTL_MS = 10 * 60_000;

interface StatePayload {
  state: string;
  nonce: string;
  verifier: string;
  audience: SessionAudience;
  returnTo: string;
  exp: number;
}

const DEFAULT_RETURN: Record<SessionAudience, string> = {
  STOREFRONT: '/cuenta',
  SELLER: '/dashboard',
  ADMIN: '/',
};

/** Solo rutas internas: evita redirecciones abiertas (`//host`, `https://…`, barras invertidas). */
export function safeReturnTo(value: string | undefined, audience: SessionAudience): string {
  if (!value || value.length > 200) return DEFAULT_RETURN[audience];
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return DEFAULT_RETURN[audience];
  if ([...value].some((c) => c.charCodeAt(0) < 32)) return DEFAULT_RETURN[audience];
  return value;
}

/**
 * «Continuar con Google» (OpenID Connect, código + PKCE). El estado vive en una cookie cifrada y autenticada de
 * 10 minutos (sin tablas ni Redis). La identidad se vincula por (proveedor, sub); el correo solo se usa si el proveedor
 * lo marca como verificado. El backoffice (ADMIN) queda fuera: sigue con contraseña.
 */
@Injectable()
export class OidcService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly box: SecretBox,
    private readonly sessions: SessionService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    @Optional() @Inject(OIDC_PROVIDER) readonly provider: OidcProvider | null,
  ) {}

  get enabled(): boolean {
    return this.provider !== null;
  }

  appUrl(audience: SessionAudience): string {
    return audience === 'SELLER' ? this.config.SELLER_URL : this.config.STOREFRONT_URL;
  }

  redirectUri(audience: SessionAudience): string {
    return `${this.appUrl(audience)}/api/v1/auth/google/callback`;
  }

  start(audience: SessionAudience, returnTo: string | undefined) {
    if (!this.provider || audience === 'ADMIN') throw new OidcError('unavailable');
    const payload: StatePayload = {
      state: randomToken(24),
      nonce: randomToken(24),
      verifier: randomToken(32),
      audience,
      returnTo: safeReturnTo(returnTo, audience),
      exp: Date.now() + STATE_TTL_MS,
    };
    const url = this.provider.authorizeUrl({
      state: payload.state,
      nonce: payload.nonce,
      codeChallenge: createHash('sha256').update(payload.verifier).digest('base64url'),
      redirectUri: this.redirectUri(audience),
    });
    return { url, cookie: this.box.encrypt(JSON.stringify(payload)), maxAgeMs: STATE_TTL_MS };
  }

  /** Lee la cookie de estado (autenticada). Devuelve null si falta, fue alterada o venció. */
  readState(cookie: string | undefined): StatePayload | null {
    if (!cookie) return null;
    try {
      const p = JSON.parse(this.box.decrypt(cookie)) as StatePayload;
      return p.exp > Date.now() ? p : null;
    } catch {
      return null;
    }
  }

  async complete(
    cookie: string | undefined,
    query: { code?: string | undefined; state?: string | undefined },
    meta: RequestMeta,
  ) {
    const st = this.readState(cookie);
    if (!this.provider || !st || !query.code || query.state !== st.state)
      throw new OidcError('invalid');
    let profile: OidcProfile;
    try {
      profile = await this.provider.exchange({
        code: query.code,
        codeVerifier: st.verifier,
        redirectUri: this.redirectUri(st.audience),
        nonce: st.nonce,
      });
    } catch {
      throw new OidcError('invalid');
    }
    if (!profile.emailVerified) throw new OidcError('unverified_email');

    const userId = await this.resolveUser(profile, meta, st.audience);
    const session = await this.sessions.create(userId, st.audience, meta);
    return {
      audience: st.audience,
      returnTo: st.returnTo,
      token: session.token,
      ttlMs: session.ttlMs,
    };
  }

  private async resolveUser(
    profile: OidcProfile,
    meta: RequestMeta,
    audience: SessionAudience,
  ): Promise<string> {
    // Dos intentos: la creación concurrente de la misma identidad choca con el índice único y se relee.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await this.resolveOnce(profile, meta, audience);
      } catch (e) {
        if (
          attempt === 0 &&
          e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === 'P2002'
        )
          continue;
        throw e;
      }
    }
    throw new OidcError('invalid');
  }

  private async resolveOnce(
    profile: OidcProfile,
    meta: RequestMeta,
    audience: SessionAudience,
  ): Promise<string> {
    const emailNormalized = normalizeEmail(profile.email);
    const identity = await this.prisma.userIdentity.findUnique({
      where: { provider_subject: { provider: profile.provider, subject: profile.subject } },
      include: { user: true },
    });
    if (identity) {
      if (identity.user.status !== 'ACTIVE') throw new OidcError('blocked');
      await this.prisma.$transaction([
        this.prisma.userIdentity.update({
          where: { id: identity.id },
          data: { lastLoginAt: new Date() },
        }),
        this.prisma.user.update({
          where: { id: identity.userId },
          data: { lastLoginAt: new Date() },
        }),
      ]);
      return identity.userId;
    }

    const existing = await this.prisma.user.findUnique({ where: { emailNormalized } });
    if (existing) {
      if (existing.status !== 'ACTIVE') throw new OidcError('blocked');
      // Vincular solo si el proveedor verificó ESTE correo. Si la cuenta existente nunca confirmó su correo, pudo
      // haberla creado un tercero con la contraseña que eligió (pre-secuestro): se invalida esa contraseña y las
      // sesiones antes de entregar la cuenta a quien demostró ser el titular del correo.
      const hijackable = existing.emailVerifiedAt === null;
      const passwordHash = hijackable
        ? await this.passwords.hash(randomToken(32))
        : existing.passwordHash;
      await this.prisma.$transaction(async (tx) => {
        await tx.userIdentity.create({
          data: {
            userId: existing.id,
            provider: profile.provider,
            subject: profile.subject,
            email: profile.email,
            lastLoginAt: new Date(),
          },
        });
        await tx.user.update({
          where: { id: existing.id },
          data: {
            lastLoginAt: new Date(),
            ...(hijackable
              ? { emailVerifiedAt: new Date(), passwordHash, hasPassword: false }
              : {}),
          },
        });
        if (hijackable) await this.sessions.revokeAllForUser(existing.id, tx);
        await this.audit.record(
          {
            actorId: existing.id,
            action: 'auth.google_linked',
            resourceType: 'User',
            resourceId: existing.id,
            metadata: { resetUnverifiedAccount: hijackable },
            meta,
          },
          tx,
        );
      });
      return existing.id;
    }

    // Registro cerrado: Google solo entra a cuentas que ya existen (creadas por invitación), no abre cuentas de negocio.
    if (audience === 'SELLER' && this.config.SELLER_SIGNUP === 'invite') {
      throw new OidcError('invite_only');
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: profile.email.trim(),
          emailNormalized,
          // Sin contraseña propia: el hash es de un valor aleatorio que nadie conoce.
          passwordHash: await this.passwords.hash(randomToken(32)),
          hasPassword: false,
          displayName: (profile.name ?? profile.email.split('@')[0] ?? 'Usuario').slice(0, 80),
          emailVerifiedAt: new Date(),
          lastLoginAt: new Date(),
        },
      });
      await tx.userIdentity.create({
        data: {
          userId: user.id,
          provider: profile.provider,
          subject: profile.subject,
          email: profile.email,
          lastLoginAt: new Date(),
        },
      });
      await this.audit.record(
        {
          actorId: user.id,
          action: 'auth.registered_google',
          resourceType: 'User',
          resourceId: user.id,
          meta,
        },
        tx,
      );
      return user;
    });
    return created.id;
  }
}
