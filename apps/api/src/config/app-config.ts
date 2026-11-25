import { Global, Module, type DynamicModule } from '@nestjs/common';
import { apiEnvSchema, createLogger, parseEnv, type ApiEnv, type Logger } from '@marketplace/core';

export const APP_CONFIG = Symbol('APP_CONFIG');
export const LOGGER = Symbol('LOGGER');
export type AppConfig = ApiEnv;

@Global()
@Module({})
export class ConfigModule {
  static forRoot(config: AppConfig = parseEnv(apiEnvSchema)): DynamicModule {
    const logger: Logger = createLogger('api', config.LOG_LEVEL);
    return {
      module: ConfigModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: LOGGER, useValue: logger },
      ],
      exports: [APP_CONFIG, LOGGER],
    };
  }
}
