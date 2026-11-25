import { z } from 'zod';
import { normalizeWhatsapp } from '@marketplace/contracts';
import { isValidRucFormat } from './ruc.js';

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const emailField = z
  .string()
  .trim()
  .min(3)
  .max(254)
  .pipe(z.email({ error: 'Correo electrónico no válido' }));

export const passwordField = z
  .string()
  .min(10, 'La contraseña debe tener al menos 10 caracteres')
  .max(128, 'La contraseña es demasiado larga');

const audienceField = z.enum(['STOREFRONT', 'SELLER', 'ADMIN']);

export const registerSchema = z.object({
  email: emailField,
  password: passwordField,
  displayName: z.string().trim().min(2, 'Ingresa tu nombre').max(80),
  audience: audienceField.exclude(['ADMIN']).default('STOREFRONT'),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1).max(128),
  audience: audienceField.default('STOREFRONT'),
});
export type LoginInput = z.infer<typeof loginSchema>;

const totpCodeField = z
  .string()
  .trim()
  .regex(/^\d{3}\s?\d{3}$/, 'Ingresa los 6 dígitos de tu app autenticadora');
export const mfaCodeSchema = z.object({ code: totpCodeField });
export const mfaVerifySchema = z
  .object({
    code: totpCodeField.optional(),
    recoveryCode: z.string().trim().min(8).max(16).optional(),
  })
  .refine((v) => Boolean(v.code) !== Boolean(v.recoveryCode), {
    message: 'Envía el código de tu app o un código de recuperación',
  });
export const mfaDisableSchema = z.object({
  password: z.string().min(1).max(128),
  code: totpCodeField,
});

export const forgotPasswordSchema = z.object({
  email: emailField,
  // El backoffice también recupera su contraseña (solo responde si la cuenta tiene un rol de plataforma).
  audience: audienceField.default('STOREFRONT'),
});
export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordField,
});
export const verifyEmailSchema = z.object({ token: z.string().min(20).max(200) });
export const resendVerificationSchema = z.object({
  audience: audienceField.exclude(['ADMIN']).default('STOREFRONT'),
});

export const updateMeSchema = z
  .object({
    displayName: z.string().trim().min(2).max(80),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ]{7,15}$/, 'Teléfono no válido')
      .nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

/** Ubigeo INEI/RENIEC: 6 dígitos. Solo formato; el catálogo normalizado queda pendiente. */
export const ubigeoField = z.string().regex(/^\d{6}$/, 'Ubigeo de 6 dígitos');

export const slugField = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Solo minúsculas, números y guiones');

const phoneField = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ]{7,15}$/, 'Teléfono no válido');

const sellerKindField = z.enum(['INDIVIDUAL', 'BUSINESS', 'ONLINE_STORE']);

export const createMerchantSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: slugField,
  contactEmail: emailField,
  contactPhone: phoneField,
  sellerKind: sellerKindField.default('INDIVIDUAL'),
});
export type CreateMerchantInput = z.infer<typeof createMerchantSchema>;

export const updateMerchantSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(1000).nullable(),
    contactEmail: emailField,
    contactPhone: phoneField,
    sellerKind: sellerKindField,
    /** Último paso completado del asistente (para retomarlo). */
    onboardingStep: z.number().int().min(0).max(4),
    address: z.object({
      ubigeo: ubigeoField,
      addressLine: z.string().trim().min(5).max(200),
      reference: z.string().trim().max(200).nullable().default(null),
    }),
    acceptTerms: z.literal(true),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');
export type UpdateMerchantInput = z.infer<typeof updateMerchantSchema>;

export const taxProfileSchema = z.object({
  ruc: z
    .string()
    .trim()
    .refine(
      isValidRucFormat,
      'RUC no válido (11 dígitos, prefijo 10/15/17/20 y dígito verificador)',
    ),
  legalName: z.string().trim().min(2).max(160),
  fiscalAddress: z.string().trim().min(5).max(200),
  ubigeo: ubigeoField,
});
export type TaxProfileInput = z.infer<typeof taxProfileSchema>;

/**
 * Documento de identidad OPCIONAL del vendedor. Se valida solo el formato; que sea real y de esa persona lo confirma
 * un administrador (mientras tanto queda «por verificar»).
 */
export const identityDocSchema = z
  .object({
    type: z.enum(['DNI', 'CE', 'RUC']),
    number: z.string().trim().min(1, 'Ingresa el número').max(20),
  })
  .superRefine((v, ctx) => {
    const ok =
      v.type === 'DNI'
        ? /^\d{8}$/.test(v.number)
        : v.type === 'RUC'
          ? isValidRucFormat(v.number)
          : /^[A-Za-z0-9]{9,12}$/.test(v.number);
    if (!ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['number'],
        message:
          v.type === 'DNI'
            ? 'El DNI debe tener 8 dígitos'
            : v.type === 'RUC'
              ? 'RUC no válido (11 dígitos, prefijo 10/15/17/20 y dígito verificador)'
              : 'Documento no válido (9 a 12 letras o números)',
      });
    }
  })
  .transform((v) => ({
    type: v.type,
    number: v.type === 'CE' ? v.number.toUpperCase() : v.number,
  }));
export type IdentityDocInput = z.infer<typeof identityDocSchema>;

/** Muestra solo los extremos del documento (listados y correos). */
export function maskIdentityDoc(number: string): string {
  return number.length <= 4
    ? '***'
    : `${number.slice(0, 2)}${'*'.repeat(number.length - 4)}${number.slice(-2)}`;
}

/** Rango opcional por fecha (hora de Lima, inclusive) para los reportes CSV. */
export const reportRangeSchema = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida (AAAA-MM-DD)')
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida (AAAA-MM-DD)')
    .optional(),
});

/** Carga masiva de precio y stock por SKU (CSV como texto, máx. 200 KB / 500 filas). */
export const bulkImportSchema = z.object({
  csv: z.string().min(1, 'Pega o carga el contenido del archivo').max(250_000),
  warehouseId: z.uuid().optional(),
  dryRun: z.boolean().default(true),
});

/** Alta de un negocio por el administrador: el titular recibe un enlace para activar su cuenta. */
export const createBusinessSchema = z.object({
  name: z.string().trim().min(2, 'Indica el nombre del negocio').max(80),
  slug: slugField.optional(),
  ownerName: z.string().trim().min(2, 'Indica el nombre del titular').max(80),
  ownerEmail: emailField,
  contactPhone: phoneField,
  /** WhatsApp para pedidos; si se omite se usa el teléfono de contacto. */
  whatsappNumber: z
    .string()
    .trim()
    .max(30)
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === '') return null;
      const n = normalizeWhatsapp(v);
      if (!n) {
        ctx.addIssue({ code: 'custom', message: 'Número no válido (ej. +51 999 888 777)' });
        return z.NEVER;
      }
      return n;
    }),
  sellerKind: z.enum(['INDIVIDUAL', 'BUSINESS', 'ONLINE_STORE']).default('INDIVIDUAL'),
});
export type CreateBusinessInput = z.infer<typeof createBusinessSchema>;

/** Activación de una cuenta de negocio con el enlace recibido. */
export const setupAccountSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordField,
  acceptTerms: z.literal(true, { error: 'Debes aceptar los términos para continuar' }),
});
export const setupPreviewSchema = z.object({ token: z.string().min(20).max(200) });
export const sendSetupLinkSchema = z.object({ sendEmail: z.boolean().default(true) });

const changeReason = z
  .string()
  .trim()
  .min(10, 'Cuéntanos el motivo (mínimo 10 caracteres)')
  .max(500);

/** Cambio de RUC o datos tributarios de un comercio ya aprobado (lo revisa la plataforma). */
export const taxChangeSchema = taxProfileSchema.extend({
  reason: changeReason,
  /** Documentos de respaldo ya subidos (p. ej. la ficha RUC nueva). */
  documentIds: z.array(z.uuid()).max(5).default([]),
  /** Reautenticación del titular (no aplica a cuentas de Google sin contraseña). */
  password: z.string().max(128).optional(),
});
export type TaxChangeInput = z.infer<typeof taxChangeSchema>;

/** Traspaso del titular a otro miembro activo del comercio. */
export const ownershipChangeSchema = z.object({
  newOwnerUserId: z.uuid(),
  reason: changeReason,
  documentIds: z.array(z.uuid()).max(5).default([]),
  password: z.string().max(128).optional(),
});
export type OwnershipChangeInput = z.infer<typeof ownershipChangeSchema>;

export const changeDecisionSchema = z.object({ note: z.string().trim().max(500).optional() });

export const identityDecisionSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  reason: z.string().trim().max(500).optional(),
});

export const selectMerchantSchema = z.object({ merchantId: z.uuid() });

export const reasonSchema = z.object({
  reason: z.string().trim().min(5, 'Indica un motivo (mínimo 5 caracteres)').max(500),
});
export const optionalReasonSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminChangesQuerySchema = paginationSchema.extend({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELED']).optional(),
  kind: z.enum(['TAX_PROFILE', 'OWNERSHIP']).optional(),
});

export const adminMerchantsQuerySchema = paginationSchema.extend({
  status: z
    .enum(['DRAFT', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED', 'SUSPENDED', 'REJECTED'])
    .optional(),
  type: z.enum(['PLATFORM', 'THIRD_PARTY']).optional(),
  verification: z.enum(['UNVERIFIED', 'IDENTITY_VERIFIED', 'BUSINESS_VERIFIED']).optional(),
  /** Con (yes) o sin (no) cuenta de cobro conectada. */
  payments: z.enum(['yes', 'no']).optional(),
  /** Rango por fecha de alta, en hora de Lima (inclusive). */
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida (AAAA-MM-DD)')
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida (AAAA-MM-DD)')
    .optional(),
  q: z.string().trim().max(80).optional(),
});

export const auditQuerySchema = paginationSchema.extend({
  action: z.string().trim().max(80).optional(),
  resourceType: z.string().trim().max(40).optional(),
  merchantId: z.uuid().optional(),
});

export const changePasswordSchema = z.object({
  /** Obligatoria salvo en cuentas creadas con Google que aún no tienen contraseña propia. */
  currentPassword: z.string().max(128).default(''),
  newPassword: passwordField,
});

export const inviteMemberSchema = z.object({
  email: emailField,
  role: z.enum(['MANAGER', 'STAFF']),
});
export const changeMemberRoleSchema = z.object({ role: z.enum(['MANAGER', 'STAFF']) });
export const acceptInvitationSchema = z.object({ token: z.string().min(20).max(200) });

// PATCH: sin .default() (no deriva de esquemas de creación).
export const storeSettingsSchema = z
  .object({
    description: z.string().trim().max(600).nullable(),
    shippingPolicy: z.string().trim().max(2000).nullable(),
    returnPolicy: z.string().trim().max(2000).nullable(),
    businessHours: z.string().trim().max(300).nullable(),
    lowStockThreshold: z.number().int().min(0).max(1000),
    /** WhatsApp para pedidos: se normaliza a dígitos con código de país; vacío lo quita. */
    whatsappNumber: z
      .string()
      .trim()
      .max(30)
      .nullable()
      .transform((v, ctx) => {
        if (v === null || v === '') return null;
        const n = normalizeWhatsapp(v);
        if (!n) {
          ctx.addIssue({ code: 'custom', message: 'Número no válido (ej. +51 999 888 777)' });
          return z.NEVER;
        }
        return n;
      }),
    pickupEnabled: z.boolean(),
    publicStoreEnabled: z.boolean(),
    pickupInstructions: z.string().trim().max(500).nullable(),
    defaultItemWeightGrams: z.number().int().min(1).max(1_000_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

export const uploadDocumentSchema = z.object({
  kind: z.enum(['RUC_FICHA', 'DNI_REPRESENTANTE', 'LICENCIA', 'OTRO']),
});
export const documentAcceptSchema = z.object({
  note: z.string().trim().max(500).nullable().default(null),
});
export const documentRejectSchema = z.object({
  note: z.string().trim().min(5, 'Indica el motivo (mínimo 5 caracteres)').max(500),
});
