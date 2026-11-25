import 'reflect-metadata';
import { apiEnvSchema, createLogger, parseEnv } from '@marketplace/core';
import { createApp } from './app.factory.js';

const config = parseEnv(apiEnvSchema);
const logger = createLogger('api', config.LOG_LEVEL);

const app = await createApp(config);
await app.listen(config.API_PORT, '0.0.0.0');
logger.info({ port: config.API_PORT, env: config.NODE_ENV }, 'API escuchando');
