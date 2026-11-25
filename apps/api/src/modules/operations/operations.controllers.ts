import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  MerchantPermission,
  PlatformPermission,
  type AdminShipmentRowDto,
  type Paginated,
  type ReturnDto,
  type ShipmentEventDto,
} from '@marketplace/contracts';
import {
  createReturnSchema,
  paginationSchema,
  receiveReturnSchema,
  returnApproveSchema,
  returnDecisionSchema,
  returnsQuerySchema,
  shipmentEventSchema,
  shipmentsQuerySchema,
  z,
} from '@marketplace/validators';
import {
  CurrentAuth,
  CurrentMerchant,
  MerchantScoped,
  Meta,
  PlatformPermissions,
} from '../access/access.decorators.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { RateLimit } from '../../shared/security/rate-limit.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { ReturnsService } from './returns.service.js';
import { ShipmentsService } from './shipments.service.js';

const uuid = new ParseUUIDPipe();
const M = MerchantPermission;
const P = PlatformPermission;

/** Devoluciones y seguimiento del COMPRADOR (siempre filtrado por el usuario de la sesión). */
@ApiTags('buyer-returns')
@Controller()
export class BuyerReturnsController {
  constructor(
    private readonly returns: ReturnsService,
    private readonly shipments: ShipmentsService,
  ) {}

  @Get('orders/:id/tracking')
  tracking(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
  ): Promise<ShipmentEventDto[]> {
    return this.shipments.trackingForBuyer(auth.user.id, id);
  }

  @RateLimit({ name: 'return-create', limit: 20, windowSec: 3600 })
  @Post('orders/:id/returns')
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(createReturnSchema)) body: z.infer<typeof createReturnSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnDto> {
    return this.returns.create(auth, id, body, meta);
  }

  @Get('returns')
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(paginationSchema)) query: z.infer<typeof paginationSchema>,
  ): Promise<Paginated<ReturnDto>> {
    return this.returns.listBuyer(auth.user.id, query);
  }

  @Get('returns/:id')
  get(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string): Promise<ReturnDto> {
    return this.returns.getBuyer(auth.user.id, id);
  }

  @Post('returns/:id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnDto> {
    return this.returns.cancelBuyer(auth, id, meta);
  }
}

/** Devoluciones y seguimiento del comercio ACTIVO. */
@ApiTags('seller-returns')
@Controller('seller')
export class SellerReturnsController {
  constructor(
    private readonly returns: ReturnsService,
    private readonly shipments: ShipmentsService,
  ) {}

  @MerchantScoped(M.ORDERS_READ)
  @Get('orders/:id/tracking')
  tracking(
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
  ): Promise<ShipmentEventDto[]> {
    return this.shipments.trackingForSeller(ctx, id);
  }

  @MerchantScoped(M.ORDERS_FULFILL)
  @Post('orders/:id/tracking-events')
  addEvent(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(shipmentEventSchema)) body: z.infer<typeof shipmentEventSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ShipmentEventDto[]> {
    return this.shipments.addEvent(auth, ctx, id, body, meta);
  }

  @MerchantScoped(M.RETURNS_MANAGE)
  @Get('returns')
  list(
    @CurrentMerchant() ctx: MerchantContext,
    @Query(new ZodPipe(returnsQuerySchema)) query: z.infer<typeof returnsQuerySchema>,
  ): Promise<Paginated<ReturnDto>> {
    return this.returns.listSeller(ctx, query);
  }

  @MerchantScoped(M.RETURNS_MANAGE)
  @Get('returns/:id')
  get(@CurrentMerchant() ctx: MerchantContext, @Param('id', uuid) id: string): Promise<ReturnDto> {
    return this.returns.getSeller(ctx, id);
  }

  @MerchantScoped(M.RETURNS_MANAGE)
  @Post('returns/:id/approve')
  @HttpCode(200)
  approve(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(returnApproveSchema)) body: z.infer<typeof returnApproveSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnDto> {
    return this.returns.decideSeller(auth, ctx, id, 'APPROVED', body.note, meta);
  }

  @MerchantScoped(M.RETURNS_MANAGE)
  @Post('returns/:id/reject')
  @HttpCode(200)
  reject(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(returnDecisionSchema)) body: z.infer<typeof returnDecisionSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnDto> {
    return this.returns.decideSeller(auth, ctx, id, 'REJECTED', body.note, meta);
  }

  @MerchantScoped(M.RETURNS_MANAGE)
  @Post('returns/:id/receive')
  @HttpCode(200)
  receive(
    @CurrentAuth() auth: AuthContext,
    @CurrentMerchant() ctx: MerchantContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(receiveReturnSchema)) body: z.infer<typeof receiveReturnSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnDto> {
    return this.returns.receive(auth, ctx, id, body, meta);
  }
}

/** Backoffice operativo: despachos y devoluciones. Los reembolsos se hacen en Finanzas → Pagos. */
@ApiTags('admin-operations')
@Controller('admin')
export class AdminOperationsController {
  constructor(
    private readonly returns: ReturnsService,
    private readonly shipments: ShipmentsService,
  ) {}

  @PlatformPermissions(P.SHIPMENTS_READ)
  @Get('shipments')
  shipmentList(
    @Query(new ZodPipe(shipmentsQuerySchema)) query: z.infer<typeof shipmentsQuerySchema>,
  ): Promise<Paginated<AdminShipmentRowDto>> {
    return this.shipments.listAdmin(query);
  }

  @PlatformPermissions(P.RETURNS_READ)
  @Get('returns')
  list(
    @Query(new ZodPipe(returnsQuerySchema)) query: z.infer<typeof returnsQuerySchema>,
  ): Promise<Paginated<ReturnDto>> {
    return this.returns.listAdmin(query);
  }

  @PlatformPermissions(P.RETURNS_READ)
  @Get('returns/:id')
  get(@Param('id', uuid) id: string): Promise<ReturnDto> {
    return this.returns.getAdmin(id);
  }

  @PlatformPermissions(P.RETURNS_MANAGE)
  @Post('returns/:id/approve')
  @HttpCode(200)
  approve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(returnApproveSchema)) body: z.infer<typeof returnApproveSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnDto> {
    return this.returns.decideAdmin(auth, id, 'APPROVED', body.note, meta);
  }

  @PlatformPermissions(P.RETURNS_MANAGE)
  @Post('returns/:id/reject')
  @HttpCode(200)
  reject(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(returnDecisionSchema)) body: z.infer<typeof returnDecisionSchema>,
    @Meta() meta: RequestMeta,
  ): Promise<ReturnDto> {
    return this.returns.decideAdmin(auth, id, 'REJECTED', body.note, meta);
  }
}
