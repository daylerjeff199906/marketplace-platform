import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PlatformPermission,
  type AdminCheckoutDetailDto,
  type AdminCheckoutRowDto,
  type AdminOrderDetailDto,
  type AdminOrderRowDto,
  type Paginated,
} from '@marketplace/contracts';
import { adminCheckoutsQuerySchema, adminOrdersQuerySchema, z } from '@marketplace/validators';
import { PlatformPermissions } from '../access/access.decorators.js';
import { ZodPipe } from '../../shared/http/zod.pipe.js';
import { OrdersService } from './orders.service.js';

const READ = PlatformPermission.ORDERS_READ;
const uuid = new ParseUUIDPipe();

/**
 * Backoffice de pedidos y checkouts: SOLO LECTURA. No existe una acción para marcar "pagado" a mano
 * (docs/06: no cambiar PAID sin confirmación externa); los pagos reales llegan en la Fase 4.
 */
@ApiTags('admin-orders')
@Controller('admin')
export class AdminOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @PlatformPermissions(READ)
  @Get('orders')
  list(
    @Query(new ZodPipe(adminOrdersQuerySchema)) query: z.infer<typeof adminOrdersQuerySchema>,
  ): Promise<Paginated<AdminOrderRowDto>> {
    return this.orders.listAdmin(query);
  }

  @PlatformPermissions(READ)
  @Get('orders/:id')
  detail(@Param('id', uuid) id: string): Promise<AdminOrderDetailDto> {
    return this.orders.getAdmin(id);
  }

  @PlatformPermissions(READ)
  @Get('checkouts')
  checkouts(
    @Query(new ZodPipe(adminCheckoutsQuerySchema)) query: z.infer<typeof adminCheckoutsQuerySchema>,
  ): Promise<Paginated<AdminCheckoutRowDto>> {
    return this.orders.listCheckoutsAdmin(query);
  }

  @PlatformPermissions(READ)
  @Get('checkouts/:id')
  checkout(@Param('id', uuid) id: string): Promise<AdminCheckoutDetailDto> {
    return this.orders.getCheckoutAdmin(id);
  }
}
