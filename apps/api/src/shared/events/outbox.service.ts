import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import { PRISMA, type DbClient } from '../prisma/prisma.module.js';

export interface OutboxInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Prisma.InputJsonObject;
  correlationId?: string;
  /** Un mismo hecho de dominio nunca genera dos eventos (índice único). */
  dedupeKey?: string;
}

/**
 * Outbox transaccional: el evento se inserta en la misma transacción que el cambio de dominio
 * y el worker lo entrega al menos una vez (consumidores idempotentes). Sin secretos ni PII superflua.
 */
@Injectable()
export class OutboxService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async enqueue(input: OutboxInput, db: DbClient = this.prisma): Promise<void> {
    const data = {
      eventType: input.eventType,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      payload: input.payload,
      correlationId: input.correlationId ?? null,
      dedupeKey: input.dedupeKey ?? null,
    };
    if (input.dedupeKey) {
      await db.outboxEvent.upsert({
        where: { dedupeKey: input.dedupeKey },
        update: {},
        create: data,
      });
    } else {
      await db.outboxEvent.create({ data });
    }
  }
}
