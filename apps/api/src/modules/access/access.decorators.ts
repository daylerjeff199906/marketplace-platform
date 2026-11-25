import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { MerchantPermission, PlatformPermission } from '@marketplace/contracts';
import {
  requestMeta,
  type AppRequest,
  type AuthContext,
  type MerchantContext,
} from '../../shared/http/request-context.js';

export const IS_PUBLIC = 'isPublic';
/** Por defecto TODA ruta exige sesión (fail-closed); @Public() es la excepción explícita. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const MFA_PENDING_OK = 'mfaPendingOk';
/** La ruta es accesible con una sesión de backoffice que aún no superó (o no configuró) el segundo factor. */
export const AllowMfaPending = () => SetMetadata(MFA_PENDING_OK, true);

export const PLATFORM_PERMISSIONS = 'platformPermissions';
/** El usuario autenticado debe tener un rol de plataforma con TODOS estos permisos. */
export const PlatformPermissions = (...permissions: PlatformPermission[]) =>
  SetMetadata(PLATFORM_PERMISSIONS, permissions);

export const MERCHANT_SCOPE = 'merchantScope';
export interface MerchantScopeOptions {
  permission?: MerchantPermission;
}
/** La ruta opera sobre el comercio activo de la sesión; el rol se deriva de la membresía en BD. */
export const MerchantScoped = (permission?: MerchantPermission) =>
  SetMetadata(MERCHANT_SCOPE, { permission } satisfies MerchantScopeOptions);

export const CurrentAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthContext =>
    ctx.switchToHttp().getRequest<AppRequest>().auth as AuthContext,
);

export const CurrentMerchant = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): MerchantContext =>
    ctx.switchToHttp().getRequest<AppRequest>().merchantCtx as MerchantContext,
);

export const Meta = createParamDecorator((_: unknown, ctx: ExecutionContext) =>
  requestMeta(ctx.switchToHttp().getRequest<AppRequest>()),
);

export const RawRequest = createParamDecorator((_: unknown, ctx: ExecutionContext): AppRequest =>
  ctx.switchToHttp().getRequest<AppRequest>(),
);
