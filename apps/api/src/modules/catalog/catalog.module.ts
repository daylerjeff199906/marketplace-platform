import { Module } from '@nestjs/common';
import { InventoryService } from '../inventory/inventory.service.js';
import { ReservationsService } from '../inventory/reservations.service.js';
import { SellerInventoryController } from '../inventory/seller-inventory.controller.js';
import { WarehousesService } from '../inventory/warehouses.service.js';
import { AdminCatalogController } from './admin-catalog.controller.js';
import { ListingsService } from './listings.service.js';
import { ModerationService } from './moderation.service.js';
import { ProductsService } from './products.service.js';
import { PublicCatalogController } from './public-catalog.controller.js';
import { PublicCatalogService } from './public-catalog.service.js';
import { SellerCatalogController } from './seller-catalog.controller.js';
import { TaxonomyService } from './taxonomy.service.js';

/** Fase 2: catálogo (fichas, variantes, imágenes, ofertas, moderación) e inventario (almacenes, saldos, reservas). */
@Module({
  controllers: [
    SellerCatalogController,
    SellerInventoryController,
    AdminCatalogController,
    PublicCatalogController,
  ],
  providers: [
    TaxonomyService,
    ProductsService,
    ListingsService,
    ModerationService,
    PublicCatalogService,
    WarehousesService,
    InventoryService,
    ReservationsService,
  ],
  exports: [ReservationsService, InventoryService, ListingsService, ProductsService],
})
export class CatalogModule {}
