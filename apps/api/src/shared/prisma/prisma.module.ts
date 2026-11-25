import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { createPrismaClient, type Prisma, type PrismaClient } from '@marketplace/database';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';

export const PRISMA = Symbol('PRISMA');
/** Cliente normal o transacción interactiva: los servicios de soporte aceptan ambos. */
export type DbClient = PrismaClient | Prisma.TransactionClient;

@Global()
@Module({
  providers: [
    {
      provide: PRISMA,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): PrismaClient =>
        createPrismaClient({ databaseUrl: config.DATABASE_URL }),
    },
  ],
  exports: [PRISMA],
})
export class PrismaModule implements OnApplicationShutdown {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async onApplicationShutdown(): Promise<void> {
    await this.prisma.$disconnect();
  }
}
