import { Module } from '@nestjs/common';
import { SecretBox } from '@marketplace/core';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { AdminMerchantsController } from './admin-merchants.controller.js';
import { AdminMerchantsService } from './admin-merchants.service.js';
import { MerchantLifecycleService } from './merchant-lifecycle.service.js';
import { MerchantsService } from './merchants.service.js';
import { PublicMerchantsController } from './public-merchants.controller.js';
import { SellerMerchantsController } from './seller-merchants.controller.js';
import { SellerStoreController, SellerTeamController } from './seller-store-team.controller.js';
import { AdminDocumentsController, SellerDocumentsController } from './documents.controllers.js';
import { DocumentsService } from './documents.service.js';
import { NotificationsService, SellerNotificationsController } from './notifications.service.js';
import { AdminTeamController } from './admin-team.controller.js';
import { StoreService } from './store.service.js';
import { PasswordService } from '../identity/password.service.js';
import {
  AdminMerchantChangesController,
  SellerMerchantChangesController,
} from './merchant-changes.controllers.js';
import { MerchantChangesService } from './merchant-changes.service.js';
import { AdminBusinessesController } from './admin-businesses.controller.js';
import { BusinessOnboardingService } from './business-onboarding.service.js';
import { VerificationService } from './verification.service.js';
import { TeamService } from './team.service.js';

@Module({
  controllers: [
    SellerMerchantsController,
    SellerStoreController,
    SellerTeamController,
    SellerDocumentsController,
    AdminTeamController,
    SellerNotificationsController,
    AdminDocumentsController,
    AdminMerchantsController,
    PublicMerchantsController,
    SellerMerchantChangesController,
    AdminMerchantChangesController,
    AdminBusinessesController,
  ],
  providers: [
    MerchantsService,
    AdminMerchantsService,
    MerchantLifecycleService,
    StoreService,
    DocumentsService,
    NotificationsService,
    TeamService,
    VerificationService,
    MerchantChangesService,
    BusinessOnboardingService,
    PasswordService,
    {
      provide: SecretBox,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new SecretBox(config.TOKEN_ENCRYPTION_KEY),
    },
  ],
  exports: [MerchantLifecycleService],
})
export class MerchantsModule {}
