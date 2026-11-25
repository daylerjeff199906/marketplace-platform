import type {
  IdentityDocStatus,
  IdentityDocType,
  MerchantRole,
  MerchantStatus,
  MerchantType,
  PlatformRole,
  SellerKind,
  TaxProfileStatus,
  VerificationLevel,
} from './enums.js';
import type { MerchantPermission, PlatformPermission } from './permissions.js';

export interface PublicConfig {
  appName: string;
  environment: string;
  currency: 'PEN';
  paymentProvider: string;
  fiscalProvider: string;
  /** true cuando se usan adaptadores fake: la UI debe mostrar "MODO PRUEBA". */
  testMode: boolean;
  /** Inicio de sesión con Google disponible (credenciales configuradas o proveedor simulado en DEV). */
  googleSignIn: boolean;
  /** catalog = vitrina con pedido por WhatsApp; online = compra en línea. */
  salesMode: 'catalog' | 'online';
  /** off = lo que sube un negocio se publica de inmediato (sin moderación de la plataforma). */
  catalogModeration: 'on' | 'off';
  /** invite = los negocios se crean por invitación del administrador. */
  sellerSignup: 'open' | 'invite';
  /** WhatsApp de la plataforma para pedir acceso como negocio (solo dígitos), si está configurado. */
  platformWhatsapp: string | null;
}

export interface MembershipDto {
  merchantId: string;
  merchantName: string;
  merchantSlug: string;
  merchantStatus: MerchantStatus;
  role: MerchantRole;
}

/** Estado del segundo factor de la sesión actual (solo el backoffice lo exige). */
export type MfaSessionState = 'ok' | 'challenge' | 'enroll';

export interface MfaStatusDto {
  /** Hay un factor TOTP confirmado en la cuenta. */
  enrolled: boolean;
  /** La política de la plataforma exige MFA (no se puede desactivar). */
  required: boolean;
  /** Códigos de recuperación sin usar. */
  recoveryCodesLeft: number;
  state: MfaSessionState;
}

export interface MfaSetupDto {
  /** Secreto en base32 para teclearlo en la app autenticadora. */
  secret: string;
  /** URI `otpauth://` (la app autenticadora o un lector de QR la entienden). */
  otpauthUri: string;
  issuer: string;
  account: string;
}

export interface MfaRecoveryCodesDto {
  /** Se muestran UNA sola vez; solo se guarda su hash. */
  recoveryCodes: string[];
}

export interface MeDto {
  id: string;
  email: string;
  displayName: string;
  phone: string | null;
  emailVerified: boolean;
  platformRole: PlatformRole | null;
  platformPermissions: PlatformPermission[];
  memberships: MembershipDto[];
  activeMerchantId: string | null;
  /** false = cuenta creada con Google y sin contraseña propia. */
  hasPassword: boolean;
  googleLinked: boolean;
  /** Estado del segundo factor de esta sesión; 'ok' si no aplica. */
  mfaState: MfaSessionState;
}

export interface TaxProfileDto {
  ruc: string;
  legalName: string;
  fiscalAddress: string;
  ubigeo: string;
  status: TaxProfileStatus;
}

export interface MerchantAddressDto {
  ubigeo: string;
  addressLine: string;
  reference: string | null;
}

/** Documento de identidad OPCIONAL del vendedor. Mientras no lo confirme un administrador está «por verificar». */
export interface IdentityDocDto {
  type: IdentityDocType;
  number: string;
  status: IdentityDocStatus;
  reviewNote: string | null;
  verifiedAt: string | null;
}

export interface SellerMerchantDto {
  id: string;
  type: MerchantType;
  sellerKind: SellerKind;
  verificationLevel: VerificationLevel;
  /** El comercio puede recibir pedidos (aprobado + verificado). */
  canSell: boolean;
  identityDoc: IdentityDocDto | null;
  /** Último paso del asistente de alta (0-4). */
  onboardingStep: number;
  name: string;
  slug: string;
  description: string | null;
  status: MerchantStatus;
  statusReason: string | null;
  contactEmail: string;
  contactPhone: string;
  address: MerchantAddressDto | null;
  taxProfile: TaxProfileDto | null;
  termsAcceptedAt: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  myRole: MerchantRole;
  myPermissions: MerchantPermission[];
  /** false = modo interno (sin tienda pública). */
  publicStoreEnabled: boolean;
  createdAt: string;
}

export interface ChecklistItemDto {
  key: string;
  label: string;
  done: boolean;
  /** true cuando el paso depende de un módulo aún no implementado. */
  pending?: boolean;
}

export interface MerchantCapabilitiesDto {
  status: MerchantStatus;
  canPublishListings: boolean;
  canReceivePayments: boolean;
  /** Aprobado y verificado: los compradores pueden comprarle. */
  canSell: boolean;
  verificationLevel: VerificationLevel;
  profileEditable: boolean;
  submitChecklist: ChecklistItemDto[];
  canSubmit: boolean;
}

export interface StatusEventDto {
  id: string;
  fromStatus: MerchantStatus | null;
  toStatus: MerchantStatus;
  reason: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface SellerDashboardDto {
  merchant: {
    id: string;
    name: string;
    slug: string;
    status: MerchantStatus;
    statusReason: string | null;
    verificationLevel: VerificationLevel;
    /** Aprobado y verificado: los compradores pueden comprarle. */
    canSell: boolean;
  };
  checklist: ChecklistItemDto[];
  /** Métricas comerciales: null = módulo aún no implementado (no se inventan cifras). */
  metrics: {
    paidOrders: number | null;
    activeListings: number | null;
    /** Ofertas activas o pausadas con existencias disponibles <= umbral (incluye 0). */
    criticalStock: number | null;
    pendingModeration: number;
    draftListings: number;
    /** Pedidos cobrados pendientes de preparar o despachar. */
    ordersToFulfill: number;
  };
  /** Ventas confirmadas de los últimos 30 días (cifras reales; el importe esperado es una ESTIMACIÓN, no saldo disponible). */
  sales: {
    periodDays: number;
    paidOrders: number;
    grossMinor: string;
    refundedMinor: string;
    /** Comisión de la plataforma devengada (neta de reversiones). */
    commissionMinor: string;
    /** Bruto − reembolsos − comisión, antes de costos del proveedor, impuestos y retenciones. */
    expectedNetMinor: string;
    daily: { date: string; orders: number; grossMinor: string }[];
  };
  /** Pendientes accionables del comercio. */
  tasks: {
    pendingPaymentOrders: number;
    paymentsConnected: boolean;
    invoicesAttention: number;
    invoicesOnHold: number;
    openReturns: number;
  };
  generatedAt: string;
}

export interface PublicMerchantDto {
  slug: string;
  name: string;
  description: string | null;
  type: MerchantType;
  verificationLevel: VerificationLevel;
  /** El comercio puede recibir pedidos. */
  acceptsOrders: boolean;
  /** WhatsApp para pedir (dígitos con código de país), o null si no tiene número válido. */
  whatsapp: string | null;
  approvedAt: string | null;
  /** Huella del logo (null = sin logo). Se usa para armar la URL con caché. */
  logoSha256: string | null;
  shippingPolicy: string | null;
  returnPolicy: string | null;
  businessHours: string | null;
}

export interface StoreSettingsDto {
  lowStockThreshold: number;
  /** WhatsApp propio del negocio (dígitos con código de país) o null. */
  whatsappNumber: string | null;
  /** Número que ve el público: el WhatsApp propio o, si no hay, el teléfono de contacto. */
  publicWhatsapp: string | null;
  /** Recojo en tienda: el comprador puede retirar sus pedidos en la dirección de la tienda. */
  pickupEnabled: boolean;
  pickupInstructions: string | null;
  /** false = modo interno: el negocio no aparece en la tienda pública. */
  publicStoreEnabled: boolean;
  /** Peso (g) que se asume por unidad cuando la variante no declara el suyo. */
  defaultItemWeightGrams: number;
  description: string | null;
  logoSha256: string | null;
  shippingPolicy: string | null;
  returnPolicy: string | null;
  businessHours: string | null;
  slug: string;
}

export interface SessionInfoDto {
  id: string;
  current: boolean;
  createdAt: string;
  lastUsedAt: string;
  userAgent: string | null;
  /** IP parcialmente enmascarada. */
  ip: string | null;
}

export interface TeamInvitationDto {
  id: string;
  email: string;
  role: 'MANAGER' | 'STAFF';
  expiresAt: string;
  createdAt: string;
}

export interface AdminMerchantRowDto {
  id: string;
  sellerKind: SellerKind;
  verificationLevel: VerificationLevel;
  identityDocStatus: IdentityDocStatus;
  name: string;
  slug: string;
  type: MerchantType;
  status: MerchantStatus;
  ownerName: string | null;
  ownerEmail: string | null;
  rucMasked: string | null;
  createdAt: string;
  submittedAt: string | null;
}

export interface AdminMerchantDetailDto extends AdminMerchantRowDto {
  description: string | null;
  statusReason: string | null;
  contactEmail: string;
  contactPhone: string;
  /** RUC completo solo con permiso merchants:read-sensitive; si no, null. */
  ruc: string | null;
  legalName: string | null;
  address: MerchantAddressDto | null;
  taxStatus: TaxProfileStatus | null;
  /** Documento completo solo con permiso merchants:read-sensitive; si no, solo enmascarado. */
  identityDoc: {
    type: IdentityDocType;
    number: string | null;
    numberMasked: string;
    status: IdentityDocStatus;
    reviewNote: string | null;
    /** Otros comercios que informaron el mismo documento (alerta de posible duplicado). */
    otherMerchantsWithSameDoc: number;
  } | null;
  members: { userId: string; name: string; email: string; role: MerchantRole; status: string }[];
  /** El titular ya definió su contraseña (false = falta que active su cuenta con el enlace). null si no hay titular. */
  ownerActivated: boolean | null;
  timeline: StatusEventDto[];
  availableActions: string[];
}

export interface AdminDashboardDto {
  alerts: { key: string; label: string; count: number; href: string }[];
  merchantsByStatus: Record<MerchantStatus, number>;
  totals: { merchants: number; thirdParty: number };
  catalog: {
    pendingProducts: number;
    pendingListings: number;
    activeListings: number;
    approvedProducts: number;
  };
  /** Métricas aún sin módulo: se informa explícitamente. */
  pendingMetrics: string[];
  generatedAt: string;
}

export interface AuditLogDto {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string;
  actorName: string | null;
  merchantId: string | null;
  requestId: string | null;
  metadata: unknown;
  createdAt: string;
}

/* ---------- Cambios sensibles de un comercio aprobado (RUC / titular) ---------- */

export const MERCHANT_CHANGE_KIND_LABELS = {
  TAX_PROFILE: 'Cambio de RUC o datos tributarios',
  OWNERSHIP: 'Cambio de titular',
} as const;
export type MerchantChangeKind = keyof typeof MERCHANT_CHANGE_KIND_LABELS;

export const MERCHANT_CHANGE_STATUS_LABELS = {
  PENDING: 'En revisión',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
  CANCELED: 'Cancelado',
} as const;
export type MerchantChangeStatus = keyof typeof MERCHANT_CHANGE_STATUS_LABELS;

export interface MerchantChangeDto {
  id: string;
  merchant: { id: string; name: string; slug: string };
  kind: MerchantChangeKind;
  status: MerchantChangeStatus;
  reason: string;
  requestedByName: string;
  /** Solo en TAX_PROFILE. El RUC completo se oculta al backoffice sin permiso de datos sensibles. */
  tax: {
    ruc: string | null;
    rucMasked: string;
    legalName: string;
    fiscalAddress: string;
    ubigeo: string;
    currentRucMasked: string | null;
  } | null;
  /** Solo en OWNERSHIP. */
  newOwner: { userId: string; name: string; email: string } | null;
  documents: { id: string; kind: string; kindLabel: string; filename: string }[];
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

/* ---------- Carga masiva de precio y stock (CSV) ---------- */

export interface BulkImportRowDto {
  /** Número de línea en el archivo (la 1 es el encabezado). */
  line: number;
  sku: string;
  status: 'OK' | 'UNCHANGED' | 'ERROR';
  error: string | null;
  price: { from: string; to: string } | null;
  stock: { from: number; to: number } | null;
}

export interface BulkImportResultDto {
  /** true = solo se validó; no se cambió nada. */
  dryRun: boolean;
  total: number;
  ok: number;
  unchanged: number;
  errors: number;
  rows: BulkImportRowDto[];
}

export interface BulkProductRowDto {
  line: number;
  product: string;
  sku: string;
  variant: string | null;
  /** Precio normalizado (p. ej. 19.90) o null si no era válido. */
  price: string | null;
  stock: number | null;
  status: 'OK' | 'ERROR';
  error: string | null;
}
export interface BulkProductsResultDto {
  /** true = solo se validó; no se creó nada. */
  dryRun: boolean;
  total: number;
  ok: number;
  errors: number;
  /** Productos que se crearán (o que se crearon). */
  products: number;
  rows: BulkProductRowDto[];
}

/* ---------- Documentos del comercio (evidencia de onboarding) ---------- */

export const SELLER_DOCUMENT_KINDS = {
  RUC_FICHA: 'Ficha RUC',
  DNI_REPRESENTANTE: 'DNI del representante',
  LICENCIA: 'Licencia o autorización',
  OTRO: 'Otro documento',
} as const;
export type SellerDocumentKind = keyof typeof SELLER_DOCUMENT_KINDS;
/** Documentos que la plataforma pide para revisar una solicitud (hoy ninguno es obligatorio). */
export const REQUIRED_DOCUMENT_KINDS: readonly SellerDocumentKind[] = [];
export const DOCUMENT_LIMITS = { maxBytes: 5 * 1024 * 1024, maxActive: 30 } as const;

export interface SellerDocumentDto {
  id: string;
  kind: SellerDocumentKind;
  filename: string;
  mime: string;
  sizeBytes: number;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface DocumentChecklistItemDto {
  kind: SellerDocumentKind;
  required: boolean;
  status: 'MISSING' | 'PENDING' | 'ACCEPTED' | 'REJECTED';
}

export interface SellerDocumentsDto {
  documents: SellerDocumentDto[];
  checklist: DocumentChecklistItemDto[];
}

export interface PanelNotificationDto {
  id: string;
  at: string;
  tone: 'ok' | 'warn' | 'err' | 'info';
  title: string;
  body: string;
  href: string;
}
export interface PanelNotificationsDto {
  items: PanelNotificationDto[];
  unreadCount: number;
  seenAt: string | null;
  /** Ofertas con stock crítico (estado actual, no un evento). */
  criticalStock: number;
}
