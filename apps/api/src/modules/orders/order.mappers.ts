import type { Prisma } from '@marketplace/database';
import {
  PERU_DEPARTMENTS,
  departmentOfUbigeo,
  type CheckoutDto,
  type OrderItemDto,
  type PickupInfoDto,
  type SellerOrderDto,
  type ShippingAddressSnapshotDto,
} from '@marketplace/contracts';
import { attributesOf } from '../catalog/catalog.mappers.js';

export const orderInclude = {
  items: { orderBy: { createdAt: 'asc' as const } },
  history: { orderBy: { createdAt: 'asc' as const } },
  shipment: true,
  merchant: { select: { id: true, slug: true, name: true } },
  checkout: { select: { expiresAt: true, addressSnapshot: true } },
} satisfies Prisma.SellerOrderInclude;

export type OrderRow = Prisma.SellerOrderGetPayload<{ include: typeof orderInclude }>;

interface ItemSnapshot {
  productName?: string;
  productSlug?: string;
  variantAttributes?: unknown;
  sellerSku?: string;
  coverMediaId?: string | null;
}

export function toItemDto(i: OrderRow['items'][number]): OrderItemDto {
  const snap = (i.snapshot ?? {}) as ItemSnapshot;
  return {
    id: i.id,
    listingId: i.listingId,
    productName: snap.productName ?? 'Producto',
    variantAttributes: attributesOf(snap.variantAttributes),
    sellerSku: snap.sellerSku ?? '',
    quantity: i.quantity,
    unitPriceMinor: i.unitPriceMinor.toString(),
    totalMinor: i.totalMinor.toString(),
    coverMediaId: snap.coverMediaId ?? null,
  };
}

export function toSellerOrderDto(o: OrderRow): SellerOrderDto {
  return {
    id: o.id,
    number: o.number,
    checkoutId: o.checkoutId,
    status: o.status,
    merchant: o.merchant,
    subtotalMinor: o.subtotalMinor.toString(),
    shippingMinor: o.shippingMinor.toString(),
    taxMinor: o.taxMinor.toString(),
    totalMinor: o.totalMinor.toString(),
    currency: 'PEN',
    items: o.items.map(toItemDto),
    fulfillment: o.fulfillment,
    billableGrams: o.billableGrams,
    pickup: (o.pickupSnapshot as PickupInfoDto | null) ?? null,
    shipment: o.shipment
      ? {
          carrier: o.shipment.carrier,
          trackingCode: o.shipment.trackingCode,
          shippedAt: o.shipment.shippedAt?.toISOString() ?? null,
          deliveredAt: o.shipment.deliveredAt?.toISOString() ?? null,
        }
      : null,
    events: o.history.map((h) => ({
      from: h.fromStatus,
      to: h.toStatus,
      reason: h.reason,
      createdAt: h.createdAt.toISOString(),
    })),
    createdAt: o.createdAt.toISOString(),
    expiresAt: o.status === 'PENDING_PAYMENT' ? o.checkout.expiresAt.toISOString() : null,
  };
}

export function toAddressSnapshot(json: unknown): ShippingAddressSnapshotDto {
  const a = (json ?? {}) as Partial<ShippingAddressSnapshotDto> & { ubigeo?: string };
  const ubigeo = a.ubigeo ?? '';
  return {
    recipientName: a.recipientName ?? '',
    phone: a.phone ?? '',
    ubigeo,
    department: PERU_DEPARTMENTS[departmentOfUbigeo(ubigeo)] ?? '—',
    addressLine: a.addressLine ?? '',
    reference: a.reference ?? null,
  };
}

export const checkoutInclude = {
  orders: { include: orderInclude, orderBy: { number: 'asc' as const } },
  buyer: { select: { id: true, displayName: true, email: true } },
} satisfies Prisma.CheckoutInclude;

export type CheckoutRow = Prisma.CheckoutGetPayload<{ include: typeof checkoutInclude }>;

export function toCheckoutDto(c: CheckoutRow): CheckoutDto {
  return {
    id: c.id,
    status: c.status,
    currency: 'PEN',
    subtotalMinor: c.subtotalMinor.toString(),
    shippingMinor: c.shippingMinor.toString(),
    totalMinor: c.totalMinor.toString(),
    expiresAt: c.expiresAt.toISOString(),
    address: toAddressSnapshot(c.addressSnapshot),
    orders: c.orders.map(toSellerOrderDto),
    createdAt: c.createdAt.toISOString(),
  };
}
