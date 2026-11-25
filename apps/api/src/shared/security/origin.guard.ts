import {
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@marketplace/contracts';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { AppError } from '../http/app-error.js';
import type { AppRequest } from '../http/request-context.js';

export const SKIP_ORIGIN_CHECK = 'skipOriginCheck';
/** Para callbacks de terceros (webhooks) autenticados por firma, no por cookie. */
export const SkipOriginCheck = () => SetMetadata(SKIP_ORIGIN_CHECK, true);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Mitigación CSRF para sesiones por cookie: toda mutación que llegue con cookie de sesión
 * debe declarar un Origin de nuestras apps (SameSite=Lax es la primera barrera, esta la segunda).
 */
@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowed: Set<string>;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly reflector: Reflector,
  ) {
    const urls = [config.STOREFRONT_URL, config.SELLER_URL, config.ADMIN_URL, config.API_BASE_URL];
    this.allowed = new Set(urls.flatMap(expandLoopback));
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AppRequest>();
    if (SAFE_METHODS.has(req.method)) return true;
    if (
      this.reflector.getAllAndOverride<boolean>(SKIP_ORIGIN_CHECK, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }
    if (!/(?:^|;\s*)mp_(?:sf|seller|admin)=/.test(req.headers.cookie ?? '')) return true;
    const origin = req.headers.origin ?? originOf(req.headers.referer);
    if (!origin || !this.allowed.has(origin)) {
      throw new AppError(ErrorCode.FORBIDDEN, 'Origen de la solicitud no permitido', 403);
    }
    return true;
  }
}

function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

/** En desarrollo localhost y 127.0.0.1 son intercambiables. */
function expandLoopback(url: string): string[] {
  const origin = new URL(url).origin;
  const variants = [origin];
  if (origin.includes('127.0.0.1')) variants.push(origin.replace('127.0.0.1', 'localhost'));
  if (origin.includes('//localhost')) variants.push(origin.replace('//localhost', '//127.0.0.1'));
  return variants;
}
