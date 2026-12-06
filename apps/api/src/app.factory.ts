import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { apiEnvSchema, parseEnv } from '@marketplace/core';
import { AppModule } from './app.module.js';
import type { AppConfig } from './config/app-config.js';

/** Construye la aplicación (compartido por main.ts y las pruebas de integración). */
export async function createApp(
  config: AppConfig = parseEnv(apiEnvSchema),
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bodyParser: true,
    // Los webhooks de pago se firman sobre el cuerpo EXACTO recibido (docs/08): se conserva `req.rawBody`.
    rawBody: true,
    logger: config.NODE_ENV === 'test' ? false : ['error', 'warn'],
  });

  app.disable('x-powered-by');
  // Detrás de proxy inverso: confiar solo en N saltos para req.ip (rate limit, auditoría).
  if (config.TRUST_PROXY_HOPS > 0) app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(helmet());
  app.useBodyParser('json', { limit: '256kb' });
  // /health queda fuera del prefijo versionado (docs/10_API_AND_EVENTS.md).
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready'] });
  app.enableShutdownHooks();

  if (config.SWAGGER_ENABLED && config.NODE_ENV !== 'production') {
    setupSwagger(app);
  }
  return app;
}

function setupSwagger(app: INestApplication): void {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('dondeki API')
      .setDescription(
        'API REST del marketplace híbrido. Autenticación por cookie HttpOnly (mp_sf, mp_seller, mp_admin).',
      )
      .setVersion('0.1.0')
      .addCookieAuth('mp_seller')
      .build(),
  );
  SwaggerModule.setup('docs', app, document);
}
