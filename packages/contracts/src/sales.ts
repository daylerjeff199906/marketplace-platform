import type { MinorString } from './catalog-dto.js';
import type { Paginated } from './errors.js';

export type SaleStatusValue = 'COMPLETED' | 'CANCELED';
export type SalePaymentMethodValue = 'CASH' | 'YAPE' | 'PLIN' | 'TRANSFER' | 'CARD' | 'OTHER';

export const SALE_STATUS_LABELS: Record<SaleStatusValue, string> = {
  COMPLETED: 'Registrada',
  CANCELED: 'Anulada',
};

export const SALE_PAYMENT_METHOD_LABELS: Record<SalePaymentMethodValue, string> = {
  CASH: 'Efectivo',
  YAPE: 'Yape',
  PLIN: 'Plin',
  TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  OTHER: 'Otro',
};

export const SALE_PAYMENT_METHODS = Object.keys(
  SALE_PAYMENT_METHOD_LABELS,
) as SalePaymentMethodValue[];

export interface SaleItemDto {
  id: string;
  listingId: string;
  warehouseId: string;
  warehouseName: string;
  productName: string;
  variantLabel: string;
  sellerSku: string;
  quantity: number;
  unitPriceMinor: MinorString;
  lineTotalMinor: MinorString;
}

export interface SaleDto {
  id: string;
  /** Correlativo del negocio (1, 2, 3…). */
  number: number;
  customer: { id: string; name: string } | null;
  /** Fecha de la venta (AAAA-MM-DD). */
  soldOn: string;
  status: SaleStatusValue;
  paymentMethod: SalePaymentMethodValue;
  currency: 'PEN';
  subtotalMinor: MinorString;
  discountMinor: MinorString;
  totalMinor: MinorString;
  itemCount: number;
  notes: string | null;
  cancelReason: string | null;
  canceledAt: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface SaleDetailDto extends SaleDto {
  items: SaleItemDto[];
}

/** Resumen de las ventas registradas (no anuladas) que cumplen el filtro actual. */
export interface SalesSummaryDto {
  count: number;
  totalMinor: MinorString;
  byMethod: { method: SalePaymentMethodValue; count: number; totalMinor: MinorString }[];
}

export type SaleListDto = Paginated<SaleDto> & { summary: SalesSummaryDto };
