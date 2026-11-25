import type {
  CommissionStatus,
  ConnectionStatus,
  LedgerAccountKind,
  PaymentIntentStatus,
  PaymentProviderName,
  ReconciliationType,
} from './payments.js';
import type { MinorString } from './catalog-dto.js';
import type { SellerOrderStatus } from './orders.js';

export interface PaymentConnectionDto {
  provider: PaymentProviderName;
  /** false si el comercio es la tienda de la plataforma (cobra en la cuenta del operador). */
  required: boolean;
  status: ConnectionStatus | 'NOT_CONNECTED';
  externalAccountId: string | null;
  connectedAt: string | null;
  /** MODO PRUEBA: conexión simulada, sin cuenta real. */
  simulated: boolean;
  /** Para OAuth real: URL de autorización a la que redirigir al vendedor. */
  authorizationUrl?: string | undefined;
}

export interface RefundDto {
  id: string;
  amountMinor: MinorString;
  reason: string;
  status: 'COMPLETED' | 'FAILED';
  createdAt: string;
}

export interface PaymentTransactionDto {
  externalPaymentId: string;
  amountMinor: MinorString;
  refundedMinor: MinorString;
  providerFeeMinor: MinorString | null;
  approvedAt: string | null;
}

export interface PaymentIntentDto {
  id: string;
  sellerOrderId: string;
  provider: PaymentProviderName;
  status: PaymentIntentStatus;
  amountMinor: MinorString;
  marketplaceFeeMinor: MinorString;
  currency: 'PEN';
  /** URL del proveedor (o de la pasarela de PRUEBA) donde el comprador completa el pago. */
  redirectUrl: string | null;
  simulated: boolean;
  transaction: PaymentTransactionDto | null;
  refunds: RefundDto[];
  createdAt: string;
  updatedAt: string;
}

export interface FakeChargeDto {
  intentId: string;
  externalChargeId: string;
  amountMinor: MinorString;
  merchantName: string;
  orderNumber: number;
  checkoutId: string;
  state: 'PENDING' | 'APPROVED' | 'REJECTED';
}

/* ---------- Comisiones ---------- */

export interface CommissionRuleDto {
  id: string;
  merchantId: string | null;
  merchantName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  rateBps: number;
  fixedFeeMinor: MinorString;
  priority: number;
  validFrom: string;
  validTo: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface CommissionDto {
  id: string;
  sellerOrderId: string;
  orderNumber: number;
  merchantName: string;
  status: CommissionStatus;
  baseMinor: MinorString;
  rateBps: number;
  fixedFeeMinor: MinorString;
  feeMinor: MinorString;
  reversedMinor: MinorString;
  /** Regla congelada al calcular: cambios posteriores de tasa no la alteran. */
  ruleId: string | null;
  ruleScope: string;
  createdAt: string;
}

export interface CommissionSimulationDto {
  merchantId: string;
  categoryId: string | null;
  baseMinor: MinorString;
  rateBps: number;
  fixedFeeMinor: MinorString;
  feeMinor: MinorString;
  ruleId: string | null;
  ruleScope: string;
  note: string;
}

/* ---------- Vendedor ---------- */

export interface SellerPaymentRowDto {
  intentId: string;
  sellerOrderId: string;
  orderNumber: number;
  status: PaymentIntentStatus;
  orderStatus: SellerOrderStatus;
  amountMinor: MinorString;
  marketplaceFeeMinor: MinorString;
  /** amount − comisión de la plataforma, ANTES de comisiones del proveedor, impuestos y retenciones. No es saldo disponible. */
  expectedNetMinor: MinorString;
  refundedMinor: MinorString;
  createdAt: string;
}

/* ---------- Administración ---------- */

export interface AdminPaymentRowDto {
  intentId: string;
  sellerOrderId: string;
  orderNumber: number;
  merchantName: string;
  buyerName: string;
  provider: PaymentProviderName;
  status: PaymentIntentStatus;
  amountMinor: MinorString;
  externalChargeId: string | null;
  refundedMinor: MinorString;
  hasOpenCase: boolean;
  createdAt: string;
}

export interface WebhookEventDto {
  id: string;
  eventId: string;
  status: 'RECEIVED' | 'PROCESSED' | 'QUARANTINED' | 'FAILED';
  note: string | null;
  receivedAt: string;
}

export interface AdminPaymentDetailDto extends PaymentIntentDto {
  orderNumber: number;
  merchantName: string;
  buyer: { name: string; email: string };
  orderStatus: SellerOrderStatus;
  commission: CommissionDto | null;
  webhookEvents: WebhookEventDto[];
  cases: ReconciliationCaseDto[];
  refundableMinor: MinorString;
}

export interface ReconciliationCaseDto {
  id: string;
  type: ReconciliationType;
  status: 'OPEN' | 'RESOLVED';
  intentId: string | null;
  orderNumber: number | null;
  merchantName: string | null;
  amountMinor: MinorString | null;
  details: Record<string, unknown>;
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface LedgerEntryDto {
  account: LedgerAccountKind;
  accountOwner: string | null;
  side: 'DEBIT' | 'CREDIT';
  amountMinor: MinorString;
}

export interface LedgerJournalDto {
  id: string;
  sourceType: string;
  sourceId: string;
  description: string;
  entries: LedgerEntryDto[];
  createdAt: string;
}
