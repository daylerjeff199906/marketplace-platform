import { z } from 'zod';
import { billingSchema } from './fiscal-schemas.js';
import { CHECKOUT_LIMITS, PERU_DEPARTMENTS } from '@marketplace/contracts';
import { paginationSchema, ubigeoField } from './schemas.js';

const phoneField = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ]{7,15}$/, 'Teléfono no válido');

/** Dirección de entrega en Perú: ubigeo INEI de 6 dígitos cuyo departamento exista. */
export const addressSchema = z.object({
  recipientName: z.string().trim().min(2, 'Ingresa el nombre de quien recibe').max(80),
  phone: phoneField,
  ubigeo: ubigeoField.refine(
    (v) => v.slice(0, 2) in PERU_DEPARTMENTS,
    'El ubigeo no corresponde a un departamento del Perú',
  ),
  addressLine: z.string().trim().min(5, 'Ingresa la dirección').max(200),
  reference: z.string().trim().max(200).nullable().default(null),
  isDefault: z.boolean().default(false),
});
export type AddressInput = z.infer<typeof addressSchema>;

// El PATCH no deriva de `addressSchema` con .partial(): los .default() pisarían valores no enviados.
export const updateAddressSchema = z
  .object({
    recipientName: z.string().trim().min(2).max(80),
    phone: phoneField,
    ubigeo: ubigeoField.refine((v) => v.slice(0, 2) in PERU_DEPARTMENTS, 'Ubigeo no válido'),
    addressLine: z.string().trim().min(5).max(200),
    reference: z.string().trim().max(200).nullable(),
    isDefault: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

export const addCartItemSchema = z.object({
  listingId: z.uuid(),
  quantity: z.number().int().min(1).max(CHECKOUT_LIMITS.maxQuantityPerLine).default(1),
});
export const updateCartItemSchema = z.object({
  quantity: z.number().int().min(1).max(CHECKOUT_LIMITS.maxQuantityPerLine),
});

/** Comercios (ids) donde el comprador prefiere retirar en tienda; el servidor valida que lo ofrezcan. */
const pickupField = z.array(z.uuid()).max(20).default([]);
export const quoteSchema = z.object({
  addressId: z.uuid(),
  billing: billingSchema.optional(),
  pickup: pickupField,
});

/**
 * Los precios NUNCA vienen del cliente: solo se acepta el total que el comprador vio, para detectar que
 * cambió algo entre la cotización y la confirmación (docs/05: avisar variaciones con selección explícita).
 */
export const createCheckoutSchema = z.object({
  addressId: z.uuid(),
  expectedTotalMinor: z
    .string()
    .regex(/^\d{1,12}$/)
    .optional(),
  /** Datos del comprobante (opcionales). */
  billing: billingSchema.optional(),
  pickup: pickupField,
});
export type CreateCheckoutInput = z.infer<typeof createCheckoutSchema>;

export const shipOrderSchema = z.object({
  /** Obligatorio en envíos a domicilio; en recojo en tienda se ignora (se registra «Recojo en tienda»). */
  carrier: z.string().trim().min(2, 'Indica el transportista').max(60).optional(),
  trackingCode: z.string().trim().max(60).nullable().default(null),
});

export const shippingRateSchema = z.object({
  /** Código INEI del departamento ("15" = Lima) o "*" para el resto del país. */
  department: z.union([
    z.literal('*'),
    z.string().refine((v) => v in PERU_DEPARTMENTS, 'Departamento no válido'),
  ]),
  priceMinor: z
    .string()
    .regex(/^\d{1,9}$/, 'Importe no válido')
    .refine((v) => !/^\d{1,9}$/.test(v) || BigInt(v) <= 100_000n, 'Máximo S/ 1 000,00'),
  freeOverMinor: z
    .string()
    .regex(/^\d{1,12}$/, 'Importe no válido')
    .nullable()
    .default(null),
  /** Peso (g) que cubre el precio base; null/omitido = tarifa plana. */
  baseWeightGrams: z.number().int().min(1).max(1_000_000).nullable().default(null),
  extraPerKgMinor: z
    .string()
    .regex(/^\d{1,6}$/, 'Importe no válido')
    .default('0'),
  maxWeightGrams: z.number().int().min(1).max(1_000_000).nullable().default(null),
  isActive: z.boolean().default(true),
});
export type ShippingRateInput = z.infer<typeof shippingRateSchema>;

const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID',
  'PREPARING',
  'SHIPPED',
  'DELIVERED',
  'CANCELED',
  'EXPIRED',
] as const;

export const buyerOrdersQuerySchema = paginationSchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
});
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida (AAAA-MM-DD)');
export const sellerOrdersQuerySchema = paginationSchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  q: z.string().trim().max(40).optional(),
  /** Rango por fecha de creación del pedido, en hora de Lima (inclusive). */
  from: isoDay.optional(),
  to: isoDay.optional(),
});
/** Importe en soles con hasta 2 decimales (el servidor lo convierte a unidad mínima). */
const solesField = z.coerce.number().min(0).max(10_000_000);
export const adminOrdersQuerySchema = paginationSchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  merchantId: z.uuid().optional(),
  q: z.string().trim().max(60).optional(),
  /** Pagado y sin despachar pasado el plazo operativo. */
  delayed: z.enum(['true']).optional(),
  /** Con al menos un reembolso completado. */
  refunded: z.enum(['true']).optional(),
  /** Pertenece a un checkout multivendedor con pago parcial. */
  partial: z.enum(['true']).optional(),
  minTotal: solesField.optional(),
  maxTotal: solesField.optional(),
  from: isoDay.optional(),
  to: isoDay.optional(),
});
export const adminCheckoutsQuerySchema = paginationSchema.extend({
  status: z.enum(['PAYMENT_PENDING', 'PARTIALLY_PAID', 'PAID', 'CANCELED', 'EXPIRED']).optional(),
  q: z.string().trim().max(60).optional(),
});
