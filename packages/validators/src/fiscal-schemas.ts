import { z } from 'zod';
import { RETURN_REASONS, SHIPMENT_EVENT_STATUSES } from '@marketplace/contracts';
import { isValidRucFormat } from './ruc.js';
import { paginationSchema } from './schemas.js';

/** Datos opcionales para el comprobante. RUC => factura; DNI/CE => boleta nominativa. */
export const billingSchema = z
  .object({
    docType: z.enum(['DNI', 'RUC', 'CE']),
    docNumber: z.string().trim().min(1).max(20),
    name: z.string().trim().min(2, 'Indica el nombre o la razón social').max(160),
  })
  .superRefine((v, ctx) => {
    const ok =
      v.docType === 'DNI'
        ? /^\d{8}$/.test(v.docNumber)
        : v.docType === 'RUC'
          ? isValidRucFormat(v.docNumber)
          : /^[A-Za-z0-9]{9,12}$/.test(v.docNumber);
    if (!ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['docNumber'],
        message:
          v.docType === 'DNI'
            ? 'El DNI debe tener 8 dígitos'
            : v.docType === 'RUC'
              ? 'RUC no válido'
              : 'Documento no válido (9 a 12 caracteres)',
      });
    }
  });
export type BillingInput = z.infer<typeof billingSchema>;

const uuid = z.uuid();
const reasonKeys = Object.keys(RETURN_REASONS) as [string, ...string[]];

export const createReturnSchema = z.object({
  reason: z.enum(reasonKeys),
  note: z.string().trim().max(500).nullable().default(null),
  items: z
    .array(z.object({ orderItemId: uuid, quantity: z.number().int().min(1).max(999) }))
    .min(1, 'Elige al menos un artículo')
    .max(50)
    .refine(
      (items) => new Set(items.map((i) => i.orderItemId)).size === items.length,
      'Artículo repetido',
    ),
});
export type CreateReturnInput = z.infer<typeof createReturnSchema>;

export const returnDecisionSchema = z.object({
  note: z.string().trim().min(5, 'Indica el motivo (mínimo 5 caracteres)').max(500),
});
export const returnApproveSchema = z.object({
  note: z.string().trim().max(500).nullable().default(null),
});

export const receiveReturnSchema = z.object({
  note: z.string().trim().max(500).nullable().default(null),
  /** Por línea: ¿el producto vuelve a estar vendible (se repone stock)? */
  items: z
    .array(z.object({ orderItemId: uuid, restock: z.boolean() }))
    .min(1)
    .max(50),
});

const eventKeys = Object.keys(SHIPMENT_EVENT_STATUSES) as [string, ...string[]];
export const shipmentEventSchema = z.object({
  status: z.enum(eventKeys),
  message: z.string().trim().max(300).nullable().default(null),
});

export const invoicesQuerySchema = paginationSchema.extend({
  status: z
    .enum(['ON_HOLD', 'PENDING', 'ISSUING', 'SIMULATED', 'ACCEPTED', 'OBSERVED', 'REJECTED'])
    .optional(),
  type: z.enum(['FACTURA', 'BOLETA', 'NOTA_CREDITO']).optional(),
  q: z.string().trim().max(40).optional(),
});
export const returnsQuerySchema = paginationSchema.extend({
  status: z
    .enum(['REQUESTED', 'APPROVED', 'REJECTED', 'CANCELED', 'RECEIVED', 'REFUNDED', 'CLOSED'])
    .optional(),
});
export const shipmentsQuerySchema = paginationSchema.extend({
  status: z.enum(['PAID', 'PREPARING', 'SHIPPED', 'DELIVERED']).optional(),
  delayed: z.enum(['true']).optional(),
  /** Despachados (o entregados) sin código de seguimiento. */
  noTracking: z.enum(['true']).optional(),
  carrier: z.string().trim().max(60).optional(),
});
export const issuerDecisionSchema = z.object({
  reason: z.string().trim().min(5, 'Indica el motivo (mínimo 5 caracteres)').max(500).optional(),
});
