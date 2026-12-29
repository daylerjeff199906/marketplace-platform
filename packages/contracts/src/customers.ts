import type { Paginated } from './errors.js';

export type CustomerSource = 'MANUAL' | 'PUBLIC_INQUIRY';

export const CUSTOMER_SOURCE_LABELS: Record<CustomerSource, string> = {
  MANUAL: 'Registrado por ti',
  PUBLIC_INQUIRY: 'Desde tu tienda',
};

/** Documento del cliente (opcional). `OTHER` cubre pasaporte u otros. */
export const CUSTOMER_DOCUMENT_TYPES = ['DNI', 'RUC', 'CE', 'OTHER'] as const;
export type CustomerDocumentType = (typeof CUSTOMER_DOCUMENT_TYPES)[number];

export const CUSTOMER_DOCUMENT_LABELS: Record<CustomerDocumentType, string> = {
  DNI: 'DNI',
  RUC: 'RUC',
  CE: 'Carné de extranjería',
  OTHER: 'Otro documento',
};

export interface CustomerInquiryDto {
  id: string;
  productName: string | null;
  createdAt: string;
}

export interface CustomerDto {
  id: string;
  name: string;
  /** Solo dígitos con código de país. */
  phone: string | null;
  email: string | null;
  documentType: CustomerDocumentType | null;
  documentNumber: string | null;
  notes: string | null;
  source: CustomerSource;
  archived: boolean;
  inquiryCount: number;
  lastContactAt: string | null;
  createdAt: string;
}

export interface CustomerDetailDto extends CustomerDto {
  /** Últimas consultas desde la tienda pública (más recientes primero). */
  inquiries: CustomerInquiryDto[];
}

export type CustomerListDto = Paginated<CustomerDto> & {
  totals: { active: number; archived: number; fromStore: number };
};

/** Respuesta a una consulta pública: solo confirma; nunca expone datos del cliente ni del negocio. */
export interface PublicInquiryResultDto {
  ok: true;
}
