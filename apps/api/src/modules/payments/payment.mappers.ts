import type { Prisma } from '@marketplace/database';
import type {
  PaymentIntentDto,
  PaymentProviderName,
  ReconciliationCaseDto,
  ReconciliationType,
} from '@marketplace/contracts';

export const intentInclude = {
  transaction: { include: { refunds: { orderBy: { createdAt: 'asc' as const } } } },
} satisfies Prisma.PaymentIntentInclude;

export type IntentRow = Prisma.PaymentIntentGetPayload<{ include: typeof intentInclude }>;

export function toIntentDto(i: IntentRow, simulated: boolean): PaymentIntentDto {
  return {
    id: i.id,
    sellerOrderId: i.sellerOrderId,
    provider: i.provider as PaymentProviderName,
    status: i.status,
    amountMinor: i.amountMinor.toString(),
    marketplaceFeeMinor: i.marketplaceFeeMinor.toString(),
    currency: 'PEN',
    redirectUrl: i.redirectUrl,
    simulated,
    transaction: i.transaction
      ? {
          externalPaymentId: i.transaction.externalPaymentId,
          amountMinor: i.transaction.amountMinor.toString(),
          refundedMinor: i.transaction.refundedMinor.toString(),
          providerFeeMinor: i.transaction.providerFeeMinor?.toString() ?? null,
          approvedAt: i.transaction.approvedAt.toISOString(),
        }
      : null,
    refunds: (i.transaction?.refunds ?? []).map((r) => ({
      id: r.id,
      amountMinor: r.amountMinor.toString(),
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    })),
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}

export function toCaseDto(
  c: Prisma.ReconciliationCaseGetPayload<{
    include: {
      intent: {
        select: {
          amountMinor: true;
          sellerOrder: { select: { number: true; merchant: { select: { name: true } } } };
        };
      };
    };
  }>,
): ReconciliationCaseDto {
  return {
    id: c.id,
    type: c.type as ReconciliationType,
    status: c.status,
    intentId: c.intentId,
    orderNumber: c.intent?.sellerOrder.number ?? null,
    merchantName: c.intent?.sellerOrder.merchant.name ?? null,
    amountMinor: c.intent?.amountMinor.toString() ?? null,
    details: (c.details ?? {}) as Record<string, unknown>,
    resolution: c.resolution,
    createdAt: c.createdAt.toISOString(),
    resolvedAt: c.resolvedAt?.toISOString() ?? null,
  };
}

export const caseInclude = {
  intent: {
    select: {
      amountMinor: true,
      sellerOrder: { select: { number: true, merchant: { select: { name: true } } } },
    },
  },
} as const;
