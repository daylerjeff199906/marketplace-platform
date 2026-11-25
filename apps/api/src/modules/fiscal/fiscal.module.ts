import { Module } from '@nestjs/common';
import {
  AdminBillingController,
  BuyerInvoicesController,
  SellerBillingController,
} from './fiscal.controllers.js';
import { FiscalService } from './fiscal.service.js';

/** Fase 5: comprobantes (consulta, descarga con control de acceso, emisores). La emisión la hace el worker. */
@Module({
  controllers: [BuyerInvoicesController, SellerBillingController, AdminBillingController],
  providers: [FiscalService],
  exports: [FiscalService],
})
export class FiscalModule {}
