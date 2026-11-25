import type { PrismaClient } from '@marketplace/database';
import { handlers, type HandlerDeps } from './handlers.js';

const LEASE_MS = 60_000;

/** Backoff exponencial con tope: 5s, 10s, 20s, ... máx. 15 min. */
export function backoffMs(attempts: number): number {
  return Math.min(5_000 * 2 ** Math.max(0, attempts - 1), 15 * 60_000);
}

/**
 * Reclama un lote con `FOR UPDATE SKIP LOCKED` y un lease (availableAt futuro): varios workers
 * pueden correr en paralelo sin procesar el mismo evento y un worker caído libera el evento al vencer el lease.
 */
async function claim(prisma: PrismaClient, batchSize: number, maxAttempts: number) {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "OutboxEvent"
      WHERE "processedAt" IS NULL AND "availableAt" <= now() AND "attempts" < ${maxAttempts}
      ORDER BY "createdAt"
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED`;
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    await tx.outboxEvent.updateMany({
      where: { id: { in: ids } },
      data: { availableAt: new Date(Date.now() + LEASE_MS), attempts: { increment: 1 } },
    });
    return tx.outboxEvent.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: 'asc' } });
  });
}

export interface BatchResult {
  claimed: number;
  processed: number;
  failed: number;
}

export async function processOutboxBatch(
  deps: HandlerDeps,
  batchSize: number,
  maxAttempts: number,
): Promise<BatchResult> {
  const events = await claim(deps.prisma, batchSize, maxAttempts);
  const result: BatchResult = { claimed: events.length, processed: 0, failed: 0 };
  for (const event of events) {
    const handler = handlers[event.eventType];
    try {
      // Eventos sin consumidor (aún) se marcan como procesados: no bloquean la cola.
      if (handler) await handler(deps, event);
      await deps.prisma.outboxEvent.update({
        where: { id: event.id },
        data: { processedAt: new Date(), lastError: null },
      });
      result.processed++;
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : 'error desconocido';
      const exhausted = event.attempts >= maxAttempts;
      deps.logger.error(
        {
          eventId: event.id,
          eventType: event.eventType,
          attempts: event.attempts,
          exhausted,
          err: message,
        },
        'outbox: fallo procesando evento',
      );
      await deps.prisma.outboxEvent.update({
        where: { id: event.id },
        data: { lastError: message, availableAt: new Date(Date.now() + backoffMs(event.attempts)) },
      });
      result.failed++;
    }
  }
  return result;
}
