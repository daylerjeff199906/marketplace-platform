import {
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Redis } from 'ioredis';
import { ErrorCode } from '@marketplace/contracts';
import type { Logger } from '@marketplace/core';
import { APP_CONFIG, LOGGER, type AppConfig } from '../../config/app-config.js';
import { AppError } from '../http/app-error.js';
import type { AppRequest } from '../http/request-context.js';
import { REDIS } from '../redis/redis.module.js';

export const RATE_LIMIT = 'rateLimit';
export interface RateLimitOptions {
  name: string;
  limit: number;
  windowSec: number;
}
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT, options);

@Injectable()
export class RateLimitService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Cuenta un intento. Devuelve false si se superó el límite. Si Redis cae, se permite (y se registra). */
  async hit(key: string, limit: number, windowSec: number): Promise<boolean> {
    try {
      const redisKey = `rl:${key}`;
      const count = await this.redis.incr(redisKey);
      if (count === 1) await this.redis.expire(redisKey, windowSec);
      return count <= limit * this.config.RATE_LIMIT_MULTIPLIER;
    } catch {
      this.logger.warn(
        { key: key.split(':')[0] },
        'rate-limit: Redis no disponible, se permite la petición',
      );
      return true;
    }
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(RATE_LIMIT, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!options) return true;
    const req = context.switchToHttp().getRequest<AppRequest>();
    const ok = await this.limiter.hit(
      `${options.name}:${req.ip ?? 'unknown'}`,
      options.limit,
      options.windowSec,
    );
    if (!ok) {
      throw new AppError(
        ErrorCode.RATE_LIMITED,
        'Demasiadas solicitudes. Intenta de nuevo en unos minutos.',
        429,
      );
    }
    return true;
  }
}
