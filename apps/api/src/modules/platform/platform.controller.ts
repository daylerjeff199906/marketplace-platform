import { Controller, Get, Inject, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import type { Redis } from 'ioredis';
import type { PrismaClient } from '@marketplace/database';
import type { PublicConfig } from '@marketplace/contracts';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { REDIS } from '../../shared/redis/redis.module.js';
import { ObjectStorage } from '../../shared/storage/storage.module.js';
import { Public } from '../access/access.decorators.js';

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);

const CHECK_TIMEOUT_MS = 2000;
/** El almacenamiento es externo (Cloudflare R2): abrir la conexión a veces pasa de 2 s sin que esté caído. */
const STORAGE_TIMEOUT_MS = 5000;

/** GET /health/live y /health/ready (fuera de /api/v1). */
@ApiExcludeController()
@Public()
@Controller('health')
export class HealthController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly storage: ObjectStorage,
  ) {}

  /** Liveness: el proceso responde. No toca dependencias. */
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** Readiness: dependencias críticas (PostgreSQL, Redis y almacenamiento de objetos). 503 si alguna falla. */
  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response) {
    const check = async (fn: () => Promise<unknown>, ms = CHECK_TIMEOUT_MS) => {
      try {
        await withTimeout(fn(), ms);
        return 'up' as const;
      } catch {
        return 'down' as const;
      }
    };
    const [database, redis, storage] = await Promise.all([
      check(() => this.prisma.$queryRaw`SELECT 1`),
      check(() => this.redis.ping()),
      check(() => this.storage.ping(), STORAGE_TIMEOUT_MS),
    ]);
    const ok = database === 'up' && redis === 'up' && storage === 'up';
    res.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'degraded', checks: { database, redis, storage } };
  }
}

@Public()
@Controller('public')
export class PublicConfigController {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Get('config')
  config_(): PublicConfig {
    return {
      appName: this.config.APP_NAME,
      environment: this.config.NODE_ENV,
      currency: 'PEN',
      paymentProvider: this.config.PAYMENT_PROVIDER,
      fiscalProvider: this.config.FISCAL_PROVIDER,
      testMode: this.config.PAYMENT_PROVIDER === 'fake' || this.config.FISCAL_PROVIDER === 'fake',
      googleSignIn: this.config.OIDC_PROVIDER !== 'none',
      salesMode: this.config.SALES_MODE,
      catalogModeration: this.config.CATALOG_MODERATION,
      sellerSignup: this.config.SELLER_SIGNUP,
      platformWhatsapp: this.config.PLATFORM_WHATSAPP ?? null,
    };
  }
}
