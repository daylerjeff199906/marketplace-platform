import type { FulfillmentMethod } from './shipping.js';
import type { MerchantType } from './enums.js';
import type { CheckoutStatus, SellerOrderStatus } from './orders.js';
import type { MinorString } from './catalog-dto.js';

export interface AddressDto {
  id: string;
  recipientName: string;
  phone: string;
  ubigeo: string;
  department: string;
  addressLine: string;
  reference: string | null;
  isDefault: boolean;
}

export interface CartLineDto {
  id: string;
  listingId: string;
  quantity: number;
  productName: string;
  productSlug: string;
  variantAttributes: Record<string, string>;
  coverMediaId: string | null;
  unitPriceMinor: MinorString;
  lineTotalMinor: MinorString;
  /** Existencias disponibles ahora (se recalcula en cada lectura). */
  available: number;
  /** null = se puede comprar; si no, el motivo (oferta pausada, sin stock, comercio suspendido…). */
  unavailableReason: string | null;
}

export interface CartGroupDto {
  merchant: { id: string; slug: string; name: string; type: MerchantType };
  lines: CartLineDto[];
  /** Subtotal solo de las líneas comprables. */
  subtotalMinor: MinorString;
}

export interface CartDto {
  id: string;
  groups: CartGroupDto[];
  itemCount: number;
  /** Suma de subtotales comprables; el envío se calcula al elegir dirección. */
  subtotalMinor: MinorString;
  currency: 'PEN';
  hasUnavailable: boolean;
}

export interface QuoteGroupDto {
  merchant: { id: string; slug: string; name: string };
  lines: {
    listingId: string;
    productName: string;
    variantAttributes: Record<string, string>;
    quantity: number;
    unitPriceMinor: MinorString;
    lineTotalMinor: MinorString;
  }[];
  subtotalMinor: MinorString;
  shippingMinor: MinorString;
  /** IGV contenido (informativo; precios con IGV incluido). */
  taxMinor: MinorString;
  totalMinor: MinorString;
  /** Forma de entrega elegida para este comercio. */
  fulfillment: FulfillmentMethod;
  /** Peso facturable (g) con el que se calculó el envío. */
  billableGrams: number;
  /** Opciones disponibles para que el comprador elija (el recojo solo si el comercio lo ofrece). */
  options: {
    delivery: { available: boolean; costMinor: MinorString | null; reason: string | null };
    pickup: PickupInfoDto | null;
  };
}

/** Dónde y cómo retirar un pedido en la tienda. */
export interface PickupInfoDto {
  addressLine: string;
  ubigeo: string;
  reference: string | null;
  instructions: string | null;
  hours: string | null;
}

export interface QuoteDto {
  currency: 'PEN';
  groups: QuoteGroupDto[];
  /**
   * Comercios a los que NO se puede despachar a esta dirección (sin tarifa o sobre el peso máximo). No entran en los
   * totales; se muestran para que el comprador elija recojo en tienda (si lo ofrecen) o quite sus productos.
   */
  unavailable: QuoteGroupDto[];
  subtotalMinor: MinorString;
  shippingMinor: MinorString;
  totalMinor: MinorString;
  /** Motivos por los que NO se puede confirmar (sin cobertura de envío, sin stock…). */
  problems: { listingId: string | null; merchantName: string | null; message: string }[];
}

export interface OrderItemDto {
  id: string;
  listingId: string;
  productName: string;
  variantAttributes: Record<string, string>;
  sellerSku: string;
  quantity: number;
  unitPriceMinor: MinorString;
  totalMinor: MinorString;
  coverMediaId: string | null;
}

export interface OrderEventDto {
  from: SellerOrderStatus | null;
  to: SellerOrderStatus;
  reason: string | null;
  createdAt: string;
}

export interface ShipmentDto {
  carrier: string;
  trackingCode: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
}

export interface ShippingAddressSnapshotDto {
  recipientName: string;
  phone: string;
  ubigeo: string;
  department: string;
  addressLine: string;
  reference: string | null;
}

export interface SellerOrderDto {
  id: string;
  number: number;
  checkoutId: string;
  status: SellerOrderStatus;
  merchant: { id: string; slug: string; name: string };
  subtotalMinor: MinorString;
  shippingMinor: MinorString;
  taxMinor: MinorString;
  totalMinor: MinorString;
  currency: 'PEN';
  items: OrderItemDto[];
  fulfillment: FulfillmentMethod;
  /** Peso facturable (g) con el que se cotizó el envío; null en pedidos anteriores. */
  billableGrams: number | null;
  /** Datos de retiro (solo pedidos de recojo en tienda). */
  pickup: PickupInfoDto | null;
  shipment: ShipmentDto | null;
  events: OrderEventDto[];
  createdAt: string;
  expiresAt: string | null;
}

export interface CheckoutDto {
  id: string;
  status: CheckoutStatus;
  currency: 'PEN';
  subtotalMinor: MinorString;
  shippingMinor: MinorString;
  totalMinor: MinorString;
  expiresAt: string;
  address: ShippingAddressSnapshotDto;
  orders: SellerOrderDto[];
  createdAt: string;
}

export interface BuyerOrderRowDto {
  id: string;
  number: number;
  checkoutId: string;
  status: SellerOrderStatus;
  merchantName: string;
  totalMinor: MinorString;
  itemCount: number;
  createdAt: string;
}

/* ---------- Vendedor ---------- */

export interface SellerOrderRowDto {
  id: string;
  number: number;
  status: SellerOrderStatus;
  totalMinor: MinorString;
  itemCount: number;
  /** Solo se informa el destino general hasta que el pedido está cobrado. */
  department: string;
  createdAt: string;
}

export interface SellerOrderDetailDto extends SellerOrderDto {
  /** null mientras el pedido no esté cobrado (mínimo dato necesario, docs/07). */
  shippingAddress: ShippingAddressSnapshotDto | null;
  availableActions: ('prepare' | 'ship' | 'deliver')[];
}

/** Lo que una tienda aprobada publica sobre sus envíos (sin direcciones ni datos privados). */
export interface PublicShippingDto {
  rates: {
    /** Código INEI del departamento o "*" = resto del país. */
    department: string;
    departmentName: string;
    priceMinor: MinorString;
    freeOverMinor: MinorString | null;
    /** Peso (g) que cubre el precio base; null = tarifa plana. */
    baseWeightGrams: number | null;
    extraPerKgMinor: MinorString;
    maxWeightGrams: number | null;
  }[];
  /** La tienda ofrece recojo (la dirección exacta se muestra solo al elegirlo en el checkout). */
  pickup: boolean;
  pickupHours: string | null;
}

export interface ShippingRateDto {
  id: string;
  /** Código INEI del departamento o "*" = resto del país. */
  department: string;
  departmentName: string;
  priceMinor: MinorString;
  /** Envío gratis desde este subtotal (céntimos), o null. */
  freeOverMinor: MinorString | null;
  /** Peso (g) que cubre el precio base; null = tarifa plana. */
  baseWeightGrams: number | null;
  /** Costo por cada kg (o fracción) sobre el peso base. */
  extraPerKgMinor: MinorString;
  /** Peso máximo (g) que se despacha a este destino; null = sin tope. */
  maxWeightGrams: number | null;
  isActive: boolean;
}

/* ---------- Administración ---------- */

export interface AdminOrderRowDto {
  id: string;
  number: number;
  checkoutId: string;
  status: SellerOrderStatus;
  merchant: { id: string; name: string };
  buyerName: string;
  totalMinor: MinorString;
  itemCount: number;
  createdAt: string;
}

export interface AdminCheckoutRowDto {
  id: string;
  status: CheckoutStatus;
  buyerName: string;
  buyerEmail: string;
  ordersCount: number;
  paidOrdersCount: number;
  totalMinor: MinorString;
  expiresAt: string;
  createdAt: string;
}

export interface AdminCheckoutDetailDto extends CheckoutDto {
  buyer: { id: string; name: string; email: string };
}

export interface AdminOrderDetailDto extends SellerOrderDto {
  buyer: { id: string; name: string; email: string };
  shippingAddress: ShippingAddressSnapshotDto;
}
