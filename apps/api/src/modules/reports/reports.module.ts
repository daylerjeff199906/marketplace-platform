import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { BulkListingsService } from './bulk-listings.service.js';
import { BulkProductsService } from './bulk-products.service.js';
import { SellerReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

/** Reportes CSV y carga masiva de precio/stock del vendedor. */
@Module({
  imports: [CatalogModule],
  controllers: [SellerReportsController],
  providers: [ReportsService, BulkListingsService, BulkProductsService],
})
export class ReportsModule {}
