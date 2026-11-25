import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import type {
  AddressDto,
  BuyerOrderRowDto,
  CartDto,
  CheckoutDto,
  Paginated,
  QuoteDto,
  SellerOrderDto,
} from '@marketplace/contracts';
import {
  addCartItemSchema,
  addressSchema,
  buyerOrdersQuerySchema,
  createCheckoutSchema,
  quoteSchema,
  updateAddressSchema,
  updateCartItemSchema,
  z,
} from '@marketplace/validators';
import { CurrentAuth, Meta } from '../access/access.decorators.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { AddressesService } from './addresses.service.js';
import { CartService } from './cart.service.js';
import { CheckoutService } from './checkout.service.js';
import { OrdersService } from './orders.service.js';

const uuid = new ParseUUIDPipe();

/** Carrito, direcciones, checkout y pedidos del COMPRADOR autenticado. Todo filtra por el usuario de la sesión. */
@ApiTags('buyer')
@Controller()
export class BuyerOrdersController {
  constructor(
    private readonly addresses: AddressesService,
    private readonly cart: CartService,
    private readonly checkouts: CheckoutService,
    private readonly orders: OrdersService,
  ) {}

  /* ---------------- Direcciones ---------------- */

  @Get('me/addresses')
  listAddresses(@CurrentAuth() auth: AuthContext): Promise<AddressDto[]> {
    return this.addresses.list(auth.user.id);
  }

  @ApiBody({ schema: toOpenApiSchema(addressSchema) })
  @Post('me/addresses')
  createAddress(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(addressSchema)) body: z.infer<typeof addressSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<AddressDto> {
    return this.addresses.create(auth, body, meta);
  }

  @ApiBody({ schema: toOpenApiSchema(updateAddressSchema) })
  @Patch('me/addresses/:id')
  updateAddress(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(updateAddressSchema)) body: z.infer<typeof updateAddressSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<AddressDto> {
    return this.addresses.update(auth, id, body, meta);
  }

  @Delete('me/addresses/:id')
  @HttpCode(204)
  async removeAddress(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<void> {
    await this.addresses.remove(auth, id, meta);
  }

  /* ---------------- Carrito ---------------- */

  @Get('cart')
  getCart(@CurrentAuth() auth: AuthContext): Promise<CartDto> {
    return this.cart.get(auth.user.id);
  }

  @Get('cart/summary')
  cartSummary(@CurrentAuth() auth: AuthContext): Promise<{ itemCount: number }> {
    return this.cart.summary(auth.user.id);
  }

  @RateLimit({ name: 'cart-write', limit: 240, windowSec: 600 })
  @ApiBody({ schema: toOpenApiSchema(addCartItemSchema) })
  @Post('cart/items')
  addItem(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(addCartItemSchema)) body: z.infer<typeof addCartItemSchema>,
  ): Promise<CartDto> {
    return this.cart.addItem(auth.user.id, body.listingId, body.quantity);
  }

  @RateLimit({ name: 'cart-write', limit: 240, windowSec: 600 })
  @Patch('cart/items/:id')
  updateItem(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(updateCartItemSchema)) body: z.infer<typeof updateCartItemSchema>,
  ): Promise<CartDto> {
    return this.cart.setQuantity(auth.user.id, id, body.quantity);
  }

  @RateLimit({ name: 'cart-write', limit: 240, windowSec: 600 })
  @Delete('cart/items/:id')
  removeItem(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string): Promise<CartDto> {
    return this.cart.removeItem(auth.user.id, id);
  }

  /* ---------------- Checkout ---------------- */

  @Post('checkouts/quote')
  @HttpCode(200)
  quote(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(quoteSchema)) body: z.infer<typeof quoteSchema>,
  ): Promise<QuoteDto> {
    return this.checkouts.quote(auth.user.id, body.addressId, Boolean(body.billing), body.pickup);
  }

  @RateLimit({ name: 'checkout-create', limit: 30, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(createCheckoutSchema) })
  @Post('checkouts')
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(createCheckoutSchema)) body: z.infer<typeof createCheckoutSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<CheckoutDto> {
    return this.checkouts.create(auth, body, idempotencyKey, meta);
  }

  @Get('checkouts/:id')
  getCheckout(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
  ): Promise<CheckoutDto> {
    return this.checkouts.get(auth.user.id, id);
  }

  @Post('checkouts/:id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<CheckoutDto> {
    return this.checkouts.cancel(auth, id, meta);
  }

  /* ---------------- Pedidos ---------------- */

  @Get('orders')
  listOrders(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(buyerOrdersQuerySchema)) query: z.infer<typeof buyerOrdersQuerySchema>,
  ): Promise<Paginated<BuyerOrderRowDto>> {
    return this.orders.listBuyer(auth.user.id, query);
  }

  @Get('orders/:id')
  getOrder(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
  ): Promise<SellerOrderDto> {
    return this.orders.getBuyer(auth.user.id, id);
  }
}
