import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import {
  MerchantPermission,
  PlatformPermission,
  platformRoleHas,
  type MerchantChangeDto,
  type Paginated,
} from '@marketplace/contracts';
import {
  adminChangesQuerySchema,
  changeDecisionSchema,
  ownershipChangeSchema,
  taxChangeSchema,
  z,
} from '@marketplace/validators';
import {
  CurrentAuth,
  CurrentMerchant,
  MerchantScoped,
  Meta,
  PlatformPermissions,
} from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { MerchantChangesService } from './merchant-changes.service.js';

const uuid = new ParseUUIDPipe();

/** Cambios de RUC y de titular del comercio ACTIVO. Solo el titular los pide (la API lo vuelve a verificar). */
@ApiTags('seller')
@Controller('seller/merchant-changes')
export class SellerMerchantChangesController {
  constructor(private readonly changes: MerchantChangesService) {}

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @Get()
  list(@CurrentMerchant() ctx: MerchantContext): Promise<MerchantChangeDto[]> {
    return this.changes.listMine(ctx);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @RateLimit({ name: 'merchant-change', limit: 10, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(taxChangeSchema) })
  @Post('tax-profile')
  requestTax(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(taxChangeSchema)) body: z.infer<typeof taxChangeSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<MerchantChangeDto> {
    return this.changes.requestTax(auth, ctx, body, meta);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @RateLimit({ name: 'merchant-change', limit: 10, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(ownershipChangeSchema) })
  @Post('ownership')
  requestOwnership(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(ownershipChangeSchema)) body: z.infer<typeof ownershipChangeSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<MerchantChangeDto> {
    return this.changes.requestOwnership(auth, ctx, body, meta);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<MerchantChangeDto[]> {
    return this.changes.cancel(auth, ctx, id, meta);
  }
}

/** Cola de cambios sensibles en el backoffice. Decidir exige permiso de revisión de comercios. */
@ApiTags('admin')
@Controller('admin/merchant-changes')
export class AdminMerchantChangesController {
  constructor(private readonly changes: MerchantChangesService) {}

  @PlatformPermissions(PlatformPermission.MERCHANTS_READ)
  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(adminChangesQuerySchema)) query: z.infer<typeof adminChangesQuerySchema>,
  ): Promise<Paginated<MerchantChangeDto>> {
    return this.changes.listAdmin(
      query,
      platformRoleHas(auth.user.platformRole, PlatformPermission.MERCHANTS_READ_SENSITIVE),
    );
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @RateLimit({ name: 'merchant-change-decide', limit: 60, windowSec: 600 })
  @Post(':id/approve')
  @HttpCode(200)
  approve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(changeDecisionSchema)) body: z.infer<typeof changeDecisionSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<MerchantChangeDto> {
    return this.changes.decide(auth, id, 'APPROVED', body.note, meta);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @RateLimit({ name: 'merchant-change-decide', limit: 60, windowSec: 600 })
  @Post(':id/reject')
  @HttpCode(200)
  reject(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(changeDecisionSchema)) body: z.infer<typeof changeDecisionSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<MerchantChangeDto> {
    return this.changes.decide(auth, id, 'REJECTED', body.note, meta);
  }
}
