import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import type { MfaRecoveryCodesDto, MfaSetupDto, MfaStatusDto } from '@marketplace/contracts';
import { mfaCodeSchema, mfaDisableSchema, mfaVerifySchema, z } from '@marketplace/validators';
import { AllowMfaPending, CurrentAuth, Meta } from '../access/access.decorators.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { MfaService } from './mfa.service.js';

/**
 * Verificación en dos pasos (TOTP) del backoffice. Estas rutas son las únicas que acepta una sesión de administrador
 * que aún no superó (o no configuró) el segundo factor; solo el personal de plataforma puede usarlas.
 */
@ApiTags('auth')
@Controller('auth/mfa')
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @AllowMfaPending()
  @Get()
  status(@CurrentAuth() auth: AuthContext): Promise<MfaStatusDto> {
    return this.mfa.status(auth);
  }

  @AllowMfaPending()
  @RateLimit({ name: 'mfa-setup', limit: 10, windowSec: 600 })
  @Post('setup')
  @HttpCode(200)
  setup(@CurrentAuth() auth: AuthContext, @Meta() meta: RequestMeta): Promise<MfaSetupDto> {
    return this.mfa.beginSetup(auth, meta);
  }

  @AllowMfaPending()
  @RateLimit({ name: 'mfa-enable', limit: 20, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(mfaCodeSchema) })
  @Post('enable')
  @HttpCode(200)
  enable(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(mfaCodeSchema)) body: z.infer<typeof mfaCodeSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<MfaRecoveryCodesDto> {
    return this.mfa.enable(auth, body.code, meta);
  }

  @AllowMfaPending()
  @RateLimit({ name: 'mfa-verify', limit: 30, windowSec: 300 })
  @ApiBody({ schema: toOpenApiSchema(mfaVerifySchema) })
  @Post('verify')
  @HttpCode(200)
  verify(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(mfaVerifySchema)) body: z.infer<typeof mfaVerifySchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.mfa.verify(auth, body, meta);
  }

  @RateLimit({ name: 'mfa-recovery', limit: 10, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(mfaCodeSchema) })
  @Post('recovery-codes')
  @HttpCode(200)
  regenerate(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(mfaCodeSchema)) body: z.infer<typeof mfaCodeSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<MfaRecoveryCodesDto> {
    return this.mfa.regenerateRecoveryCodes(auth, body.code, meta);
  }

  @RateLimit({ name: 'mfa-disable', limit: 5, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(mfaDisableSchema) })
  @Post('disable')
  @HttpCode(204)
  async disable(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(mfaDisableSchema)) body: z.infer<typeof mfaDisableSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.mfa.disable(auth, body, meta);
  }
}
