import { Controller, HttpCode, Param, Post, Query, Req, type RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { ErrorCode } from '@marketplace/contracts';
import { Public } from '../access/access.decorators.js';
import { AppError } from '../../shared/http/app-error.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { SkipOriginCheck } from '../../shared/security/origin.guard.js';
import { PaymentProcessorService } from './payment-processor.service.js';

/**
 * Receptor de webhooks de pago. Es público (lo llama el proveedor, sin cookie ni cabecera Origin), pero NADA se acepta
 * sin firma válida sobre el cuerpo EN CRUDO; el estado real se consulta después al proveedor con credenciales.
 */
@ApiExcludeController()
@Controller('webhooks/payments')
export class WebhooksController {
  constructor(private readonly processor: PaymentProcessorService) {}

  @Public()
  @SkipOriginCheck()
  @RateLimit({ name: 'payment-webhook', limit: 600, windowSec: 60 })
  @Post(':provider')
  @HttpCode(200)
  async receive(
    @Param('provider') provider: string,
    @Req() req: RawBodyRequest<Request>,
    @Query() query: Record<string, string | undefined>,
  ): Promise<{ status: string }> {
    if (!req.rawBody) throw new AppError(ErrorCode.WEBHOOK_INVALID, 'Webhook no válido', 401);
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(req.headers))
      headers[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
    const result = await this.processor.receiveWebhook(provider, {
      rawBody: req.rawBody,
      headers,
      query,
    });
    return { status: result.status };
  }
}
