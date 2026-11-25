import { z } from 'zod';
import { PAYMENT_LIMITS } from '@marketplace/contracts';
import { paginationSchema } from './schemas.js';

const amountMinor = z
  .string()
  .regex(/^\d{1,12}$/, 'Importe no válido')
  .refine((v) => !/^\d{1,12}$/.test(v) || BigInt(v) > 0n, 'Debe ser mayor que cero');

export const refundSchema = z.object({
  /** Céntimos. Omitido = reembolso del saldo pendiente completo. */
  amountMinor: amountMinor.optional(),
  reason: z.string().trim().min(5, 'Indica el motivo (mínimo 5 caracteres)').max(300),
  /** Devolución que origina el reembolso (opcional). */
  returnId: z.uuid().optional(),
});
export type RefundInput = z.infer<typeof refundSchema>;

export const fakeResolveSchema = z.object({ outcome: z.enum(['approve', 'reject', 'pending']) });

export const resolveCaseSchema = z.object({
  resolution: z.string().trim().min(5, 'Describe la resolución (mínimo 5 caracteres)').max(500),
});

const rateBps = z
  .number()
  .int()
  .min(0)
  .max(PAYMENT_LIMITS.maxCommissionRateBps, 'La tasa máxima es 50 %');
const fixedFee = z
  .string()
  .regex(/^\d{1,9}$/, 'Importe no válido')
  .default('0');

const commissionFields = {
  merchantId: z.uuid().nullable(),
  categoryId: z.uuid().nullable(),
  rateBps,
  fixedFeeMinor: z.string().regex(/^\d{1,9}$/, 'Importe no válido'),
  priority: z.number().int().min(0).max(1000),
  validFrom: z.iso.datetime({ offset: true }),
  validTo: z.iso.datetime({ offset: true }).nullable(),
  isActive: z.boolean(),
};

export const commissionRuleSchema = z
  .object({
    ...commissionFields,
    merchantId: commissionFields.merchantId.default(null),
    categoryId: commissionFields.categoryId.default(null),
    fixedFeeMinor: fixedFee,
    priority: commissionFields.priority.default(0),
    validTo: commissionFields.validTo.default(null),
    isActive: commissionFields.isActive.default(true),
  })
  .refine((v) => !v.validTo || new Date(v.validTo) > new Date(v.validFrom), {
    message: 'La vigencia final debe ser posterior a la inicial',
    path: ['validTo'],
  });
export type CommissionRuleInput = z.infer<typeof commissionRuleSchema>;

// Los PATCH no derivan del esquema de creación con .partial(): los .default() pisarían valores no enviados.
export const updateCommissionRuleSchema = z
  .object(commissionFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

export const commissionSimulationSchema = z.object({
  merchantId: z.uuid(),
  categoryId: z.uuid().nullable().default(null),
  baseMinor: amountMinor,
});

export const adminPaymentsQuerySchema = paginationSchema.extend({
  status: z
    .enum([
      'CREATED',
      'PENDING',
      'APPROVED',
      'FAILED',
      'CANCELED',
      'PARTIALLY_REFUNDED',
      'REFUNDED',
      'CHARGEBACK',
    ])
    .optional(),
  q: z.string().trim().max(60).optional(),
});
export const casesQuerySchema = paginationSchema.extend({
  status: z.enum(['OPEN', 'RESOLVED']).default('OPEN'),
});
export const commissionsQuerySchema = paginationSchema.extend({
  merchantId: z.uuid().optional(),
});
export const ledgerQuerySchema = paginationSchema.extend({
  sourceType: z.string().trim().max(40).optional(),
});
