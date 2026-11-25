import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { SellerPurchasesController, SellerSuppliersController } from './purchasing.controller.js';
import { PurchasesService } from './purchases.service.js';
import { SuppliersService } from './suppliers.service.js';

/** Proveedores y compras: recibir mercadería suma al inventario (reutiliza `InventoryService`). */
@Module({
  imports: [CatalogModule],
  controllers: [SellerSuppliersController, SellerPurchasesController],
  providers: [SuppliersService, PurchasesService],
})
export class PurchasingModule {}
