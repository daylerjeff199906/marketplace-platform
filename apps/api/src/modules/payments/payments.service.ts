import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma as P, enqueueCreditNoteForRefund } from '@marketplace/database';
import type { PrismaClient } from '@marketplace/database';
import {
  ErrorCode,
  PAYMENT_CAPTURED_STATUSES,
  PAYMENT_OPEN_STATUSES,
  commissionReversalMinor,
  type AdminPaymentDetailDto,
  type AdminPaymentRowDto,
  type FakeChargeDto,
  type Paginated,
  type PaymentIntentDto,
  type ReconciliationCaseDto,
  type SellerPaymentRowDto,
  type WebhookEventDto,
} from '@marketplace/contracts';
import type { RefundInput } from '@marketplace/validators';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { OutboxService } from '../../shared/events/outbox.service.js';
import { AppError, conflict, notFound, validationFailed } from '../../shared/http/app-error.js';
import { paginated } from '../../shared/http/pagination.js';
import type {
  AuthContext,
  MerchantContext,
  RequestMeta,
} from '../../shared/http/request-context.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import { CommissionsService } from './commissions.service.js';
import { ConnectionsService } from './connections.service.js';
import { LedgerService } from './ledger.service.js';
import { PaymentProcessorService } from './payment-processor.service.js';
import { caseInclude, intentInclude, toCaseDto, toIntentDto } from './payment.mappers.js';
import { FakePaymentProvider } from './providers/fake-payment.provider.js';
import { PAYMENT_PROVIDER, type PaymentProvider } from './providers/payment-provider.js';

/** Inicio de pagos, consultas, reembolsos y conciliación. La confirmación del pago vive en `PaymentProcessorService`. */
@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly connections: ConnectionsService,
    private readonly commissions: CommissionsService,
    private readonly ledger: LedgerService,
    private readonly processor: PaymentProcessorService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /* ---------------- Comprador: iniciar el pago de UN pedido ---------------- */

  async start(userId: string, sellerOrderId: string): Promise<PaymentIntentDto> {
    const order = await this.prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, checkout: { buyerId: userId } },
      include: { checkout: { select: { id: true, expiresAt: true, status: true } } },
    });
    if (!order) throw notFound('Pedido no encontrado'); // pedido ajeno: 404
    if (order.status !== 'PENDING_PAYMENT') {
      throw conflict(
        'Este pedido ya no admite pago (está pagado, cancelado o vencido).',
        ErrorCode.PAYMENT_NOT_ALLOWED,
      );
    }
    if (order.checkout.expiresAt <= new Date()) {
      throw conflict('El plazo de pago de este pedido venció.', ErrorCode.PAYMENT_NOT_ALLOWED);
    }
    const ctx = await this.connections.requireConnected(order.merchantId);

    let intent = await this.prisma.paymentIntent.findFirst({
      where: { sellerOrderId, status: { in: [...PAYMENT_OPEN_STATUSES] } },
    });
    if (!intent) {
      const attempt = (await this.prisma.paymentIntent.count({ where: { sellerOrderId } })) + 1;
      // La comisión se calcula y CONGELA ahora: el proveedor necesita el fee antes de cobrar.
      const commission = await this.commissions.ensureForOrder(this.prisma, sellerOrderId);
      try {
        intent = await this.prisma.paymentIntent.create({
          data: {
            sellerOrderId,
            provider: this.provider.name,
            idempotencyKey: `so:${sellerOrderId}:${attempt}`,
            amountMinor: order.totalMinor,
            marketplaceFeeMinor: commission.feeMinor,
          },
        });
      } catch (e) {
        // Doble clic simultáneo: se reutiliza el intento abierto que ganó (índice único parcial).
        if (!isUniqueViolation(e)) throw e;
        intent = await this.prisma.paymentIntent.findFirstOrThrow({
          where: { sellerOrderId, status: { in: [...PAYMENT_OPEN_STATUSES] } },
        });
      }
    }

    if (!intent.externalChargeId) {
      // Reintento seguro tras un timeout: misma clave de idempotencia => el proveedor no duplica el cobro.
      try {
        const charge = await this.provider.createCharge(
          {
            intentId: intent.id,
            sellerOrderId,
            orderNumber: order.number,
            merchantId: order.merchantId,
            amountMinor: intent.amountMinor,
            marketplaceFeeMinor: intent.marketplaceFeeMinor,
            currency: 'PEN',
            idempotencyKey: intent.idempotencyKey,
            successUrl: `${this.config.STOREFRONT_URL}/checkout/${order.checkout.id}/resultado`,
            failureUrl: `${this.config.STOREFRONT_URL}/checkout/${order.checkout.id}/pagos`,
            pendingUrl: `${this.config.STOREFRONT_URL}/checkout/${order.checkout.id}/resultado`,
            notificationUrl: `${this.config.API_BASE_URL}/api/v1/webhooks/payments/${this.provider.name}`,
            description: `Pedido #${order.number}`,
          },
          ctx,
        );
        intent = await this.prisma.paymentIntent.update({
          where: { id: intent.id },
          data: {
            status: 'PENDING',
            externalChargeId: charge.externalChargeId,
            redirectUrl: charge.redirectUrl ?? null,
            lastError: null,
          },
        });
      } catch (e) {
        await this.prisma.paymentIntent.update({
          where: { id: intent.id },
          data: {
            lastError: (e instanceof Error ? e.message : 'error del proveedor').slice(0, 200),
          },
        });
        throw e;
      }
    }
    return this.intentDto(intent.id);
  }

  private async intentDto(id: string): Promise<PaymentIntentDto> {
    const row = await this.prisma.paymentIntent.findUniqueOrThrow({
      where: { id },
      include: intentInclude,
    });
    return toIntentDto(row, this.provider.simulated);
  }

  /** Intento del comprador autenticado (404 si es ajeno). */
  async getForBuyer(userId: string, intentId: string): Promise<PaymentIntentDto> {
    const owned = await this.prisma.paymentIntent.findFirst({
      where: { id: intentId, sellerOrder: { checkout: { buyerId: userId } } },
      select: { id: true },
    });
    if (!owned) throw notFound('Pago no encontrado');
    return this.intentDto(intentId);
  }

  /* ---------------- Pasarela de PRUEBA (solo proveedor simulado) ---------------- */

  private fakeProvider(): FakePaymentProvider {
    if (!(this.provider instanceof FakePaymentProvider) || this.config.NODE_ENV === 'production') {
      throw notFound('Recurso no encontrado'); // inexistente fuera de DEV/TEST
    }
    return this.provider;
  }

  async fakeCharge(userId: string, intentId: string): Promise<FakeChargeDto> {
    this.fakeProvider();
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { id: intentId, sellerOrder: { checkout: { buyerId: userId } } },
      include: { sellerOrder: { include: { merchant: { select: { name: true } } } } },
    });
    if (!intent?.externalChargeId) throw notFound('Pago no encontrado');
    const fake = await this.prisma.fakeProviderCharge.findUnique({
      where: { externalChargeId: intent.externalChargeId },
    });
    return {
      intentId: intent.id,
      externalChargeId: intent.externalChargeId,
      amountMinor: intent.amountMinor.toString(),
      merchantName: intent.sellerOrder.merchant.name,
      orderNumber: intent.sellerOrder.number,
      checkoutId: intent.sellerOrder.checkoutId,
      state:
        fake?.state === 'APPROVED'
          ? 'APPROVED'
          : fake?.state === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING',
    };
  }

  /**
   * Resuelve el cobro simulado (equivale a «el banco respondió») y entrega el webhook FIRMADO por la misma ruta
   * que usaría un proveedor real: firma, bandeja, consulta autenticada y aprobación atómica.
   */
  async fakeResolve(userId: string, intentId: string, outcome: 'approve' | 'reject' | 'pending') {
    const fake = this.fakeProvider();
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { id: intentId, sellerOrder: { checkout: { buyerId: userId } } },
      include: { sellerOrder: { select: { merchantId: true } } },
    });
    if (!intent?.externalChargeId) throw notFound('Pago no encontrado');
    if (!(PAYMENT_OPEN_STATUSES as readonly string[]).includes(intent.status)) {
      throw conflict('Este pago ya fue resuelto.', ErrorCode.PAYMENT_NOT_ALLOWED);
    }
    await fake.setOutcome(intent.externalChargeId, outcome);
    const accountId = await this.connections.accountIdOf(intent.sellerOrder.merchantId);
    if (!accountId)
      throw conflict('El comercio no tiene cuenta de cobro.', ErrorCode.MERCHANT_NOT_CONNECTED);
    const hook = fake.buildWebhook(intent.externalChargeId, accountId);
    const result = await this.processor.receiveWebhook('fake', {
      rawBody: hook.raw,
      headers: { 'x-fake-signature': hook.signature },
      query: {},
    });
    return { result: result.status, intent: await this.intentDto(intentId) };
  }

  /* ---------------- Vendedor ---------------- */

  async listForSeller(
    ctx: MerchantContext,
    query: { page: number; pageSize: number },
  ): Promise<Paginated<SellerPaymentRowDto>> {
    const where = { sellerOrder: { merchantId: ctx.merchantId } };
    const [total, rows] = await Promise.all([
      this.prisma.paymentIntent.count({ where }),
      this.prisma.paymentIntent.findMany({
        where,
        include: {
          sellerOrder: { select: { number: true, status: true } },
          transaction: { select: { refundedMinor: true } },
        },
        orderBy: { id: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((i) => ({
        intentId: i.id,
        sellerOrderId: i.sellerOrderId,
        orderNumber: i.sellerOrder.number,
        status: i.status,
        orderStatus: i.sellerOrder.status,
        amountMinor: i.amountMinor.toString(),
        marketplaceFeeMinor: i.marketplaceFeeMinor.toString(),
        expectedNetMinor: (i.amountMinor - i.marketplaceFeeMinor).toString(),
        refundedMinor: (i.transaction?.refundedMinor ?? 0n).toString(),
        createdAt: i.createdAt.toISOString(),
      })),
      query.page,
      query.pageSize,
      total,
    );
  }

  /* ---------------- Administración ---------------- */

  async listAdmin(query: {
    page: number;
    pageSize: number;
    status?: string | undefined;
    q?: string | undefined;
  }): Promise<Paginated<AdminPaymentRowDto>> {
    const q = query.q?.trim();
    const number = q && /^#?\d{1,9}$/.test(q) ? Number(q.replace('#', '')) : undefined;
    const where: P.PaymentIntentWhereInput = {
      ...(query.status ? { status: query.status as never } : {}),
      ...(number !== undefined
        ? { sellerOrder: { number } }
        : q
          ? {
              OR: [
                { externalChargeId: { contains: q } },
                { sellerOrder: { merchant: { name: { contains: q, mode: 'insensitive' } } } },
              ],
            }
          : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.paymentIntent.count({ where }),
      this.prisma.paymentIntent.findMany({
        where,
        include: {
          sellerOrder: {
            select: {
              number: true,
              merchant: { select: { name: true } },
              checkout: { select: { buyer: { select: { displayName: true } } } },
            },
          },
          transaction: { select: { refundedMinor: true } },
          cases: { where: { status: 'OPEN' }, select: { id: true } },
        },
        orderBy: { id: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(
      rows.map((i) => ({
        intentId: i.id,
        sellerOrderId: i.sellerOrderId,
        orderNumber: i.sellerOrder.number,
        merchantName: i.sellerOrder.merchant.name,
        buyerName: i.sellerOrder.checkout.buyer.displayName,
        provider: i.provider as 'fake' | 'mercadopago',
        status: i.status,
        amountMinor: i.amountMinor.toString(),
        externalChargeId: i.externalChargeId,
        refundedMinor: (i.transaction?.refundedMinor ?? 0n).toString(),
        hasOpenCase: i.cases.length > 0,
        createdAt: i.createdAt.toISOString(),
      })),
      query.page,
      query.pageSize,
      total,
    );
  }

  async detailAdmin(intentId: string): Promise<AdminPaymentDetailDto> {
    const row = await this.prisma.paymentIntent.findUnique({
      where: { id: intentId },
      include: {
        ...intentInclude,
        cases: { include: caseInclude, orderBy: { createdAt: 'desc' } },
        sellerOrder: {
          include: {
            merchant: { select: { name: true } },
            checkout: { select: { buyer: { select: { displayName: true, email: true } } } },
            commission: {
              include: {
                sellerOrder: { select: { number: true, merchant: { select: { name: true } } } },
              },
            },
          },
        },
      },
    });
    if (!row) throw notFound('Pago no encontrado');
    // La bandeja no guarda el cuerpo ni enlaza el evento al intento: se muestran los últimos eventos de la cuenta del comercio.
    const accountId = await this.connections.accountIdOf(row.sellerOrder.merchantId);
    const events = accountId
      ? await this.prisma.webhookInbox.findMany({
          where: { provider: row.provider, accountId },
          orderBy: { receivedAt: 'desc' },
          take: 10,
        })
      : [];
    const merged: WebhookEventDto[] = events.map((e) => ({
      id: e.id,
      eventId: e.eventId,
      status: e.status,
      note: e.note,
      receivedAt: e.receivedAt.toISOString(),
    }));
    const refunded = row.transaction?.refundedMinor ?? 0n;
    return {
      ...toIntentDto(row, this.provider.simulated),
      orderNumber: row.sellerOrder.number,
      merchantName: row.sellerOrder.merchant.name,
      buyer: {
        name: row.sellerOrder.checkout.buyer.displayName,
        email: row.sellerOrder.checkout.buyer.email,
      },
      orderStatus: row.sellerOrder.status,
      commission: row.sellerOrder.commission
        ? this.commissions.commissionDto(row.sellerOrder.commission)
        : null,
      webhookEvents: merged,
      cases: row.cases.map(toCaseDto),
      refundableMinor:
        row.transaction &&
        (PAYMENT_CAPTURED_STATUSES as readonly string[]).includes(row.status) &&
        row.status !== 'REFUNDED' &&
        row.status !== 'CHARGEBACK'
          ? (row.transaction.amountMinor - refunded).toString()
          : '0',
    };
  }

  async refresh(
    auth: AuthContext,
    intentId: string,
    meta: RequestMeta,
  ): Promise<AdminPaymentDetailDto> {
    const outcome = await this.processor.reconcileIntent(intentId);
    await this.audit.record({
      actorId: auth.user.id,
      action: 'payment.refresh',
      resourceType: 'PaymentIntent',
      resourceId: intentId,
      metadata: { note: outcome.note },
      meta,
    });
    return this.detailAdmin(intentId);
  }

  /**
   * Reembolso total o parcial (docs/08): idempotente por `Idempotency-Key`, nunca supera lo cobrado, revierte
   * proporcionalmente la comisión y asienta la contrapartida en el libro. No edita cifras a mano ni borra el pedido.
   */
  async refund(
    auth: AuthContext,
    intentId: string,
    input: RefundInput,
    idempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<AdminPaymentDetailDto> {
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
      throw validationFailed('Falta la cabecera Idempotency-Key (8 a 100 caracteres)');
    }
    const done = await this.prisma.refund.findUnique({ where: { idempotencyKey } });
    if (done) return this.detailAdmin(intentId);

    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: intentId },
      include: {
        transaction: true,
        sellerOrder: { include: { checkout: { select: { buyerId: true } } } },
      },
    });
    if (!intent) throw notFound('Pago no encontrado');
    if (
      !intent.transaction ||
      (intent.status !== 'APPROVED' && intent.status !== 'PARTIALLY_REFUNDED')
    ) {
      throw conflict('Solo se puede reembolsar un pago aprobado.', ErrorCode.PAYMENT_NOT_ALLOWED);
    }
    const ctx = await this.connections.requireConnected(intent.sellerOrder.merchantId);

    try {
      await this.prisma.$transaction(
        async (tx) => {
          // Serializa reembolsos del mismo cobro: la fila se bloquea también durante la llamada al proveedor.
          const locked = await tx.$queryRaw<{ amountMinor: bigint; refundedMinor: bigint }[]>(
            P.sql`SELECT "amountMinor", "refundedMinor" FROM "PaymentTransaction" WHERE id = ${intent.transaction!.id}::uuid FOR UPDATE`,
          );
          const amount = locked[0]!.amountMinor;
          const alreadyRefunded = locked[0]!.refundedMinor;
          const remaining = amount - alreadyRefunded;
          // Reembolso ligado a una devolución: solo si ya se recibió y hasta el valor de lo devuelto.
          let returnCap: bigint | null = null;
          if (input.returnId) {
            const ret = await tx.return.findUnique({
              where: { id: input.returnId },
              include: {
                items: { include: { orderItem: { select: { unitPriceMinor: true } } } },
                refunds: { select: { amountMinor: true, status: true } },
              },
            });
            if (!ret || ret.sellerOrderId !== intent.sellerOrderId)
              throw notFound('Devolución no encontrada');
            if (ret.status !== 'RECEIVED') {
              throw conflict(
                'La devolución debe estar recibida para reembolsarla.',
                ErrorCode.RETURN_NOT_ALLOWED,
              );
            }
            const itemsTotal = ret.items.reduce(
              (s, i) => s + i.orderItem.unitPriceMinor * BigInt(i.quantity),
              0n,
            );
            const already = ret.refunds
              .filter((r) => r.status === 'COMPLETED')
              .reduce((s, r) => s + r.amountMinor, 0n);
            returnCap = itemsTotal - already;
          }
          const requested = input.amountMinor
            ? BigInt(input.amountMinor)
            : returnCap !== null && returnCap < remaining
              ? returnCap
              : remaining;
          if (returnCap !== null && requested > returnCap) {
            throw new AppError(
              ErrorCode.REFUND_EXCEEDS,
              'El reembolso supera el valor de lo devuelto en esta devolución.',
              409,
              { remainingMinor: returnCap.toString() },
            );
          }
          if (requested <= 0n || requested > remaining) {
            throw new AppError(
              ErrorCode.REFUND_EXCEEDS,
              `El reembolso supera lo disponible para devolver (S/ ${(Number(remaining) / 100).toFixed(2)}).`,
              409,
              { remainingMinor: remaining.toString() },
            );
          }
          const result = await this.provider.refund(
            {
              externalChargeId: intent.externalChargeId ?? '',
              externalPaymentId: intent.transaction!.externalPaymentId,
            },
            requested,
            idempotencyKey,
            ctx,
          );
          const refund = await tx.refund.create({
            data: {
              paymentTransactionId: intent.transaction!.id,
              sellerOrderId: intent.sellerOrderId,
              amountMinor: requested,
              reason: input.reason,
              status: 'COMPLETED',
              providerRefundId: result.providerRefundId,
              idempotencyKey,
              requestedById: auth.user.id,
              returnId: input.returnId ?? null,
            },
          });
          const newRefunded = alreadyRefunded + requested;
          await tx.paymentTransaction.update({
            where: { id: intent.transaction!.id },
            data: { refundedMinor: newRefunded },
          });
          await tx.paymentIntent.update({
            where: { id: intent.id },
            data: { status: newRefunded >= amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
          });

          // Contrapartida contable solo si el pago se asentó (los pagos tardíos no se asentaron en el libro).
          if (await this.ledger.hasJournal(tx, 'PAYMENT_APPROVED', intent.id)) {
            const commission = await tx.commission.findUnique({
              where: { sellerOrderId: intent.sellerOrderId },
            });
            const feeRev = commission
              ? commissionReversalMinor({
                  feeMinor: intent.marketplaceFeeMinor,
                  grossMinor: amount,
                  refundMinor: requested,
                  alreadyRefundedMinor: alreadyRefunded,
                  alreadyReversedMinor: commission.reversedMinor,
                })
              : 0n;
            await this.ledger.post(tx, {
              sourceType: 'REFUND',
              sourceId: refund.id,
              description: `Reembolso del pedido #${intent.sellerOrder.number}`,
              lines: [
                {
                  kind: 'MERCHANT_EXPECTED',
                  ownerKey: intent.sellerOrder.merchantId,
                  side: 'DEBIT',
                  amountMinor: requested - feeRev,
                },
                {
                  kind: 'PLATFORM_FEE_REVENUE',
                  ownerKey: 'platform',
                  side: 'DEBIT',
                  amountMinor: feeRev,
                },
                {
                  kind: 'PROVIDER_RECEIVABLE',
                  ownerKey: intent.provider,
                  side: 'CREDIT',
                  amountMinor: requested,
                },
              ],
            });
            if (commission && feeRev > 0n) {
              const reversed = commission.reversedMinor + feeRev;
              await tx.commission.update({
                where: { id: commission.id },
                data: {
                  reversedMinor: reversed,
                  status: reversed >= commission.feeMinor ? 'REVERSED' : 'PARTIALLY_REVERSED',
                },
              });
            }
          }
          // Nota de crédito (dominio fiscal separado): el comprobante original se conserva intacto.
          await enqueueCreditNoteForRefund(tx, refund.id);
          if (input.returnId) {
            await tx.return.update({ where: { id: input.returnId }, data: { status: 'REFUNDED' } });
            await tx.returnEvent.create({
              data: {
                returnId: input.returnId,
                fromStatus: 'RECEIVED',
                toStatus: 'REFUNDED',
                actorId: auth.user.id,
                note: `Reembolso de S/ ${(Number(requested) / 100).toFixed(2)}`,
              },
            });
          }
          await this.audit.record(
            {
              actorId: auth.user.id,
              merchantId: intent.sellerOrder.merchantId,
              action: 'payment.refund',
              resourceType: 'Refund',
              resourceId: refund.id,
              metadata: {
                intentId: intent.id,
                amountMinor: requested.toString(),
                reason: input.reason,
              },
              meta,
            },
            tx,
          );
          await this.outbox.enqueue(
            {
              eventType: 'RefundProcessed',
              aggregateType: 'Refund',
              aggregateId: refund.id,
              payload: {
                buyerId: intent.sellerOrder.checkout.buyerId,
                orderNumber: intent.sellerOrder.number,
                amountMinor: requested.toString(),
                total: newRefunded >= amount,
              },
              correlationId: meta.requestId,
              dedupeKey: `refund:${refund.id}`,
            },
            tx,
          );
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
    } catch (e) {
      if (e instanceof AppError && e.code === ErrorCode.PROVIDER_ERROR && intent.transaction) {
        // Se conserva la evidencia del intento fallido (la transacción se revirtió).
        await this.prisma.refund.create({
          data: {
            paymentTransactionId: intent.transaction.id,
            sellerOrderId: intent.sellerOrderId,
            amountMinor: input.amountMinor ? BigInt(input.amountMinor) : 1n,
            reason: input.reason,
            status: 'FAILED',
            idempotencyKey: `${idempotencyKey}:failed:${randomUUID()}`,
            requestedById: auth.user.id,
            error: e.message.slice(0, 200),
          },
        });
      }
      throw e;
    }
    return this.detailAdmin(intentId);
  }

  /* ---------------- Conciliación ---------------- */

  async listCases(query: {
    page: number;
    pageSize: number;
    status: 'OPEN' | 'RESOLVED';
  }): Promise<Paginated<ReconciliationCaseDto>> {
    const where = { status: query.status };
    const [total, rows] = await Promise.all([
      this.prisma.reconciliationCase.count({ where }),
      this.prisma.reconciliationCase.findMany({
        where,
        include: caseInclude,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return paginated(rows.map(toCaseDto), query.page, query.pageSize, total);
  }

  async resolveCase(
    auth: AuthContext,
    id: string,
    resolution: string,
    meta: RequestMeta,
  ): Promise<ReconciliationCaseDto> {
    const res = await this.prisma.reconciliationCase.updateMany({
      where: { id, status: 'OPEN' },
      data: { status: 'RESOLVED', resolution, resolvedById: auth.user.id, resolvedAt: new Date() },
    });
    if (res.count !== 1) {
      const exists = await this.prisma.reconciliationCase.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!exists) throw notFound('Caso no encontrado');
      throw conflict('El caso ya fue resuelto.', ErrorCode.INVALID_STATE);
    }
    await this.audit.record({
      actorId: auth.user.id,
      action: 'reconciliation.resolve',
      resourceType: 'ReconciliationCase',
      resourceId: id,
      metadata: { resolution },
      meta,
    });
    const row = await this.prisma.reconciliationCase.findUniqueOrThrow({
      where: { id },
      include: caseInclude,
    });
    return toCaseDto(row);
  }
}
