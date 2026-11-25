import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { AddressesService } from './addresses.service.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { BuyerOrdersController } from './buyer-orders.controller.js';
import { CartService } from './cart.service.js';
import { CheckoutService } from './checkout.service.js';
import { OrdersService } from './orders.service.js';
import { PublicShippingController } from './public-shipping.controller.js';
import { PurchasableService } from './purchasable.service.js';
import { SellerOrdersController } from './seller-orders.controller.js';
import { ShippingService } from './shipping.service.js';

/** Fase 3: carrito, direcciones, checkout multivendedor con reservas, pedidos por vendedor y despacho manual. */
@Module({
  imports: [CatalogModule], // ReservationsService
  controllers: [
    BuyerOrdersController,
    SellerOrdersController,
    AdminOrdersController,
    PublicShippingController,
  ],
  providers: [
    AddressesService,
    CartService,
    PurchasableService,
    ShippingService,
    CheckoutService,
    OrdersService,
  ],
  exports: [OrdersService, CheckoutService],
})
export class OrdersModule {}
