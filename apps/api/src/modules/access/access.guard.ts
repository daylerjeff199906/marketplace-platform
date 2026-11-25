import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  merchantRoleHas,
  platformRoleHas,
  type PlatformPermission,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { COOKIE_NAMES, parseCookie, resolveAudience } from '../../shared/http/audience.js';
import { AppError, conflict, forbidden, unauthenticated } from '../../shared/http/app-error.js';
import type { AppRequest } from '../../shared/http/request-context.js';
import { OriginGuard } from '../../shared/security/origin.guard.js';
import { RateLimitGuard } from '../../shared/security/rate-limit.js';
import { SessionService } from '../identity/session.service.js';
import {
  IS_PUBLIC,
  MERCHANT_SCOPE,
  MFA_PENDING_OK,
  PLATFORM_PERMISSIONS,
  type MerchantScopeOptions,
} from './access.decorators.js';

/**
 * Guard global único (orden determinista): origen/CSRF -> rate limit -> autenticación ->
 * permisos de plataforma -> contexto de comercio. Fail-closed: sin @Public() se exige sesión.
 * NUNCA confía en merchantId/role del cliente: el rol sale de la membresía en base de datos.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly origin: OriginGuard,
    private readonly rateLimit: RateLimitGuard,
    private readonly sessions: SessionService,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    this.origin.canActivate(context);
    await this.rateLimit.canActivate(context);

    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<AppRequest>();
    const audience = resolveAudience(req);
    const token = parseCookie(req.headers.cookie, COOKIE_NAMES[audience]);
    if (!token) throw unauthenticated();
    const auth = await this.sessions.authenticate(token, audience);
    if (!auth) throw unauthenticated('Tu sesión expiró. Inicia sesión nuevamente');
    req.auth = auth;

    // Backoffice: exige rol de plataforma aunque la ruta olvide declarar permisos.
    if (audience === 'ADMIN' && !auth.user.platformRole) throw forbidden();

    // Backoffice: una sesión sin segundo factor solo llega a las rutas del propio desafío/enrolamiento.
    if (
      auth.mfaState !== 'ok' &&
      !this.reflector.getAllAndOverride<boolean>(MFA_PENDING_OK, targets)
    ) {
      throw auth.mfaState === 'challenge'
        ? new AppError(
            ErrorCode.MFA_REQUIRED,
            'Ingresa el código de tu app autenticadora para continuar.',
            403,
          )
        : new AppError(
            ErrorCode.MFA_ENROLLMENT_REQUIRED,
            'Configura la verificación en dos pasos para continuar.',
            403,
          );
    }

    const required = this.reflector.getAllAndOverride<PlatformPermission[] | undefined>(
      PLATFORM_PERMISSIONS,
      targets,
    );
    if (required?.length && !required.every((p) => platformRoleHas(auth.user.platformRole, p))) {
      throw forbidden();
    }

    const scope = this.reflector.getAllAndOverride<MerchantScopeOptions | undefined>(
      MERCHANT_SCOPE,
      targets,
    );
    if (scope) await this.resolveMerchantContext(req, scope);
    return true;
  }

  private async resolveMerchantContext(
    req: AppRequest,
    scope: MerchantScopeOptions,
  ): Promise<void> {
    const auth = req.auth!;
    const memberships = await this.prisma.merchantMember.findMany({
      where: { userId: auth.user.id, status: 'ACTIVE' },
      include: { merchant: { select: { id: true, status: true, type: true } } },
    });
    let selected = memberships.find((m) => m.merchantId === auth.activeMerchantId);
    if (!selected) {
      if (memberships.length === 1) {
        selected = memberships[0];
        await this.prisma.session.update({
          where: { id: auth.sessionId },
          data: { activeMerchantId: selected!.merchantId },
        });
      } else {
        throw conflict(
          memberships.length === 0
            ? 'Aún no tienes un comercio. Crea uno para continuar.'
            : 'Selecciona el comercio con el que deseas trabajar.',
          ErrorCode.MERCHANT_CONTEXT_REQUIRED,
        );
      }
    }
    if (!selected)
      throw new AppError(ErrorCode.MERCHANT_CONTEXT_REQUIRED, 'Comercio no disponible', 409);
    if (scope.permission && !merchantRoleHas(selected.role, scope.permission)) throw forbidden();
    req.merchantCtx = {
      merchantId: selected.merchantId,
      role: selected.role,
      merchantStatus: selected.merchant.status,
      merchantType: selected.merchant.type,
    };
  }
}
