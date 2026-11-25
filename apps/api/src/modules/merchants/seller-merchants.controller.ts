import { Body, Controller, Delete, Get, Headers, HttpCode, Patch, Post, Put } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import {
  MerchantPermission,
  type MerchantCapabilitiesDto,
  type MembershipDto,
  type SellerDashboardDto,
  type SellerMerchantDto,
  type StatusEventDto,
} from '@marketplace/contracts';
import {
  createMerchantSchema,
  identityDocSchema,
  selectMerchantSchema,
  taxProfileSchema,
  updateMerchantSchema,
  type CreateMerchantInput,
  type IdentityDocInput,
  type TaxProfileInput,
  type UpdateMerchantInput,
  z,
} from '@marketplace/validators';
import { CurrentAuth, CurrentMerchant, MerchantScoped, Meta } from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { MerchantsService } from './merchants.service.js';
import { VerificationService } from './verification.service.js';

@ApiTags('seller')
@Controller('seller')
export class SellerMerchantsController {
  constructor(
    private readonly merchants: MerchantsService,
    private readonly verification: VerificationService,
  ) {}

  @Get('merchants')
  list(@CurrentAuth() auth: AuthContext): Promise<MembershipDto[]> {
    return this.merchants.listMine(auth.user.id);
  }

  @RateLimit({ name: 'merchant-create', limit: 10, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(createMerchantSchema) })
  @Post('merchants')
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(createMerchantSchema)) body: CreateMerchantInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    return this.merchants.create(auth, body, idempotencyKey, meta);
  }

  @Post('merchants/select')
  @HttpCode(204)
  async select(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(selectMerchantSchema)) body: z.infer<typeof selectMerchantSchema>,
  ): Promise<void> {
    await this.merchants.selectActive(auth, body.merchantId);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_READ)
  @Get('merchants/current')
  current(@CurrentMerchant() ctx: MerchantContext): Promise<SellerMerchantDto> {
    return this.merchants.getCurrent(ctx);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @ApiBody({ schema: toOpenApiSchema(updateMerchantSchema) })
  @Patch('merchants/current')
  update(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(updateMerchantSchema)) body: UpdateMerchantInput,
    @Meta() meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    return this.merchants.updateCurrent(auth, ctx, body, meta);
  }

  @MerchantScoped(MerchantPermission.TAX_UPDATE)
  @ApiBody({ schema: toOpenApiSchema(taxProfileSchema) })
  @Put('merchants/current/tax-profile')
  taxProfile(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(taxProfileSchema)) body: TaxProfileInput,
    @Meta() meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    return this.merchants.upsertTaxProfile(auth, ctx, body, meta);
  }

  /** Documento de identidad OPCIONAL: queda «por verificar» hasta que un administrador lo confirme. */
  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @ApiBody({ schema: toOpenApiSchema(identityDocSchema) })
  @Put('merchants/current/identity')
  identity(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(identityDocSchema)) body: IdentityDocInput,
    @Meta() meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    return this.verification.submit(auth, ctx, body, meta);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_UPDATE)
  @Delete('merchants/current/identity')
  removeIdentity(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Meta() meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    return this.verification.remove(auth, ctx, meta);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_SUBMIT)
  @Post('merchants/current/submit')
  @HttpCode(200)
  submit(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Meta() meta: RequestMeta,
  ): Promise<SellerMerchantDto> {
    return this.merchants.submit(auth, ctx, meta);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_READ)
  @Get('merchants/current/capabilities')
  capabilities(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
  ): Promise<MerchantCapabilitiesDto> {
    return this.merchants.capabilities(auth, ctx);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_READ)
  @Get('merchants/current/timeline')
  timeline(@CurrentMerchant() ctx: MerchantContext): Promise<StatusEventDto[]> {
    return this.merchants.timeline(ctx);
  }

  @MerchantScoped(MerchantPermission.MERCHANT_READ)
  @Get('dashboard')
  dashboard(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
  ): Promise<SellerDashboardDto> {
    return this.merchants.dashboard(auth, ctx);
  }
}
