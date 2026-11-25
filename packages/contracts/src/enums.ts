/** Enums contractuales compartidos por API, worker y frontends. Espejo de los enums de Prisma. */

export const PlatformRole = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  OPERATIONS_ADMIN: 'OPERATIONS_ADMIN',
  FINANCE_ADMIN: 'FINANCE_ADMIN',
  CATALOG_MODERATOR: 'CATALOG_MODERATOR',
  SUPPORT_AGENT: 'SUPPORT_AGENT',
  READ_ONLY: 'READ_ONLY',
} as const;
export type PlatformRole = (typeof PlatformRole)[keyof typeof PlatformRole];

export const MerchantType = { PLATFORM: 'PLATFORM', THIRD_PARTY: 'THIRD_PARTY' } as const;
export type MerchantType = (typeof MerchantType)[keyof typeof MerchantType];

export const MerchantStatus = {
  DRAFT: 'DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  NEEDS_INFO: 'NEEDS_INFO',
  APPROVED: 'APPROVED',
  SUSPENDED: 'SUSPENDED',
  REJECTED: 'REJECTED',
} as const;
export type MerchantStatus = (typeof MerchantStatus)[keyof typeof MerchantStatus];

export const MerchantRole = { OWNER: 'OWNER', MANAGER: 'MANAGER', STAFF: 'STAFF' } as const;
export type MerchantRole = (typeof MerchantRole)[keyof typeof MerchantRole];

export const SessionAudience = {
  STOREFRONT: 'STOREFRONT',
  SELLER: 'SELLER',
  ADMIN: 'ADMIN',
} as const;
export type SessionAudience = (typeof SessionAudience)[keyof typeof SessionAudience];

export const TaxProfileStatus = {
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
} as const;
export type TaxProfileStatus = (typeof TaxProfileStatus)[keyof typeof TaxProfileStatus];

/** Tipo de vendedor declarado al registrarse (no implica condición tributaria). */
export const SellerKind = {
  INDIVIDUAL: 'INDIVIDUAL',
  BUSINESS: 'BUSINESS',
  ONLINE_STORE: 'ONLINE_STORE',
} as const;
export type SellerKind = (typeof SellerKind)[keyof typeof SellerKind];
export const SELLER_KIND_LABELS: Record<SellerKind, string> = {
  INDIVIDUAL: 'Emprendedor / persona natural',
  BUSINESS: 'Empresa',
  ONLINE_STORE: 'Tienda online o marca',
};

/** Nivel de confianza del comercio; solo un administrador lo sube. Vender exige al menos IDENTITY_VERIFIED. */
export const VerificationLevel = {
  UNVERIFIED: 'UNVERIFIED',
  IDENTITY_VERIFIED: 'IDENTITY_VERIFIED',
  BUSINESS_VERIFIED: 'BUSINESS_VERIFIED',
} as const;
export type VerificationLevel = (typeof VerificationLevel)[keyof typeof VerificationLevel];
export const VERIFICATION_LEVEL_LABELS: Record<VerificationLevel, string> = {
  UNVERIFIED: 'Sin verificar',
  IDENTITY_VERIFIED: 'Identidad verificada',
  BUSINESS_VERIFIED: 'Negocio verificado',
};

export const IdentityDocType = { DNI: 'DNI', CE: 'CE', RUC: 'RUC' } as const;
export type IdentityDocType = (typeof IdentityDocType)[keyof typeof IdentityDocType];
export const IDENTITY_DOC_TYPE_LABELS: Record<IdentityDocType, string> = {
  DNI: 'DNI',
  CE: 'Carné de extranjería',
  RUC: 'RUC',
};

/** NOT_PROVIDED = no informó documento; PENDING = «por verificar». */
export const IdentityDocStatus = {
  NOT_PROVIDED: 'NOT_PROVIDED',
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
} as const;
export type IdentityDocStatus = (typeof IdentityDocStatus)[keyof typeof IdentityDocStatus];
export const IDENTITY_DOC_STATUS_LABELS: Record<IdentityDocStatus, string> = {
  NOT_PROVIDED: 'No informado',
  PENDING: 'Por verificar',
  VERIFIED: 'Verificado',
  REJECTED: 'Rechazado',
};

export const MERCHANT_STATUS_LABELS: Record<MerchantStatus, string> = {
  DRAFT: 'Borrador',
  IN_REVIEW: 'En revisión',
  NEEDS_INFO: 'Requiere información',
  APPROVED: 'Aprobado',
  SUSPENDED: 'Suspendido',
  REJECTED: 'Rechazado',
};

export const PLATFORM_ROLE_LABELS: Record<PlatformRole, string> = {
  SUPER_ADMIN: 'Super administrador',
  OPERATIONS_ADMIN: 'Operaciones',
  FINANCE_ADMIN: 'Finanzas',
  CATALOG_MODERATOR: 'Moderación de catálogo',
  SUPPORT_AGENT: 'Soporte',
  READ_ONLY: 'Solo lectura',
};

export const MERCHANT_ROLE_LABELS: Record<MerchantRole, string> = {
  OWNER: 'Propietario',
  MANAGER: 'Gerente',
  STAFF: 'Personal',
};
