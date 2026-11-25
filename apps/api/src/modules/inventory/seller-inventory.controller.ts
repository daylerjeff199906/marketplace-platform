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
  type InventoryMovementDto,
  type InventoryRowDto,
  type Paginated,
  type WarehouseDto,
} from '@marketplace/contracts';
import {
  adjustStockSchema,
  inventoryQuerySchema,
  movementsQuerySchema,
  transferStockSchema,
  updateWarehouseSchema,
  warehouseSchema,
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
import { InventoryService } from './inventory.service.js';
import { WarehousesService } from './warehouses.service.js';

const P = MerchantPermission;

@ApiTags('seller-inventory')
@Controller('seller')
export class SellerInventoryController {
  constructor(
    private readonly warehouses: WarehousesService,
    private readonly inventory: InventoryService,
  ) {}

  @MerchantScoped(P.INVENTORY_READ)
  @Get('warehouses')
  listWarehouses(@CurrentMerchant() ctx: MerchantContext): Promise<WarehouseDto[]> {
    return this.warehouses.list(ctx);
  }

  @MerchantScoped(P.WAREHOUSE_MANAGE)
  @ApiBody({ schema: toOpenApiSchema(warehouseSchema) })
  @Post('warehouses')
  createWarehouse(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(warehouseSchema)) body: z.infer<typeof warehouseSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<WarehouseDto> {
    return this.warehouses.create(auth, ctx, body, meta);
  }

  @MerchantScoped(P.WAREHOUSE_MANAGE)
  @ApiBody({ schema: toOpenApiSchema(updateWarehouseSchema) })
  @Patch('warehouses/:id')
  updateWarehouse(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(updateWarehouseSchema)) body: z.infer<typeof updateWarehouseSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<WarehouseDto> {
    return this.warehouses.update(auth, ctx, id, body, meta);
  }

  @MerchantScoped(P.INVENTORY_READ)
  @Get('inventory')
  list(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(inventoryQuerySchema)) query: z.infer<typeof inventoryQuerySchema>,
  ): Promise<Paginated<InventoryRowDto>> {
    return this.inventory.list(ctx, query);
  }

  @MerchantScoped(P.INVENTORY_READ)
  @Get('inventory/movements')
  movements(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(movementsQuerySchema)) query: z.infer<typeof movementsQuerySchema>,
  ): Promise<Paginated<InventoryMovementDto>> {
    return this.inventory.movements(ctx, query);
  }

  @MerchantScoped(P.INVENTORY_WRITE)
  @RateLimit({ name: 'inventory-write', limit: 600, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(adjustStockSchema) })
  @Post('inventory/adjust')
  @HttpCode(200)
  adjust(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(adjustStockSchema)) body: z.infer<typeof adjustStockSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<InventoryRowDto> {
    return this.inventory.adjust(auth, ctx, body, idempotencyKey, meta);
  }

  @MerchantScoped(P.INVENTORY_WRITE)
  @RateLimit({ name: 'inventory-write', limit: 600, windowSec: 3600 })
  @ApiBody({ schema: toOpenApiSchema(transferStockSchema) })
  @Post('inventory/transfer')
  @HttpCode(200)
  transfer(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Body(new ZodPipe(transferStockSchema)) body: z.infer<typeof transferStockSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Meta() meta: RequestMeta,
  ): Promise<{ from: InventoryRowDto; to: InventoryRowDto }> {
    return this.inventory.transfer(auth, ctx, body, idempotencyKey, meta);
  }
}
