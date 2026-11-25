import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  MerchantPermission,
  type CommissionDto,
  type Paginated,
  type PaymentConnectionDto,
  type SellerPaymentRowDto,
} from '@marketplace/contracts';
import { paginationSchema, z } from '@marketplace/validators';
import { CurrentAuth, CurrentMerchant, MerchantScoped, Meta } from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { CommissionsService } from './commissions.service.js';
import { ConnectionsService } from './connections.service.js';
import { PaymentsService } from './payments.service.js';

const P = MerchantPermission;

/** Cobros, cuenta de cobro y comisiones del comercio ACTIVO (el comercio sale siempre de la membresía de la sesión). */
@ApiTags('seller-payments')
@Controller('seller')
export class SellerPaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly connections: ConnectionsService,
    private readonly commissions: CommissionsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @MerchantScoped(P.PAYMENTS_READ)
  @Get('payments')
  list(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(paginationSchema)) query: z.infer<typeof paginationSchema>,
  ): Promise<Paginated<SellerPaymentRowDto>> {
    return this.payments.listForSeller(ctx, query);
  }

  @MerchantScoped(P.PAYMENTS_READ)
  @Get('payments/connection')
  connection(@CurrentMerchant() ctx: MerchantContext): Promise<PaymentConnectionDto> {
    return this.connections.status(ctx.merchantId);
  }

  @MerchantScoped(P.PAYMENTS_CONNECT)
  @RateLimit({ name: 'payment-connect', limit: 20, windowSec: 3600 })
  @Post('payments/connect')
  @HttpCode(200)
  connect(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Meta() meta: RequestMeta,
  ): Promise<PaymentConnectionDto> {
    return this.connections.connect(auth, ctx, meta);
  }

  @MerchantScoped(P.PAYMENTS_CONNECT)
  @Delete('payments/connection')
  disconnect(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Meta() meta: RequestMeta,
  ): Promise<PaymentConnectionDto> {
    return this.connections.disconnect(auth, ctx, meta);
  }

  /** Retorno del OAuth del proveedor: valida `state` ligado a la sesión y al comercio y vuelve al panel. */
  @MerchantScoped(P.PAYMENTS_CONNECT)
  @Get('payments/mercadopago/callback')
  async callback(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Meta() meta: RequestMeta,
    @Res() res: Response,
  ): Promise<void> {
    if (!code || !state) throw new BadRequestException('Faltan parámetros de autorización');
    try {
      await this.connections.callback(auth, ctx, code, state, meta);
      res.redirect(302, `${this.config.SELLER_URL}/settings/payments?connected=1`);
    } catch {
      res.redirect(302, `${this.config.SELLER_URL}/settings/payments?error=1`);
    }
  }

  @MerchantScoped(P.COMMISSIONS_READ)
  @Get('commissions')
  listCommissions(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(paginationSchema)) query: z.infer<typeof paginationSchema>,
  ): Promise<Paginated<CommissionDto>> {
    return this.commissions.listForMerchant(ctx.merchantId, query);
  }
}
