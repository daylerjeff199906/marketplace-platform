import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PlatformPermission,
  type AdminDashboardDto,
  type AdminMerchantDetailDto,
  type AdminMerchantRowDto,
  type AuditLogDto,
  type MerchantAction,
  type Paginated,
} from '@marketplace/contracts';
import {
  adminMerchantsQuerySchema,
  auditQuerySchema,
  identityDecisionSchema,
  optionalReasonSchema,
  reasonSchema,
  z,
} from '@marketplace/validators';
import { CurrentAuth, Meta, PlatformPermissions } from '../access/access.decorators.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { AdminMerchantsService } from './admin-merchants.service.js';
import { MerchantLifecycleService } from './merchant-lifecycle.service.js';
import { VerificationService } from './verification.service.js';

@ApiTags('admin')
@Controller('admin')
export class AdminMerchantsController {
  constructor(
    private readonly admin: AdminMerchantsService,
    private readonly lifecycle: MerchantLifecycleService,
    private readonly verification: VerificationService,
  ) {}

  @PlatformPermissions(PlatformPermission.DASHBOARD_READ)
  @Get('dashboard')
  dashboard(): Promise<AdminDashboardDto> {
    return this.admin.dashboard();
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_READ)
  @Get('merchants')
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(adminMerchantsQuerySchema)) query: z.infer<typeof adminMerchantsQuerySchema>,
  ): Promise<Paginated<AdminMerchantRowDto>> {
    return this.admin.list(query, auth.user.platformRole);
  }

  // Declarada antes de ":id" para que "applications" no se interprete como un id.
  @PlatformPermissions(PlatformPermission.MERCHANTS_READ)
  @Get('merchants/applications')
  applications(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(adminMerchantsQuerySchema)) query: z.infer<typeof adminMerchantsQuerySchema>,
  ): Promise<Paginated<AdminMerchantRowDto>> {
    return this.admin.list(query, auth.user.platformRole, { applicationsQueue: true });
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_READ)
  @Get('merchants/:id')
  detail(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminMerchantDetailDto> {
    return this.admin.detail(id, auth.user.platformRole);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @Post('merchants/:id/approve')
  @HttpCode(200)
  approve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(optionalReasonSchema)) body: z.infer<typeof optionalReasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.act(auth, id, 'approve', body.reason, meta);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @Post('merchants/:id/request-changes')
  @HttpCode(200)
  requestChanges(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reasonSchema)) body: z.infer<typeof reasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.act(auth, id, 'request_changes', body.reason, meta);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @Post('merchants/:id/reject')
  @HttpCode(200)
  reject(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reasonSchema)) body: z.infer<typeof reasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.act(auth, id, 'reject', body.reason, meta);
  }

  /** Verificación manual del documento de identidad que el vendedor informó (opcional). */
  @PlatformPermissions(PlatformPermission.MERCHANTS_REVIEW)
  @Post('merchants/:id/identity')
  @HttpCode(200)
  reviewIdentity(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(identityDecisionSchema)) body: z.infer<typeof identityDecisionSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.verification.review(auth, id, body.decision, body.reason, meta);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_SUSPEND)
  @Post('merchants/:id/suspend')
  @HttpCode(200)
  suspend(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reasonSchema)) body: z.infer<typeof reasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.act(auth, id, 'suspend', body.reason, meta);
  }

  @PlatformPermissions(PlatformPermission.MERCHANTS_SUSPEND)
  @Post('merchants/:id/reactivate')
  @HttpCode(200)
  reactivate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reasonSchema)) body: z.infer<typeof reasonSchema>,
    @Meta() meta: RequestMeta,
  ) {
    return this.act(auth, id, 'reactivate', body.reason, meta);
  }

  @PlatformPermissions(PlatformPermission.AUDIT_READ)
  @Get('audit')
  audit(
    @Query(new ZodPipe(auditQuerySchema)) query: z.infer<typeof auditQuerySchema>,
  ): Promise<Paginated<AuditLogDto>> {
    return this.admin.auditLog(query);
  }

  private async act(
    auth: AuthContext,
    id: string,
    action: MerchantAction,
    reason: string | undefined,
    meta: RequestMeta,
  ): Promise<AdminMerchantDetailDto> {
    await this.lifecycle.transition({
      merchantId: id,
      action,
      actorId: auth.user.id,
      reason,
      meta,
    });
    return this.admin.detail(id, auth.user.platformRole);
  }
}
