import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client.js';

export * from './generated/client.js';
export { Prisma } from './generated/client.js';

export interface CreatePrismaOptions {
  databaseUrl: string;
  /** Tamaño máximo del pool. */
  max?: number;
}

export function createPrismaClient({ databaseUrl, max = 10 }: CreatePrismaOptions): PrismaClient {
  const adapter = new PrismaPg({ connectionString: databaseUrl, max });
  return new PrismaClient({ adapter });
}
export * from './checkout-lifecycle.js';
export * from './fiscal.js';
export * from './verification.js';
