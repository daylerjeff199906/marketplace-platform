import type { MinorString } from './catalog-dto.js';
import type { Paginated } from './errors.js';

export interface SupplierDto {
  id: string;
  name: string;
  /** RUC o documento tal como lo escribió el negocio. */
  taxId: string | null;
  contactName: string | null;
  /** Solo dígitos con código de país. */
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  archived: boolean;
  purchaseCount: number;
  /** Total comprado (compras vigentes), en unidad mínima. */
  totalPurchasedMinor: MinorString;
  lastPurchaseOn: string | null;
  createdAt: string;
}

export type SupplierListDto = Paginated<SupplierDto> & {
  totals: { active: number; archived: number };
};

export type PurchaseStatusValue = 'RECEIVED' | 'CANCELED';

export const PURCHASE_STATUS_LABELS: Record<PurchaseStatusValue, string> = {
  RECEIVED: 'Recibida',
  CANCELED: 'Anulada',
};

export interface PurchaseItemDto {
  id: string;
  listingId: string;
  warehouseId: string;
  warehouseName: string;
  productName: string;
  sellerSku: string;
  quantity: number;
  unitCostMinor: MinorString;
  lineTotalMinor: MinorString;
}

export interface PurchaseDto {
  id: string;
  supplier: { id: string; name: string } | null;
  reference: string | null;
  /** Fecha del documento (AAAA-MM-DD). */
  purchasedOn: string;
  status: PurchaseStatusValue;
  currency: 'PEN';
  totalMinor: MinorString;
  itemCount: number;
  notes: string | null;
  cancelReason: string | null;
  canceledAt: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface PurchaseDetailDto extends PurchaseDto {
  items: PurchaseItemDto[];
}
