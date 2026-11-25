import { Controller, Get, NotFoundException, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { SessionAudience } from '@marketplace/contracts';
import { Inject } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../config/app-config.js';
import { Meta, Public } from '../../access/access.decorators.js';
import { RateLimit } from '../../../shared/security/rate-limit.js';
import type { RequestMeta } from '../../../shared/http/request-context.js';
import { parseCookie } from '../../../shared/http/audience.js';
import { SessionService } from '../session.service.js';
import { FakeOidcProvider } from './fake-oidc.provider.js';
import { OIDC_COOKIE, OidcError, OidcService, safeReturnTo } from './oidc.service.js';

const COOKIE_PATH = '/api/v1/auth/google';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

@ApiTags('auth')
@Public()
@Controller('auth/google')
export class OidcController {
  constructor(
    private readonly oidc: OidcService,
    private readonly sessions: SessionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private secure(): boolean {
    return this.config.COOKIE_SECURE ?? this.config.NODE_ENV === 'production';
  }

  private fail(res: Response, audience: SessionAudience, reason: string): void {
    res.clearCookie(OIDC_COOKIE, { path: COOKIE_PATH });
    res.redirect(302, `${this.oidc.appUrl(audience)}/ingresar?error=google_${reason}`);
  }

  /** Inicia el flujo: guarda el estado en una cookie y redirige al proveedor. */
  @RateLimit({ name: 'oidc-start', limit: 30, windowSec: 300 })
  @Get('start')
  start(
    @Query('audience') audienceRaw: string | undefined,
    @Query('returnTo') returnTo: string | undefined,
    @Res() res: Response,
  ): void {
    // Solo tienda y vendedor: el backoffice (ADMIN) sigue con contraseña y MFA.
    if (audienceRaw !== 'SELLER' && audienceRaw !== 'STOREFRONT')
      return this.fail(res, 'STOREFRONT', 'unavailable');
    const audience: SessionAudience = audienceRaw;
    try {
      const { url, cookie, maxAgeMs } = this.oidc.start(audience, returnTo);
      res.cookie(OIDC_COOKIE, cookie, {
        httpOnly: true,
        sameSite: 'lax',
        secure: this.secure(),
        path: COOKIE_PATH,
        maxAge: maxAgeMs,
      });
      res.redirect(302, url);
    } catch (e) {
      if (e instanceof OidcError) return this.fail(res, audience, e.reason);
      throw e;
    }
  }

  @RateLimit({ name: 'oidc-callback', limit: 30, windowSec: 300 })
  @Get('callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') providerError: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    const cookie = parseCookie(req.headers.cookie, OIDC_COOKIE);
    const audience = this.oidc.readState(cookie)?.audience ?? 'STOREFRONT';
    if (providerError) return this.fail(res, audience, 'invalid');
    try {
      const done = await this.oidc.complete(cookie, { code, state }, meta);
      res.clearCookie(OIDC_COOKIE, { path: COOKIE_PATH });
      this.sessions.setCookie(res, done.audience, done.token, done.ttlMs);
      res.redirect(
        302,
        `${this.oidc.appUrl(done.audience)}${safeReturnTo(done.returnTo, done.audience)}`,
      );
    } catch (e) {
      if (e instanceof OidcError) return this.fail(res, audience, e.reason);
      throw e;
    }
  }

  /* ---------- IdP simulado (solo con OIDC_PROVIDER=fake) ---------- */

  private fake(): FakeOidcProvider {
    const p = this.oidc.provider;
    if (!(p instanceof FakeOidcProvider)) throw new NotFoundException();
    return p;
  }

  /** Pantalla de consentimiento FALSA para elegir con qué correo «entrar con Google» en desarrollo. */
  @Get('fake/authorize')
  fakeAuthorize(
    @Query('state') state = '',
    @Query('nonce') nonce = '',
    @Query('challenge') challenge = '',
    @Res() res: Response,
  ): void {
    this.fake();
    res.type('html').setHeader('cache-control', 'no-store')
      .send(`<!doctype html><html lang="es"><meta charset="utf-8"><title>Google (simulado)</title>
<body style="font-family:system-ui,sans-serif;background:#f4f4f5;margin:0;display:grid;place-items:center;min-height:100vh">
<form method="get" action="${COOKIE_PATH}/fake/consent" style="background:#fff;border:1px solid #ececee;border-radius:8px;padding:28px;width:min(380px,92vw)">
<p style="font-size:12px;color:#b45309;margin:0 0 8px">SIMULADO · solo desarrollo. No es Google.</p>
<h1 style="font-size:20px;margin:0 0 16px">Elige una cuenta</h1>
<label style="display:block;font-size:14px;margin-bottom:12px">Correo<br><input name="email" type="email" required style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #d4d4d8;border-radius:6px"></label>
<label style="display:block;font-size:14px;margin-bottom:12px">Nombre<br><input name="name" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #d4d4d8;border-radius:6px"></label>
<label style="display:block;font-size:14px;margin-bottom:16px"><input name="verified" type="checkbox" value="1" checked> Google confirma este correo</label>
<input type="hidden" name="state" value="${esc(state)}"><input type="hidden" name="nonce" value="${esc(nonce)}"><input type="hidden" name="challenge" value="${esc(challenge)}">
<button style="width:100%;padding:11px;background:#09090b;color:#fff;border:0;border-radius:6px;font-size:15px;cursor:pointer">Continuar</button>
</form></body></html>`);
  }

  @Get('fake/consent')
  fakeConsent(
    @Query('email') email = '',
    @Query('name') name = '',
    @Query('verified') verified = '',
    @Query('state') state = '',
    @Query('nonce') nonce = '',
    @Query('challenge') challenge = '',
    @Res() res: Response,
  ): void {
    const fake = this.fake();
    const code = fake.issueCode({
      email: email.trim().slice(0, 254),
      name: name.trim().slice(0, 80) || null,
      emailVerified: verified === '1',
      nonce,
      challenge,
    });
    // Siempre al callback del mismo origen: no se acepta un destino enviado por el cliente.
    res.redirect(
      302,
      `${COOKIE_PATH}/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    );
  }
}
