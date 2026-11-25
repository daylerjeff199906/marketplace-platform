import type { FulfillmentMethod } from './shipping.js';
import type {
  BuyerDocType,
  FiscalDocType,
  InvoiceStatus,
  ReturnStatus,
  ShipmentEventStatus,
} from './fiscal.js';
import type { MinorString } from './catalog-dto.js';
import type { ConnectionStatus } from './payments.js';

export interface InvoiceAssetDto {
  kind: 'XML' | 'PDF' | 'CDR';
  size: number;
  sha256: string;
  /** Archivo del proveedor SIMULADO: no es un documento tributario. */
  simulated: boolean;
}

export interface InvoiceItemDto {
  description: string;
  quantity: number;
  unitPriceMinor: MinorString;
  taxableBaseMinor: MinorString;
  taxMinor: MinorString;
  totalMinor: MinorString;
}

export interface InvoiceDto {
  id: string;
  sellerOrderId: string;
  orderNumber: number;
  type: FiscalDocType;
  /** `F001-00000012` o null mientras no tenga numeración. */
  number: string | null;
  status: InvoiceStatus;
  simulated: boolean;
  issuer: { ruc: string; legalName: string } | null;
  recipient: { docType: BuyerDocType; docNumber: string; name: string };
  subtotalMinor: MinorString;
  taxMinor: MinorString;
  totalMinor: MinorString;
  reasonText: string | null;
  relatedNumber: string | null;
  createdAt: string;
  issuedAt: string | null;
  assets: InvoiceAssetDto[];
  items: InvoiceItemDto[];
}

/** Vista de backoffice: añade comercio, intentos y último error (sin secretos ni cuerpos de proveedor). */
export interface AdminInvoiceDto extends InvoiceDto {
  merchantName: string;
  externalId: string | null;
  attempts: number;
  lastError: string | null;
  events: { status: string; code: string | null; message: string | null; createdAt: string }[];
}

export interface IssuerDto {
  taxProfileId: string;
  merchantId: string;
  merchantName: string;
  ruc: string;
  legalName: string;
  fiscalAddress: string;
  status: 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED' | 'SUPERSEDED';
  connection: { provider: string; status: ConnectionStatus; simulated: boolean } | null;
  series: { documentType: FiscalDocType; series: string; nextCorrelative: number }[];
}

export interface FiscalProviderStatusDto {
  provider: 'fake' | 'pse' | 'none';
  configured: boolean;
  simulated: boolean;
  note: string;
}

export interface ShipmentEventDto {
  status: ShipmentEventStatus | 'SHIPPED' | 'DELIVERED';
  message: string | null;
  createdAt: string;
}

export interface ReturnItemDto {
  orderItemId: string;
  productName: string;
  quantity: number;
  unitPriceMinor: MinorString;
  restock: boolean;
}

export interface ReturnEventDto {
  fromStatus: ReturnStatus | null;
  toStatus: ReturnStatus;
  note: string | null;
  actor: 'BUYER' | 'SELLER' | 'PLATFORM' | 'SYSTEM';
  createdAt: string;
}

export interface ReturnEvidenceDto {
  id: string;
  /** Quién la aportó: el comprador (al solicitar) o el vendedor (al documentar lo recibido). */
  side: 'BUYER' | 'SELLER';
  filename: string;
  mime: string;
  sizeBytes: number;
  createdAt: string;
}

export interface ReturnDto {
  id: string;
  number: number;
  sellerOrderId: string;
  orderNumber: number;
  merchantName: string;
  status: ReturnStatus;
  reason: string;
  note: string | null;
  decisionNote: string | null;
  /** Evidencia vigente (fotos/PDF); se descarga por la API con sesión, no hay enlace público. */
  evidence: ReturnEvidenceDto[];
  items: ReturnItemDto[];
  /** Valor de lo devuelto (productos; sin envío). */
  itemsTotalMinor: MinorString;
  /** Para el backoffice: pago asociado y cuánto se puede reembolsar por esta devolución. */
  paymentIntentId: string | null;
  refundedMinor: MinorString;
  refundableMinor: MinorString;
  events: ReturnEventDto[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminShipmentRowDto {
  sellerOrderId: string;
  orderNumber: number;
  merchantName: string;
  status: 'PAID' | 'PREPARING' | 'SHIPPED' | 'DELIVERED';
  carrier: string | null;
  trackingCode: string | null;
  fulfillment: FulfillmentMethod;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  /** Pagado y sin despachar más allá del plazo operativo. */
  delayed: boolean;
}
