import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import {
  MerchantPermission,
  type Paginated,
  type SellerOrderDetailDto,
  type SellerOrderRowDto,
  type ShippingRateDto,
} from '@marketplace/contracts';
import {
  sellerOrdersQuerySchema,
  shipOrderSchema,
  shippingRateSchema,
  z,
} from '@marketplace/validators';
import { CurrentAuth, CurrentMerchant, MerchantScoped, Meta } from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { OrdersService } from './orders.service.js';
import { ShippingService } from './shipping.service.js';

const P = MerchantPermission;
const uuid = new ParseUUIDPipe();

/** Pedidos del comercio activo y su despacho manual. El comercio sale SIEMPRE de la membresía de la sesión. */
@ApiTags('seller-orders')
@Controller('seller')
export class SellerOrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly shipping: ShippingService,
  ) {}

  @MerchantScoped(P.ORDERS_READ)
  @Get('orders')
  list(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(sellerOrdersQuerySchema)) query: z.infer<typeof sellerOrdersQuerySchema>,
  ): Promise<Paginated<SellerOrderRowDto>> {
    return this.orders.listSeller(ctx, query);
  }

  @MerchantScoped(P.ORDERS_READ)
  @Get('orders/:id')
  detail(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
  ): Promise<SellerOrderDetailDto> {
    return this.orders.getSeller(ctx, id);
  }

  @MerchantScoped(P.ORDERS_FULFILL)
  @Post('orders/:id/prepare')
  @HttpCode(200)
  prepare(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<SellerOrderDetailDto> {
    return this.orders.fulfill(auth, ctx, id, 'prepare', {}, meta);
  }

  @MerchantScoped(P.ORDERS_FULFILL)
  @ApiBody({ schema: toOpenApiSchema(shipOrderSchema) })
  @Post('orders/:id/ship')
  @HttpCode(200)
  ship(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(shipOrderSchema)) body: z.infer<typeof shipOrderSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<SellerOrderDetailDto> {
    return this.orders.fulfill(auth, ctx, id, 'ship', body, meta);
  }

  @MerchantScoped(P.ORDERS_FULFILL)
  @Post('orders/:id/deliver')
  @HttpCode(200)
  deliver(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<SellerOrderDetailDto> {
    return this.orders.fulfill(auth, ctx, id, 'deliver', {}, meta);
  }

  /* ---------------- Tarifas de envío ---------------- */

  @MerchantScoped(P.ORDERS_READ)
  @Get('shipping-rates')
  rates(@CurrentMerchant() ctx: MerchantContext): Promise<ShippingRateDto[]> {
    return this.shipping.list(ctx);
  }

  @MerchantScoped(P.SHIPPING_MANAGE)
  @ApiBody({ schema: toOpenApiSchema(shippingRateSchema) })
  @Put('shipping-rates')
  upsertRate(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(shippingRateSchema)) body: z.infer<typeof shippingRateSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ShippingRateDto> {
    return this.shipping.upsert(auth, ctx, body, meta);
  }

  @MerchantScoped(P.SHIPPING_MANAGE)
  @Delete('shipping-rates/:id')
  @HttpCode(204)
  async removeRate(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.shipping.remove(auth, ctx, id, meta);
  }
}
