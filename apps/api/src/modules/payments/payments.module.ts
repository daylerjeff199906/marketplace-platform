import { Module } from '@nestjs/common';
import { ErrorCode } from '@marketplace/contracts';
import { SecretBox } from '@marketplace/core';
import { AppError } from '../../shared/http/app-error.js';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import type { PrismaClient } from '@marketplace/database';
import { CatalogModule } from '../catalog/catalog.module.js';
import { AdminPaymentsController } from './admin-payments.controller.js';
import { BuyerPaymentsController } from './buyer-payments.controller.js';
import { CommissionsService } from './commissions.service.js';
import { ConnectionsService } from './connections.service.js';
import { LedgerService } from './ledger.service.js';
import { PaymentProcessorService } from './payment-processor.service.js';
import { PaymentsService } from './payments.service.js';
import { FakePaymentProvider } from './providers/fake-payment.provider.js';
import { MercadoPagoPaymentProvider } from './providers/mercadopago-payment.provider.js';
import { PAYMENT_PROVIDER, type PaymentProvider } from './providers/payment-provider.js';
import { SellerPaymentsController } from './seller-payments.controller.js';
import { WebhooksController } from './webhooks.controller.js';

/** Fase 4: pagos (puerto + adaptadores), webhooks, comisiones, libro contable, reembolsos y conciliación. */
@Module({
  imports: [CatalogModule], // ReservationsService
  controllers: [
    WebhooksController,
    BuyerPaymentsController,
    SellerPaymentsController,
    AdminPaymentsController,
  ],
  providers: [
    {
      provide: SecretBox,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new SecretBox(config.TOKEN_ENCRYPTION_KEY),
    },
    {
      provide: PAYMENT_PROVIDER,
      inject: [APP_CONFIG, PRISMA],
      useFactory: (config: AppConfig, prisma: PrismaClient): PaymentProvider => {
        if (config.PAYMENT_PROVIDER === 'mercadopago') {
          return new MercadoPagoPaymentProvider(
            {
              clientId: config.MP_CLIENT_ID ?? '',
              clientSecret: config.MP_CLIENT_SECRET ?? '',
              webhookSecret: config.MP_WEBHOOK_SECRET ?? '',
              apiBase: config.MP_API_BASE,
              authBase: config.MP_AUTH_BASE,
            },
            fetch,
          );
        }
        if (config.PAYMENT_PROVIDER === 'none') {
          // Modo vitrina: no hay cobros. Cualquier intento de usar el proveedor falla con SALES_DISABLED.
          return new Proxy({ name: 'fake', simulated: false } as unknown as PaymentProvider, {
            get: (target, prop) =>
              prop in target
                ? Reflect.get(target, prop)
                : () => {
                    throw new AppError(
                      ErrorCode.SALES_DISABLED,
                      'Los cobros en línea aún no están habilitados.',
                      409,
                    );
                  },
          });
        }
        // Proveedor simulado: el entorno de producción lo rechaza al arrancar (config) y 404 en sus rutas de prueba.
        return new FakePaymentProvider(prisma, config.TOKEN_ENCRYPTION_KEY, config.STOREFRONT_URL);
      },
    },
    LedgerService,
    CommissionsService,
    ConnectionsService,
    PaymentProcessorService,
    PaymentsService,
  ],
  exports: [ConnectionsService, CommissionsService, PaymentsService, PAYMENT_PROVIDER],
})
export class PaymentsModule {}
