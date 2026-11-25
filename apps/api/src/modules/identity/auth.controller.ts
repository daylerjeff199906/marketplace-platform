import { Body, Controller, Get, HttpCode, Patch, Post, Res } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { MeDto } from '@marketplace/contracts';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  setupAccountSchema,
  setupPreviewSchema,
  updateMeSchema,
  verifyEmailSchema,
  type LoginInput,
  type RegisterInput,
  z,
} from '@marketplace/validators';
import { AllowMfaPending, CurrentAuth, Meta, Public } from '../access/access.decorators.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { AccountSetupService } from './account-setup.service.js';
import { AuthService } from './auth.service.js';
import { SessionService } from './session.service.js';

@ApiTags('auth')
@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly setup: AccountSetupService,
  ) {}

  @Public()
  @RateLimit({ name: 'register', limit: 10, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(registerSchema) })
  @Post('auth/register')
  @HttpCode(202)
  async register(
    @Body(new ZodPipe(registerSchema)) body: RegisterInput,
    @Meta() meta: RequestMeta,
  ) {
    await this.auth.register(body, meta);
    // Misma respuesta exista o no la cuenta (anti-enumeración).
    return {
      status: 'accepted',
      message: 'Si el correo es válido, te enviamos un mensaje para confirmar tu cuenta.',
    };
  }

  @Public()
  @RateLimit({ name: 'login', limit: 20, windowSec: 300 })
  @ApiBody({ schema: toOpenApiSchema(loginSchema) })
  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginInput,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeDto> {
    const result = await this.auth.login(body, meta);
    this.sessions.setCookie(res, body.audience, result.token, result.ttlMs);
    return result.user;
  }

  @AllowMfaPending()
  @Post('auth/logout')
  @HttpCode(204)
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(auth);
    this.sessions.clearCookie(res, auth.audience);
  }

  @Public()
  @RateLimit({ name: 'forgot', limit: 5, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(forgotPasswordSchema) })
  @Post('auth/password/forgot')
  @HttpCode(202)
  async forgot(
    @Body(new ZodPipe(forgotPasswordSchema)) body: z.infer<typeof forgotPasswordSchema>,
    @Meta() meta: RequestMeta,
  ) {
    await this.auth.requestPasswordReset(body.email, body.audience, meta);
    return {
      status: 'accepted',
      message: 'Si la cuenta existe, enviaremos instrucciones al correo registrado.',
    };
  }

  @Public()
  @RateLimit({ name: 'reset', limit: 10, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(resetPasswordSchema) })
  @Post('auth/password/reset')
  @HttpCode(204)
  async reset(
    @Body(new ZodPipe(resetPasswordSchema)) body: z.infer<typeof resetPasswordSchema>,
    @Meta() meta: RequestMeta,
  ) {
    await this.auth.resetPassword(body.token, body.password, meta);
  }

  @Public()
  @RateLimit({ name: 'verify', limit: 20, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(verifyEmailSchema) })
  @Post('auth/email/verify')
  @HttpCode(204)
  async verify(
    @Body(new ZodPipe(verifyEmailSchema)) body: z.infer<typeof verifyEmailSchema>,
    @Meta() meta: RequestMeta,
  ) {
    await this.auth.verifyEmail(body.token, meta);
  }

  /** Datos para saludar al titular en la pantalla de activación (con el enlace recibido). */
  @Public()
  @RateLimit({ name: 'account-setup-preview', limit: 30, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(setupPreviewSchema) })
  @Post('auth/account/setup/preview')
  @HttpCode(200)
  setupPreview(@Body(new ZodPipe(setupPreviewSchema)) body: z.infer<typeof setupPreviewSchema>) {
    return this.setup.preview(body.token);
  }

  /** Activa la cuenta de un negocio creada por el administrador: define la contraseña y abre la sesión del panel. */
  @Public()
  @RateLimit({ name: 'account-setup', limit: 10, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(setupAccountSchema) })
  @Post('auth/account/setup')
  @HttpCode(200)
  async completeSetup(
    @Body(new ZodPipe(setupAccountSchema)) body: z.infer<typeof setupAccountSchema>,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ ok: true }> {
    const done = await this.setup.complete({ token: body.token, password: body.password }, meta);
    this.sessions.setCookie(res, 'SELLER', done.token, done.ttlMs);
    return { ok: true };
  }

  @RateLimit({ name: 'resend', limit: 3, windowSec: 600 })
  @Post('auth/email/resend')
  @HttpCode(202)
  async resend(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(resendVerificationSchema)) body: z.infer<typeof resendVerificationSchema>,
    @Meta() meta: RequestMeta,
  ) {
    await this.auth.resendVerification(auth, body.audience, meta);
    return { status: 'accepted' };
  }

  @AllowMfaPending()
  @Get('me')
  me(@CurrentAuth() auth: AuthContext): Promise<MeDto> {
    return this.auth.me(auth);
  }

  @Patch('me')
  updateMe(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(updateMeSchema)) body: z.infer<typeof updateMeSchema>,
  ): Promise<MeDto> {
    return this.auth.updateMe(auth, body);
  }
}
