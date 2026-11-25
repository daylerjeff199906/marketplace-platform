import { Inject, Injectable, type NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type {
  MerchantRole,
  MfaSessionState,
  MerchantStatus,
  MerchantType,
  PlatformRole,
  SessionAudience,
} from '@marketplace/contracts';
import type { Logger } from '@marketplace/core';
import { LOGGER } from '../../config/app-config.js';

export interface AuthContext {
  sessionId: string;
  audience: SessionAudience;
  activeMerchantId: string | null;
  /** Backoffice: 'challenge' = falta el código; 'enroll' = falta configurar MFA (la política lo exige). */
  mfaState: MfaSessionState;
  user: {
    id: string;
    email: string;
    displayName: string;
    phone: string | null;
    platformRole: PlatformRole | null;
    emailVerifiedAt: Date | null;
  };
}

export interface MerchantContext {
  merchantId: string;
  role: MerchantRole;
  merchantStatus: MerchantStatus;
  merchantType: MerchantType;
}

export type AppRequest = Request & {
  requestId: string;
  auth?: AuthContext;
  merchantCtx?: MerchantContext;
};

export interface RequestMeta {
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

export function requestMeta(req: AppRequest): RequestMeta {
  return {
    requestId: req.requestId,
    ip: req.ip ?? null,
    userAgent: req.headers['user-agent']?.slice(0, 300) ?? null,
  };
}

/** Asigna requestId (propaga uno válido entrante) y registra un log JSON por petición sin PII. */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(@Inject(LOGGER) private readonly logger: Logger) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.headers['x-request-id'];
    const id =
      typeof incoming === 'string' && /^[A-Za-z0-9._-]{8,64}$/.test(incoming)
        ? incoming
        : randomUUID();
    const request = req as AppRequest;
    request.requestId = id;
    res.setHeader('x-request-id', id);
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      this.logger.info(
        {
          requestId: id,
          method: req.method,
          path: req.originalUrl.split('?')[0],
          status: res.statusCode,
          ms: Math.round(ms),
          userId: request.auth?.user.id,
          merchantId: request.merchantCtx?.merchantId,
        },
        'request',
      );
    });
    next();
  }
}
