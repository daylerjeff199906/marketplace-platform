import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import { PlatformPermission } from '@marketplace/contracts';
import { createBusinessSchema, sendSetupLinkSchema, z } from '@marketplace/validators';
import { CurrentAuth, Meta, PlatformPermissions } from '../access/access.decorators.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { BusinessOnboardingService, type BusinessCreated } from './business-onboarding.service.js';

/** Alta de negocios y enlaces de activación desde el backoffice (el registro público está cerrado). */
@ApiTags('admin')
@Controller('admin/merchants')
export class AdminBusinessesController {
  constructor(private readonly businesses: BusinessOnboardingService) {}

  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @RateLimit({ name: 'business-create', limit: 60, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(createBusinessSchema) })
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(createBusinessSchema)) body: z.infer<typeof createBusinessSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<BusinessCreated> {
    return this.businesses.create(auth, body, meta);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @RateLimit({ name: 'business-setup-link', limit: 60, windowSec: 3600 })
  @Post(':id/setup-link')
  @HttpCode(200)
  setupLink(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(sendSetupLinkSchema)) body: z.infer<typeof sendSetupLinkSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<{ setupUrl: string }> {
    return this.businesses.resendSetup(auth, id, body.sendEmail, meta);
  }
}
