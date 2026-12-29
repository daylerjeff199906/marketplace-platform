import { z } from 'zod';
import {
  CATALOG_LIMITS,
  CUSTOMER_DOCUMENT_TYPES,
  normalizeWhatsapp,
  type CustomerDocumentType,
} from '@marketplace/contracts';
import { isValidRucFormat } from './ruc.js';
import { paginationSchema, slugField } from './schemas.js';

/** Precio en céntimos como string de dígitos (BigInt en BD). > 0 y bajo el tope de seguridad. */
// Zod 4 evalúa todas las comprobaciones aunque alguna falle: BigInt() solo se invoca con dígitos ya validados.
const isDigits = (v: string) => /^\d{1,12}$/.test(v);
export const priceMinorField = z
  .string()
  .regex(/^\d{1,12}$/, 'Importe no válido')
  .refine((v) => !isDigits(v) || BigInt(v) > 0n, 'El precio debe ser mayor que cero')
  .refine(
    (v) => !isDigits(v) || BigInt(v) <= CATALOG_LIMITS.maxPriceMinor,
    'El precio supera el máximo permitido (S/ 1 000 000,00)',
  );

export const sellerSkuField = z
  .string()
  .trim()
  .min(1, 'Ingresa un SKU')
  .max(40)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'Solo letras, números, punto, guion y guion bajo');

const nameField = z.string().trim().min(3, 'Mínimo 3 caracteres').max(160);
const descriptionField = z
  .string()
  .trim()
  .min(10, 'Describe el producto (mínimo 10 caracteres)')
  .max(5000);

export const attributesField = z
  .record(z.string().trim().min(1).max(30), z.string().trim().min(1).max(60))
  .refine((v) => Object.keys(v).length <= 4, 'Máximo 4 atributos por variante');

export const gtinField = z
  .string()
  .trim()
  .regex(/^\d{8}$|^\d{12,14}$/, 'GTIN/EAN de 8, 12, 13 o 14 dígitos');

export const createProductSchema = z.object({
  name: nameField,
  description: descriptionField,
  categoryId: z.uuid(),
  brandId: z.uuid().nullable().default(null),
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

const productFields = {
  name: nameField,
  description: descriptionField,
  categoryId: z.uuid(),
  brandId: z.uuid().nullable(),
};

export const updateProductSchema = z
  .object({
    ...productFields,
    /** Concurrencia optimista: versión que el cliente vio. */
    version: z.number().int().min(1),
  })
  .partial()
  .required({ version: true })
  .refine((v) => Object.keys(v).length > 1, 'Sin cambios');

/** Edición administrativa de contenido (sin versión optimista). */
export const adminEditProductSchema = z
  .object(productFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

const grams = z.number().int().min(1).max(1_000_000);
const cm = z.number().int().min(1).max(500);
export const createVariantSchema = z.object({
  attributes: attributesField.default({}),
  gtin: gtinField.nullable().default(null),
  weightGrams: grams.nullable().default(null),
  lengthCm: cm.nullable().default(null),
  widthCm: cm.nullable().default(null),
  heightCm: cm.nullable().default(null),
});
export const updateVariantSchema = z
  .object({
    gtin: gtinField.nullable(),
    isActive: z.boolean(),
    weightGrams: grams.nullable(),
    lengthCm: cm.nullable(),
    widthCm: cm.nullable(),
    heightCm: cm.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

export const mediaOrderSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(CATALOG_LIMITS.maxImagesPerProduct),
});
export const mediaAltSchema = z.object({ altText: z.string().trim().max(160).nullable() });
/** Texto alternativo y/o variante de una imagen (variantId: null = foto general del producto). */
export const mediaUpdateSchema = z
  .object({
    altText: z
      .string()
      .trim()
      .max(160)
      .nullable()
      .transform((v) => (v === '' ? null : v)),
    variantId: z.uuid().nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

export const createListingSchema = z.object({
  variantId: z.uuid(),
  sellerSku: sellerSkuField,
  priceMinor: priceMinorField,
});
export type CreateListingInput = z.infer<typeof createListingSchema>;

export const updateListingSchema = z
  .object({
    sellerSku: sellerSkuField,
    priceMinor: priceMinorField,
    version: z.number().int().min(1),
  })
  .partial()
  .required({ version: true })
  .refine((v) => Object.keys(v).length > 1, 'Sin cambios');
export type UpdateListingInput = z.infer<typeof updateListingSchema>;

/* ---------- Almacenes e inventario ---------- */

export const warehouseSchema = z.object({
  name: z.string().trim().min(2).max(60),
  ubigeo: z.string().regex(/^\d{6}$/, 'Ubigeo de 6 dígitos'),
  addressLine: z.string().trim().min(5).max(200),
});
export const updateWarehouseSchema = warehouseSchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

export const adjustStockSchema = z.object({
  listingId: z.uuid(),
  warehouseId: z.uuid(),
  type: z.enum(['RECEIPT', 'ADJUSTMENT']),
  /** RECEIPT: entero > 0. ADJUSTMENT: entero distinto de cero (puede ser negativo). */
  quantity: z.number().int().min(-1_000_000).max(1_000_000),
  reason: z.string().trim().max(200).optional(),
});
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;

export const transferStockSchema = z
  .object({
    listingId: z.uuid(),
    fromWarehouseId: z.uuid(),
    toWarehouseId: z.uuid(),
    quantity: z.number().int().min(1).max(1_000_000),
    reason: z.string().trim().max(200).optional(),
  })
  .refine((v) => v.fromWarehouseId !== v.toWarehouseId, 'Elige almacenes distintos');
export type TransferStockInput = z.infer<typeof transferStockSchema>;

/* ---------- Consultas ---------- */

const optionalText = z.string().trim().max(80).optional();

export const sellerListingsQuerySchema = paginationSchema.extend({
  status: z.enum(['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED']).optional(),
  q: optionalText,
});
export const sellerProductsQuerySchema = paginationSchema.extend({
  status: z.enum(['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'ARCHIVED']).optional(),
  q: optionalText,
});
export const productSearchQuerySchema = z.object({ q: z.string().trim().min(2).max(80) });
export const inventoryQuerySchema = paginationSchema.extend({
  q: optionalText,
  warehouseId: z.uuid().optional(),
  lowStock: z.enum(['true', 'false']).optional(),
});
export const movementsQuerySchema = paginationSchema.extend({
  listingId: z.uuid().optional(),
  warehouseId: z.uuid().optional(),
});

export const adminProductsQuerySchema = paginationSchema.extend({
  status: z.enum(['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'ARCHIVED']).optional(),
  q: optionalText,
  categoryId: z.uuid().optional(),
});
export const adminListingsQuerySchema = paginationSchema.extend({
  status: z.enum(['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED']).optional(),
  q: optionalText,
  merchantId: z.uuid().optional(),
});

// Los esquemas de actualización NO derivan de los de creación con .partial(): los .default() se aplicarían en
// un PATCH y pisarían valores existentes (p. ej. isActive o parentId) sin que el cliente los enviara.
const categoryFields = {
  name: z.string().trim().min(2).max(60),
  slug: slugField,
  parentId: z.uuid().nullable(),
  sortOrder: z.number().int().min(0).max(10_000),
  isActive: z.boolean(),
};
export const categorySchema = z.object({
  ...categoryFields,
  parentId: categoryFields.parentId.default(null),
  sortOrder: categoryFields.sortOrder.default(0),
  isActive: categoryFields.isActive.default(true),
});
export const updateCategorySchema = z
  .object(categoryFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

const brandFields = {
  name: z.string().trim().min(1).max(60),
  slug: slugField,
  isActive: z.boolean(),
};
export const brandSchema = z.object({
  ...brandFields,
  isActive: brandFields.isActive.default(true),
});
export const updateBrandSchema = z
  .object(brandFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

/** Consulta pública de productos (tienda). Los precios llegan en soles y se convierten a céntimos en el servidor. */
export const publicProductsQuerySchema = paginationSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
  q: optionalText,
  category: z.string().trim().max(80).optional(),
  brand: z.string().trim().max(80).optional(),
  merchant: z.string().trim().max(80).optional(),
  minPrice: z.coerce.number().min(0).max(1_000_000).optional(),
  maxPrice: z.coerce.number().min(0).max(1_000_000).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc']).default('newest'),
});
export type PublicProductsQuery = z.infer<typeof publicProductsQuerySchema>;

/* ---------- Clientes del negocio ---------- */

const phoneField = z
  .string()
  .trim()
  .max(30)
  .transform((v, ctx) => {
    if (v === '') return null;
    const n = normalizeWhatsapp(v);
    if (!n) ctx.addIssue({ code: 'custom', message: 'Teléfono no válido (con código de país)' });
    return n;
  });
const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .transform((v) => (v === '' ? null : v.toLowerCase()))
  .pipe(z.email({ error: 'Correo electrónico no válido' }).nullable());

const documentTypeField = z
  .union([z.enum(CUSTOMER_DOCUMENT_TYPES), z.literal('')])
  .transform((v) => (v === '' ? null : v));
const documentNumberField = z
  .string()
  .trim()
  .max(20)
  .transform((v) => (v === '' ? null : v.toUpperCase()));

const DOCUMENT_RULES: Record<CustomerDocumentType, [(n: string) => boolean, string]> = {
  DNI: [(n) => /^\d{8}$/.test(n), 'El DNI debe tener 8 dígitos'],
  RUC: [isValidRucFormat, 'RUC no válido (11 dígitos con su dígito verificador)'],
  CE: [(n) => /^[A-Z0-9]{9,12}$/.test(n), 'El carné debe tener de 9 a 12 letras o números'],
  OTHER: [(n) => /^[A-Z0-9-]{4,20}$/.test(n), 'Usa de 4 a 20 letras, números o guiones'],
};

/**
 * Qué está mal en el documento opcional de un cliente, o `null`. Sin número no hay documento; la API la usa también
 * al editar, sobre el resultado de combinar lo guardado con lo que llega.
 */
export function customerDocumentIssue(
  type: CustomerDocumentType | null,
  number: string | null,
): { field: 'documentType' | 'documentNumber'; message: string } | null {
  if (number === null) return null;
  if (type === null) return { field: 'documentType', message: 'Elige el tipo de documento' };
  const [valid, message] = DOCUMENT_RULES[type];
  return valid(number) ? null : { field: 'documentNumber', message };
}

export const customerSchema = z
  .object({
    name: z.string().trim().min(2, 'Ingresa el nombre').max(120),
    phone: phoneField.nullable().optional().default(null),
    email: optionalEmail.nullable().optional().default(null),
    documentType: documentTypeField.nullable().optional().default(null),
    documentNumber: documentNumberField.nullable().optional().default(null),
    notes: z
      .string()
      .trim()
      .max(1000)
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional()
      .default(null),
  })
  .refine((v) => v.phone !== null || v.email !== null, {
    message: 'Indica un teléfono o un correo para identificar al cliente',
    path: ['phone'],
  })
  .superRefine((v, ctx) => {
    const issue = customerDocumentIssue(v.documentType, v.documentNumber);
    if (issue) ctx.addIssue({ code: 'custom', path: [issue.field], message: issue.message });
  })
  .transform((v) => ({ ...v, documentType: v.documentNumber === null ? null : v.documentType }));

/** El PATCH no se deriva del esquema de creación (Zod 4 aplica los `.default()` en `.partial()`). */
export const updateCustomerSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: phoneField.nullable(),
    email: optionalEmail.nullable(),
    documentType: documentTypeField.nullable(),
    documentNumber: documentNumberField.nullable(),
    notes: z
      .string()
      .trim()
      .max(1000)
      .transform((v) => (v === '' ? null : v))
      .nullable(),
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

export const customersQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(80).optional(),
  source: z.enum(['MANUAL', 'PUBLIC_INQUIRY']).optional(),
  archived: z.enum(['true', 'false']).optional(),
});

/** Consulta pública («Pedir por WhatsApp»): el visitante deja su nombre y teléfono para que el negocio lo contacte. */
export const publicInquirySchema = z.object({
  name: z.string().trim().min(2, 'Ingresa tu nombre').max(120),
  phone: z
    .string()
    .trim()
    .max(30)
    .transform((v, ctx) => {
      const n = normalizeWhatsapp(v);
      if (!n) ctx.addIssue({ code: 'custom', message: 'Teléfono no válido (con código de país)' });
      return n as string;
    }),
  productSlug: z.string().trim().max(200).optional(),
});

/* ---------- Proveedores y compras ---------- */

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

export const supplierSchema = z.object({
  name: z.string().trim().min(2, 'Ingresa el nombre del proveedor').max(120),
  taxId: optText(20).optional().default(null),
  contactName: optText(120).optional().default(null),
  phone: phoneField.nullable().optional().default(null),
  email: optionalEmail.nullable().optional().default(null),
  address: optText(200).optional().default(null),
  notes: optText(1000).optional().default(null),
});

/** El PATCH no se deriva del esquema de creación (Zod 4 aplica los `.default()` en `.partial()`). */
export const updateSupplierSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    taxId: optText(20),
    contactName: optText(120),
    phone: phoneField.nullable(),
    email: optionalEmail.nullable(),
    address: optText(200),
    notes: optText(1000),
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Sin cambios');

export const suppliersQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(80).optional(),
  archived: z.enum(['true', 'false']).optional(),
});

/** Costo unitario en unidad mínima: dígitos, puede ser 0 (muestra o regalo), con tope de seguridad. */
export const costMinorField = z
  .string()
  .regex(/^\d{1,12}$/, 'Importe no válido')
  .refine(
    (v) => !isDigits(v) || BigInt(v) <= CATALOG_LIMITS.maxPriceMinor,
    'Importe demasiado alto',
  );

const dateOnlyField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida (AAAA-MM-DD)')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return false;
    // Hasta mañana (zonas horarias) y no antes del 2000: evita errores de digitación.
    return d.getTime() <= Date.now() + 36 * 3600_000 && v >= '2000-01-01';
  }, 'Fecha fuera de rango');

export const purchaseSchema = z.object({
  supplierId: z.uuid().nullable().optional().default(null),
  reference: optText(60).optional().default(null),
  purchasedOn: dateOnlyField,
  notes: optText(1000).optional().default(null),
  items: z
    .array(
      z.object({
        listingId: z.uuid(),
        warehouseId: z.uuid(),
        quantity: z.number().int().min(1).max(1_000_000),
        unitCostMinor: costMinorField,
      }),
    )
    .min(1, 'Agrega al menos un producto')
    .max(100, 'Máximo 100 líneas por compra'),
});

export const cancelPurchaseSchema = z.object({
  reason: z.string().trim().min(3, 'Indica el motivo').max(300),
});

export const purchasesQuerySchema = paginationSchema.extend({
  supplierId: z.uuid().optional(),
  status: z.enum(['RECEIVED', 'CANCELED']).optional(),
});

/* ---------- Ventas directas ---------- */

const SALE_METHODS = ['CASH', 'YAPE', 'PLIN', 'TRANSFER', 'CARD', 'OTHER'] as const;

/** Importe en unidad mínima: dígitos, puede ser 0 (regalo, cortesía), con tope de seguridad. */
const amountMinorField = costMinorField;

export const saleSchema = z.object({
  customerId: z.uuid().nullable().optional().default(null),
  soldOn: dateOnlyField,
  paymentMethod: z.enum(SALE_METHODS),
  /** Descuento total de la venta, en unidad mínima. */
  discountMinor: amountMinorField.optional().default('0'),
  notes: optText(1000).optional().default(null),
  items: z
    .array(
      z.object({
        listingId: z.uuid(),
        warehouseId: z.uuid(),
        quantity: z.number().int().min(1).max(1_000_000),
        /** Precio realmente cobrado por unidad (puede diferir del de la oferta). */
        unitPriceMinor: amountMinorField,
      }),
    )
    .min(1, 'Agrega al menos un producto')
    .max(100, 'Máximo 100 líneas por venta'),
});

export const cancelSaleSchema = z.object({
  reason: z.string().trim().min(3, 'Indica el motivo').max(300),
});

export const salesQuerySchema = paginationSchema.extend({
  status: z.enum(['COMPLETED', 'CANCELED']).optional(),
  method: z.enum(SALE_METHODS).optional(),
  customerId: z.uuid().optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
