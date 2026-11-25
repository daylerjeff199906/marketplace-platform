import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { SellerSalesController } from './sales.controller.js';
import { SalesService } from './sales.service.js';

/** Ventas directas del negocio: descuentan stock vía `InventoryService` (ADR 0014). */
@Module({
  imports: [CatalogModule],
  controllers: [SellerSalesController],
  providers: [SalesService],
})
export class SalesModule {}
