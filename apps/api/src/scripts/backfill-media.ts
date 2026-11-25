/* oxlint-disable no-console -- script de línea de comandos: la salida estándar es su interfaz. */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { Readable } from 'node:stream';
import { createHash, randomUUID } from 'node:crypto';
import { apiEnvSchema, parseEnv } from '@marketplace/core';
import type { PrismaClient } from '@marketplace/database';
import { AppModule } from '../app.module.js';
import { PRISMA } from '../shared/prisma/prisma.module.js';
import { ObjectStorage } from '../shared/storage/storage.module.js';
import { sniffImage } from '../shared/storage/image-sniff.js';
import { processImage } from '../modules/catalog/image-processing.js';

/**
 * Regulariza las imágenes de producto anteriores al procesamiento: genera sus miniaturas y reescribe el principal
 * SIN metadatos (EXIF/GPS) bajo una clave nueva. El objeto original queda en el almacenamiento (no se borra nada; se
 * puede eliminar luego con una política de ciclo de vida). Idempotente: solo toca filas sin miniaturas.
 *
 *   node dist/scripts/backfill-media.js            # procesa todo
 *   node dist/scripts/backfill-media.js --dry-run  # solo cuenta
 */
const dryRun = process.argv.includes('--dry-run');
const BATCH = 25;

async function toBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
  return Buffer.concat(chunks);
}

const config = parseEnv(apiEnvSchema);
const app = await NestFactory.createApplicationContext(AppModule.forRoot(config), {
  logger: false,
});
const prisma = app.get<PrismaClient>(PRISMA);
const storage = app.get(ObjectStorage);

const pending = await prisma.mediaAsset.count({ where: { thumbKey: null, deletedAt: null } });
console.log(`Imágenes sin procesar: ${pending}${dryRun ? ' (simulación)' : ''}`);

let done = 0;
const failedIds: string[] = [];
while (true) {
  if (dryRun) break;
  const rows = await prisma.mediaAsset.findMany({
    // Las que ya fallaron se excluyen para no reintentarlas en un bucle infinito.
    where: { thumbKey: null, deletedAt: null, id: { notIn: failedIds } },
    orderBy: { createdAt: 'asc' },
    take: BATCH,
  });
  if (rows.length === 0) break;
  for (const row of rows) {
    try {
      const original = await toBuffer((await storage.get(row.objectKey)).body);
      const kind = sniffImage(original);
      if (!kind) throw new Error('formato no reconocido');
      const processed = await processImage(original, kind);
      const base = `products/${row.merchantId}/${row.productId}/${randomUUID()}`;
      const objectKey = `${base}.${processed.full.ext}`;
      const thumbKey = `${base}.thumb.webp`;
      const mediumKey = `${base}.medium.webp`;
      await Promise.all([
        storage.put(objectKey, processed.full.buffer, processed.full.mime),
        storage.put(thumbKey, processed.thumb, 'image/webp'),
        storage.put(mediumKey, processed.medium, 'image/webp'),
      ]);
      await prisma.mediaAsset.update({
        where: { id: row.id },
        data: {
          objectKey,
          thumbKey,
          mediumKey,
          mime: processed.full.mime,
          sizeBytes: processed.full.buffer.length,
          sha256: createHash('sha256').update(processed.full.buffer).digest('hex'),
          width: processed.full.width,
          height: processed.full.height,
        },
      });
      done++;
    } catch (e) {
      failedIds.push(row.id);
      console.error(`  ✗ ${row.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
console.log(`Listo: ${done} procesadas, ${failedIds.length} con error.`);
await app.close();
process.exit(failedIds.length > 0 ? 1 : 0);
