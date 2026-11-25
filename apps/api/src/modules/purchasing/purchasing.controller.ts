import {
  Body,
  Controller,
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
import {
  MerchantPermission,
  type Paginated,
  type PurchaseDetailDto,
  type PurchaseDto,
  type SupplierDto,
  type SupplierListDto,
} from '@marketplace/contracts';
import {
  cancelPurchaseSchema,
  purchaseSchema,
  purchasesQuerySchema,
  supplierSchema,
  suppliersQuerySchema,
  updateSupplierSchema,
  z,
} from '@marketplace/validators';
import { CurrentAuth, CurrentMerchant, MerchantScoped, Meta } from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe, toOpenApiSchema } from '../../shared/http/zod.pipe.js';
import { PurchasesService } from './purchases.service.js';
import { SuppliersService } from './suppliers.service.js';

const P = MerchantPermission;

@ApiTags('seller-suppliers')
@Controller('seller/suppliers')
export class SellerSuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @MerchantScoped(P.SUPPLIERS_READ)
  @Get()
  list(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(suppliersQuerySchema)) query: z.infer<typeof suppliersQuerySchema>,
  ): Promise<SupplierListDto> {
    return this.suppliers.list(ctx, query);
  }

  @MerchantScoped(P.SUPPLIERS_READ)
  @Get(':id')
  get(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<SupplierDto> {
    return this.suppliers.get(ctx, id);
  }

  @MerchantScoped(P.SUPPLIERS_WRITE)
  @RateLimit({ name: 'supplier-write', limit: 300, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(supplierSchema) })
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(supplierSchema)) body: z.infer<typeof supplierSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<SupplierDto> {
    return this.suppliers.create(auth, ctx, body, meta);
  }

  @MerchantScoped(P.SUPPLIERS_WRITE)
  @ApiBody({ schema: toOpenApiSchema(updateSupplierSchema) })
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateSupplierSchema)) body: z.infer<typeof updateSupplierSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<SupplierDto> {
    return this.suppliers.update(auth, ctx, id, body, meta);
  }
}

@ApiTags('seller-purchases')
@Controller('seller/purchases')
export class SellerPurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  @MerchantScoped(P.PURCHASES_READ)
  @Get()
  list(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(purchasesQuerySchema)) query: z.infer<typeof purchasesQuerySchema>,
  ): Promise<Paginated<PurchaseDto>> {
    return this.purchases.list(ctx, query);
  }

  @MerchantScoped(P.PURCHASES_READ)
  @Get(':id')
  get(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<PurchaseDetailDto> {
    return this.purchases.get(ctx, id);
  }

  @MerchantScoped(P.PURCHASES_WRITE)
  @RateLimit({ name: 'purchase-write', limit: 300, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(purchaseSchema) })
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(purchaseSchema)) body: z.infer<typeof purchaseSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<PurchaseDetailDto> {
    return this.purchases.create(auth, ctx, body, idempotencyKey?.slice(0, 100), meta);
  }

  /** Anular una compra revierte lo recibido (solo si esa mercadería sigue en el inventario). */
  @MerchantScoped(P.PURCHASES_WRITE)
  @ApiBody({ schema: toOpenApiSchema(cancelPurchaseSchema) })
  @HttpCode(200)
  @Post(':id/cancel')
  cancel(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(cancelPurchaseSchema)) body: z.infer<typeof cancelPurchaseSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<PurchaseDetailDto> {
    return this.purchases.cancel(auth, ctx, id, body, meta);
  }
}
