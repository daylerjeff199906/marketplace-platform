import { createServer } from 'node:http';
import { Queue, Worker } from 'bullmq';
import { SecretBox, createLogger, parseEnv, workerEnvSchema } from '@marketplace/core';
import {
  FakeFiscalProvider,
  PseApiFiscalProvider,
  createPrismaClient,
  expireDueCheckouts,
  paymentInProgressGuard,
  processPendingInvoices,
} from '@marketplace/database';
import { PAYMENT_LIMITS } from '@marketplace/contracts';
import { createMailer } from './mailer.js';
import { processOutboxBatch } from './outbox.js';

const env = parseEnv(workerEnvSchema);
const logger = createLogger('worker', env.LOG_LEVEL);
const prisma = createPrismaClient({ databaseUrl: env.DATABASE_URL, max: 5 });
const deps = {
  prisma,
  mailer: createMailer(env),
  secretBox: new SecretBox(env.TOKEN_ENCRYPTION_KEY),
  env,
  logger,
};

// BullMQ exige maxRetriesPerRequest: null en las conexiones de Worker.
const redisUrl = new URL(env.REDIS_URL);
const connection = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port || 6379),
  ...(redisUrl.username ? { username: decodeURIComponent(redisUrl.username) } : {}),
  ...(redisUrl.password ? { password: decodeURIComponent(redisUrl.password) } : {}),
  ...(redisUrl.pathname.length > 1 ? { db: Number(redisUrl.pathname.slice(1)) } : {}),
  ...(redisUrl.protocol === 'rediss:' ? { tls: {} } : {}),
  maxRetriesPerRequest: null,
};
const QUEUE = 'outbox';

const queue = new Queue(QUEUE, { connection });
// Un único planificador repetible (idempotente por id): cada tick drena un lote del outbox de PostgreSQL.
// La fuente de verdad del trabajo es la tabla OutboxEvent; Redis solo coordina la cadencia.
await queue.upsertJobScheduler(
  'outbox-poll',
  { every: env.OUTBOX_POLL_INTERVAL_MS },
  { name: 'poll' },
);

const worker = new Worker(
  QUEUE,
  async () => {
    let drained;
    do {
      drained = await processOutboxBatch(deps, env.OUTBOX_BATCH_SIZE, env.OUTBOX_MAX_ATTEMPTS);
    } while (drained.claimed === env.OUTBOX_BATCH_SIZE);
  },
  { connection, concurrency: 1 },
);
worker.on('failed', (job, err) =>
  logger.error({ jobId: job?.id, err: err.message }, 'job fallido'),
);

// Expiración de checkouts sin pago: libera el stock reservado cuando vence el plazo de pago (docs/02).
// Es idempotente y segura con varias réplicas (la regla bloquea cada checkout con FOR UPDATE).
const EXPIRY_QUEUE = 'checkout-expiry';
const expiryQueue = new Queue(EXPIRY_QUEUE, { connection });
await expiryQueue.upsertJobScheduler('checkout-expiry-sweep', { every: 30_000 }, { name: 'sweep' });
const expiryWorker = new Worker(
  EXPIRY_QUEUE,
  async () => {
    // docs/02: antes de liberar se verifica el pago; un intento PENDING reciente retiene la reserva.
    const { expired } = await expireDueCheckouts(prisma, new Date(), {
      shouldExpire: paymentInProgressGuard(prisma, PAYMENT_LIMITS.pendingGraceSeconds),
    });
    if (expired > 0) logger.info({ expired }, 'checkouts expirados y stock liberado');
  },
  { connection, concurrency: 1 },
);
expiryWorker.on('failed', (job, err) =>
  logger.error({ jobId: job?.id, err: err.message }, 'barrido de expiración fallido'),
);

// Emisión fiscal (docs/09): fuera de la petición HTTP. Numeración atómica, consulta antes de reemitir tras un
// timeout y rechazo SIN tocar el pago. Con PSE sin configurar los comprobantes quedan pendientes con su error.
const FISCAL_QUEUE = 'fiscal-issue';
const fiscalProvider =
  env.FISCAL_PROVIDER === 'fake' ? new FakeFiscalProvider() : new PseApiFiscalProvider();
const fiscalQueue = new Queue(FISCAL_QUEUE, { connection });
await fiscalQueue.upsertJobScheduler('fiscal-issue-sweep', { every: 10_000 }, { name: 'sweep' });
const fiscalWorker = new Worker(
  FISCAL_QUEUE,
  async () => {
    const r = await processPendingInvoices(prisma, fiscalProvider);
    if (r.issued + r.rejected + r.failed + r.promoted > 0) logger.info(r, 'ciclo fiscal');
  },
  { connection, concurrency: 1 },
);
fiscalWorker.on('failed', (job, err) =>
  logger.error({ jobId: job?.id, err: err.message }, 'ciclo fiscal fallido'),
);

// Health interno (no se publica a Internet): usado por el healthcheck del contenedor.
const health = createServer((req, res) => {
  res.statusCode = req.url === '/health/live' ? 200 : 404;
  res.end(req.url === '/health/live' ? '{"status":"ok"}' : '');
});
health.listen(Number(process.env.WORKER_HEALTH_PORT ?? 4411), '0.0.0.0');

logger.info({ pollMs: env.OUTBOX_POLL_INTERVAL_MS }, 'worker iniciado');

async function shutdown(signal: string) {
  logger.info({ signal }, 'apagando worker');
  health.close();
  await worker.close();
  await expiryWorker.close();
  await fiscalWorker.close();
  await fiscalQueue.close();
  await queue.close();
  await expiryQueue.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
