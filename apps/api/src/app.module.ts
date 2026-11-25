import {
  Module,
  type DynamicModule,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ConfigModule, type AppConfig } from './config/app-config.js';
import { AccessModule } from './modules/access/access.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { FiscalModule } from './modules/fiscal/fiscal.module.js';
import { OperationsModule } from './modules/operations/operations.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { MerchantsModule } from './modules/merchants/merchants.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { PurchasingModule } from './modules/purchasing/purchasing.module.js';
import { SalesModule } from './modules/sales/sales.module.js';
import {
  HealthController,
  PublicConfigController,
} from './modules/platform/platform.controller.js';
import { EventsModule } from './shared/events/events.module.js';
import { AllExceptionsFilter } from './shared/http/all-exceptions.filter.js';
import { RequestContextMiddleware } from './shared/http/request-context.js';
import { PrismaModule } from './shared/prisma/prisma.module.js';
import { RedisModule } from './shared/redis/redis.module.js';
import { StorageModule } from './shared/storage/storage.module.js';

@Module({})
export class AppModule implements NestModule {
  static forRoot(config?: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        PrismaModule,
        RedisModule,
        StorageModule,
        EventsModule,
        IdentityModule,
        AccessModule,
        MerchantsModule,
        CatalogModule,
        OrdersModule,
        PaymentsModule,
        FiscalModule,
        OperationsModule,
        ReportsModule,
        CustomersModule,
        PurchasingModule,
        SalesModule,
      ],
      controllers: [HealthController, PublicConfigController],
      providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }, RequestContextMiddleware],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*path');
  }
}
