import { Module } from '@nestjs/common';
import { ReturnEvidenceService } from './return-evidence.service.js';
import {
  AdminReturnEvidenceController,
  BuyerReturnEvidenceController,
  SellerReturnEvidenceController,
} from './return-evidence.controllers.js';
import { ReturnsService } from './returns.service.js';
import { ShipmentsService } from './shipments.service.js';
import {
  AdminOperationsController,
  BuyerReturnsController,
  SellerReturnsController,
} from './operations.controllers.js';

/** Fase 5: seguimiento de despachos y devoluciones. */
@Module({
  controllers: [
    BuyerReturnsController,
    SellerReturnsController,
    AdminOperationsController,
    BuyerReturnEvidenceController,
    SellerReturnEvidenceController,
    AdminReturnEvidenceController,
  ],
  providers: [ReturnsService, ShipmentsService, ReturnEvidenceService],
  exports: [ReturnsService, ShipmentsService],
})
export class OperationsModule {}
