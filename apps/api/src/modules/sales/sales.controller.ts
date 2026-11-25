import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import { MerchantPermission, type SaleDetailDto, type SaleListDto } from '@marketplace/contracts';
import { cancelSaleSchema, saleSchema, salesQuerySchema, z } from '@marketplace/validators';
import { CurrentAuth, CurrentMerchant, MerchantScoped, Meta } from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { SalesService } from './sales.service.js';

const P = MerchantPermission;

@ApiTags('seller-sales')
@Controller('seller/sales')
export class SellerSalesController {
  constructor(private readonly sales: SalesService) {}

  @MerchantScoped(P.SALES_READ)
  @Get()
  list(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(salesQuerySchema)) query: z.infer<typeof salesQuerySchema>,
  ): Promise<SaleListDto> {
    return this.sales.list(ctx, query);
  }

  @MerchantScoped(P.SALES_READ)
  @Get(':id')
  get(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<SaleDetailDto> {
    return this.sales.get(ctx, id);
  }

  @MerchantScoped(P.SALES_WRITE)
  @RateLimit({ name: 'sale-write', limit: 600, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(saleSchema) })
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(saleSchema)) body: z.infer<typeof saleSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<SaleDetailDto> {
    return this.sales.create(auth, ctx, body, idempotencyKey?.slice(0, 100), meta);
  }

  /** Anular una venta repone el stock al almacén de donde salió. */
  @MerchantScoped(P.SALES_CANCEL)
  @ApiBody({ schema: toOpenApiSchema(cancelSaleSchema) })
  @HttpCode(200)
  @Post(':id/cancel')
  cancel(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(cancelSaleSchema)) body: z.infer<typeof cancelSaleSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<SaleDetailDto> {
    return this.sales.cancel(auth, ctx, id, body, meta);
  }
}
