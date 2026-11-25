import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SecretBox, createLogger, parseEnv, workerEnvSchema } from '@marketplace/core';
import { createPrismaClient, type PrismaClient } from '@marketplace/database';
import type { Mailer } from '../src/handlers.js';
import { createSmtpMailer } from '../src/mailer.js';
import { processOutboxBatch } from '../src/outbox.js';
import { testDatabaseUrl } from './global-setup.js';

const env = parseEnv(workerEnvSchema, {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: testDatabaseUrl(),
});
const secretBox = new SecretBox(env.TOKEN_ENCRYPTION_KEY);
const logger = createLogger('worker-test', 'silent');
let prisma: PrismaClient;

beforeAll(async () => {
  prisma = createPrismaClient({ databaseUrl: env.DATABASE_URL, max: 4 });
  await prisma.$executeRawUnsafe(
    'TRUNCATE "User","Session","UserToken","Merchant","MerchantMember","MerchantAddress","MerchantTaxProfile","MerchantStatusEvent","AuditLog","OutboxEvent","Notification" RESTART IDENTITY CASCADE',
  );
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function user(email: string) {
  return prisma.user.create({
    data: { email, emailNormalized: email, passwordHash: 'x', displayName: 'Ana Prueba' },
  });
}

describe('outbox -> correo', () => {
  it('entrega por SMTP real (Mailpit) y es idempotente ante reentregas', async () => {
    const u = await user(`worker-${Date.now()}@example.test`);
    const event = await prisma.outboxEvent.create({
      data: {
        eventType: 'EmailVerificationRequested',
        aggregateType: 'User',
        aggregateId: u.id,
        payload: {
          userId: u.id,
          audience: 'SELLER',
          tokenEnc: secretBox.encrypt('token-de-prueba-123'),
        },
      },
    });
    const deps = { prisma, mailer: createSmtpMailer(env), secretBox, env, logger };
    const first = await processOutboxBatch(deps, 10, 5);
    expect(first).toMatchObject({ claimed: 1, processed: 1, failed: 0 });
    expect(
      (await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).processedAt,
    ).not.toBeNull();

    // Reentrega (at-least-once): no se envía segundo correo
    await prisma.outboxEvent.update({
      where: { id: event.id },
      data: { processedAt: null, availableAt: new Date() },
    });
    await processOutboxBatch(deps, 10, 5);
    expect(await prisma.notification.count({ where: { userId: u.id, status: 'SENT' } })).toBe(1);

    // Mailpit indexa el mensaje de forma asíncrona: se consulta con reintentos acotados (máx. ~6 s).
    const ui = `http://${env.SMTP_HOST}:${process.env.MAILPIT_UI_HOST_PORT ?? 8125}/api/v1/search?query=${encodeURIComponent(`to:${u.email}`)}`;
    let mails = { messages: [] as { Subject: string; ID: string }[] };
    for (let attempt = 0; attempt < 20 && mails.messages.length === 0; attempt++) {
      mails = (await (await fetch(ui)).json()) as typeof mails;
      if (mails.messages.length === 0) await new Promise((r) => setTimeout(r, 300));
    }
    expect(mails.messages).toHaveLength(1);
    expect(mails.messages[0]!.Subject).toBe('Confirma tu correo electrónico');
    const detail = (await (
      await fetch(
        `http://${env.SMTP_HOST}:${process.env.MAILPIT_UI_HOST_PORT ?? 8125}/api/v1/message/${mails.messages[0]!.ID}`,
      )
    ).json()) as { Text: string };
    expect(detail.Text).toContain(`${env.SELLER_URL}/verificar-correo?token=token-de-prueba-123`);
  });

  it('reintenta con backoff cuando el proveedor falla y no marca el evento como procesado', async () => {
    const u = await user(`fail-${Date.now()}@example.test`);
    const event = await prisma.outboxEvent.create({
      data: {
        eventType: 'AccountAlreadyExists',
        aggregateType: 'User',
        aggregateId: u.id,
        payload: { userId: u.id, audience: 'STOREFRONT' },
      },
    });
    const broken: Mailer = {
      send: async () => {
        throw new Error('SMTP caído');
      },
    };
    const result = await processOutboxBatch(
      { prisma, mailer: broken, secretBox, env, logger },
      10,
      5,
    );
    expect(result.failed).toBe(1);
    const after = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(after.processedAt).toBeNull();
    expect(after.attempts).toBe(1);
    expect(after.lastError).toContain('SMTP caído');
    expect(after.availableAt.getTime()).toBeGreaterThan(Date.now());
    expect((await prisma.notification.findFirstOrThrow({ where: { userId: u.id } })).status).toBe(
      'FAILED',
    );
    // Dentro de la ventana de backoff no se vuelve a reclamar
    expect(
      (await processOutboxBatch({ prisma, mailer: broken, secretBox, env, logger }, 10, 5)).claimed,
    ).toBe(0);
  });

  it('dos workers en paralelo no procesan el mismo evento (SKIP LOCKED)', async () => {
    const u = await user(`par-${Date.now()}@example.test`);
    for (let i = 0; i < 6; i++) {
      await prisma.outboxEvent.create({
        data: {
          eventType: 'AccountAlreadyExists',
          aggregateType: 'User',
          aggregateId: u.id,
          payload: { userId: u.id, audience: 'STOREFRONT' },
          dedupeKey: `par-${u.id}-${i}`,
        },
      });
    }
    let sent = 0;
    const counting: Mailer = {
      send: async () => {
        sent++;
      },
    };
    const deps = { prisma, mailer: counting, secretBox, env, logger };
    const [a, b] = await Promise.all([
      processOutboxBatch(deps, 6, 5),
      processOutboxBatch(deps, 6, 5),
    ]);
    expect(a.claimed + b.claimed).toBe(6);
    expect(sent).toBe(6);
  });
});

describe('correos de pagos', () => {
  it('RefundProcessed avisa al comprador con el importe exacto y no repite en reentregas', async () => {
    const u = await user(`refund-${Date.now()}@example.test`);
    const sent: { to: string; subject: string; text: string }[] = [];
    const mailer: Mailer = {
      send: async (to, content) => {
        sent.push({ to, subject: content.subject, text: content.text });
      },
    };
    const event = await prisma.outboxEvent.create({
      data: {
        eventType: 'RefundProcessed',
        aggregateType: 'Refund',
        aggregateId: u.id,
        payload: { buyerId: u.id, orderNumber: 1042, amountMinor: '5005', total: false },
      },
    });
    const deps = { prisma, mailer, secretBox, env, logger };
    await processOutboxBatch(deps, 10, 5);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: u.email, subject: 'Reembolso del pedido #1042' });
    expect(sent[0]!.text).toContain('S/ 50.05');
    expect(sent[0]!.text).toContain('parcial');

    await prisma.outboxEvent.update({
      where: { id: event.id },
      data: { processedAt: null, availableAt: new Date() },
    });
    await processOutboxBatch(deps, 10, 5);
    expect(sent).toHaveLength(1); // at-least-once sin duplicar el correo
  });
});

describe('correos de comprobantes y devoluciones', () => {
  it('InvoiceIssued avisa al comprador y marca los documentos simulados; ReturnDecided incluye el motivo', async () => {
    const u = await user(`fiscal-${Date.now()}@example.test`);
    const sent: { subject: string; text: string }[] = [];
    const mailer: Mailer = {
      send: async (_to, content) => {
        sent.push({ subject: content.subject, text: content.text });
      },
    };
    await prisma.outboxEvent.create({
      data: {
        eventType: 'InvoiceIssued',
        aggregateType: 'Invoice',
        aggregateId: u.id,
        payload: {
          invoiceId: u.id,
          buyerId: u.id,
          orderNumber: 77,
          type: 'BOLETA',
          simulated: true,
        },
      },
    });
    await prisma.outboxEvent.create({
      data: {
        eventType: 'ReturnDecided',
        aggregateType: 'Return',
        aggregateId: u.id,
        payload: {
          buyerId: u.id,
          orderNumber: 77,
          returnNumber: 5,
          approved: false,
          note: 'Pasó el uso razonable',
        },
      },
    });
    await processOutboxBatch({ prisma, mailer, secretBox, env, logger }, 10, 5);
    const inv = sent.find((m) => m.subject.includes('boleta de venta'));
    expect(inv?.text).toContain('SIMULADO');
    const dec = sent.find((m) => m.subject.includes('no fue aprobada'));
    expect(dec?.text).toContain('Pasó el uso razonable');
  });
});
