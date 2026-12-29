import type {
  CustomerDocumentType,
  CustomerDetailDto,
  SaleDetailDto,
  SaleListDto,
  PurchaseDetailDto,
  PurchaseDto,
  SupplierDto,
  SupplierListDto,
  CustomerDto,
  CustomerListDto,
  PublicInquiryResultDto,
  AddressDto,
  PanelNotificationsDto,
  SellerDocumentsDto,
  SessionInfoDto,
  StoreSettingsDto,
  TeamInvitationDto,
  AdminInvoiceDto,
  AdminShipmentRowDto,
  FiscalProviderStatusDto,
  InvoiceDto,
  IssuerDto,
  ReturnDto,
  ShipmentEventDto,
  AdminPaymentDetailDto,
  AdminPaymentRowDto,
  CommissionDto,
  CommissionRuleDto,
  CommissionSimulationDto,
  FakeChargeDto,
  LedgerJournalDto,
  PaymentConnectionDto,
  PaymentIntentDto,
  ReconciliationCaseDto,
  SellerPaymentRowDto,
  AdminCheckoutDetailDto,
  AdminCheckoutRowDto,
  AdminOrderDetailDto,
  AdminOrderRowDto,
  BuyerOrderRowDto,
  CartDto,
  CheckoutDto,
  QuoteDto,
  SellerOrderDetailDto,
  SellerOrderDto,
  SellerOrderRowDto,
  ShippingRateDto,
  AdminDashboardDto,
  AdminListingRowDto,
  AdminMerchantDetailDto,
  AdminMerchantRowDto,
  AdminProductDetailDto,
  AdminProductRowDto,
  AuditLogDto,
  BrandDto,
  BulkImportResultDto,
  BulkProductsResultDto,
  CategoryDto,
  CategoryNodeDto,
  InventoryMovementDto,
  InventoryRowDto,
  ListingDto,
  MeDto,
  MfaRecoveryCodesDto,
  MfaSetupDto,
  MfaStatusDto,
  MerchantChangeDto,
  MembershipDto,
  MerchantCapabilitiesDto,
  Paginated,
  PublicConfig,
  ProductDto,
  ProductSearchItemDto,
  PublicMerchantDto,
  PublicProductDetailDto,
  PublicProductListDto,
  PublicShippingDto,
  SellerDashboardDto,
  SellerKind,
  SellerMerchantDto,
  SessionAudience,
  StatusEventDto,
  WarehouseDto,
} from '@marketplace/contracts';
import { HttpClient, type ApiClientOptions } from './client';

export { ApiError, HttpClient } from './client';
export type { ApiClientOptions, ClientApp } from './client';

type Accepted = { status: 'accepted'; message?: string };

export interface CreateMerchantBody {
  name: string;
  slug: string;
  contactEmail: string;
  contactPhone: string;
  sellerKind?: SellerKind;
}
export interface UpdateMerchantBody {
  name?: string;
  sellerKind?: SellerKind;
  /** Último paso del asistente de alta (0-4). */
  onboardingStep?: number;
  description?: string | null;
  contactEmail?: string;
  contactPhone?: string;
  address?: { ubigeo: string; addressLine: string; reference: string | null };
  acceptTerms?: true;
}
export interface CommissionRuleBody {
  merchantId: string | null;
  categoryId: string | null;
  rateBps: number;
  fixedFeeMinor: string;
  priority: number;
  validFrom: string;
  validTo: string | null;
  isActive: boolean;
}
export interface BillingBody {
  docType: 'DNI' | 'RUC' | 'CE';
  docNumber: string;
  name: string;
}
export interface TaxProfileBody {
  ruc: string;
  legalName: string;
  fiscalAddress: string;
  ubigeo: string;
}
export interface TeamMemberDto {
  userId: string;
  name: string;
  email: string;
  role: string;
  status: string;
  permissions: string[];
}
export interface CreateProductBody {
  name: string;
  description: string;
  categoryId: string;
  brandId: string | null;
}
export interface UpdateProductBody {
  name?: string;
  description?: string;
  categoryId?: string;
  brandId?: string | null;
  version: number;
}
export interface CreateListingBody {
  variantId: string;
  sellerSku: string;
  priceMinor: string;
}
export interface UpdateListingBody {
  sellerSku?: string;
  priceMinor?: string;
  version: number;
}
export interface WarehouseBody {
  name: string;
  ubigeo: string;
  addressLine: string;
}
export interface CustomerBody {
  name: string;
  phone?: string | null;
  email?: string | null;
  /** Vacío = sin documento. */
  documentType?: CustomerDocumentType | '' | null;
  documentNumber?: string | null;
  notes?: string | null;
}
export interface SupplierBody {
  name: string;
  taxId?: string | null;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
}
export interface PurchaseBody {
  supplierId?: string | null;
  reference?: string | null;
  /** AAAA-MM-DD */
  purchasedOn: string;
  notes?: string | null;
  items: { listingId: string; warehouseId: string; quantity: number; unitCostMinor: string }[];
}
export interface SaleBody {
  customerId?: string | null;
  /** AAAA-MM-DD */
  soldOn: string;
  paymentMethod: 'CASH' | 'YAPE' | 'PLIN' | 'TRANSFER' | 'CARD' | 'OTHER';
  discountMinor?: string;
  notes?: string | null;
  items: { listingId: string; warehouseId: string; quantity: number; unitPriceMinor: string }[];
}
export interface AdjustStockBody {
  listingId: string;
  warehouseId: string;
  type: 'RECEIPT' | 'ADJUSTMENT';
  quantity: number;
  reason?: string;
}
export interface TransferStockBody {
  listingId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantity: number;
  reason?: string;
}
export interface CategoryBody {
  name: string;
  slug: string;
  parentId?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}
export interface BrandBody {
  name: string;
  slug: string;
  isActive?: boolean;
}
export interface AddressBody {
  recipientName: string;
  phone: string;
  ubigeo: string;
  addressLine: string;
  reference?: string | null;
  isDefault?: boolean;
}
export interface ShippingRateBody {
  department: string;
  priceMinor: string;
  freeOverMinor?: string | null;
  /** Peso (g) que cubre el precio base; null = tarifa plana. */
  baseWeightGrams?: number | null;
  extraPerKgMinor?: string;
  maxWeightGrams?: number | null;
  isActive?: boolean;
}
export type ProductModerationEndpoint = 'approve' | 'reject' | 'archive';
export type ListingModerationEndpoint = 'approve' | 'reject' | 'pause' | 'resume';
export type PublicProductsQueryParams = {
  page?: number;
  pageSize?: number;
  q?: string;
  category?: string;
  brand?: string;
  merchant?: string;
  minPrice?: number | string;
  maxPrice?: number | string;
  sort?: string;
};

export type AdminMerchantAction =
  'approve' | 'request-changes' | 'reject' | 'suspend' | 'reactivate';

/** Cliente tipado de la API. Un contrato escrito a mano hasta generar el cliente desde OpenAPI (pendiente). */
export function createApiClient(options: ApiClientOptions) {
  const http = new HttpClient(options);
  return {
    public: {
      config: () => http.request<PublicConfig>('GET', '/public/config'),
      merchants: () => http.request<PublicMerchantDto[]>('GET', '/merchants/public'),
      merchant: (slug: string) =>
        http.request<PublicMerchantDto>('GET', `/merchants/${encodeURIComponent(slug)}/public`),
      categories: (counts = true) =>
        http.request<CategoryNodeDto[]>('GET', '/public/categories', {
          query: { counts: String(counts) },
        }),
      brands: () => http.request<BrandDto[]>('GET', '/public/brands'),
      products: (query: PublicProductsQueryParams = {}) =>
        http.request<PublicProductListDto>('GET', '/public/products', { query }),
      product: (slug: string) =>
        http.request<PublicProductDetailDto>('GET', `/public/products/${encodeURIComponent(slug)}`),
      /** Deja nombre y teléfono antes de escribir al negocio por WhatsApp (el negocio lo ve en sus clientes). */
      inquire: (slug: string, body: { name: string; phone: string; productSlug?: string }) =>
        http.request<PublicInquiryResultDto>(
          'POST',
          `/merchants/${encodeURIComponent(slug)}/inquiries`,
          { body },
        ),
      merchantShipping: (slug: string) =>
        http.request<PublicShippingDto>('GET', `/merchants/${encodeURIComponent(slug)}/shipping`),
    },
    buyer: {
      addresses: () => http.request<AddressDto[]>('GET', '/me/addresses'),
      createAddress: (body: AddressBody) =>
        http.request<AddressDto>('POST', '/me/addresses', { body }),
      updateAddress: (id: string, body: Partial<AddressBody>) =>
        http.request<AddressDto>('PATCH', `/me/addresses/${id}`, { body }),
      deleteAddress: (id: string) => http.request<void>('DELETE', `/me/addresses/${id}`),
      cart: () => http.request<CartDto>('GET', '/cart'),
      cartSummary: () => http.request<{ itemCount: number }>('GET', '/cart/summary'),
      addToCart: (listingId: string, quantity = 1) =>
        http.request<CartDto>('POST', '/cart/items', { body: { listingId, quantity } }),
      setCartQuantity: (itemId: string, quantity: number) =>
        http.request<CartDto>('PATCH', `/cart/items/${itemId}`, { body: { quantity } }),
      removeFromCart: (itemId: string) => http.request<CartDto>('DELETE', `/cart/items/${itemId}`),
      quote: (addressId: string, billing?: BillingBody, pickup: string[] = []) =>
        http.request<QuoteDto>('POST', '/checkouts/quote', {
          body: { addressId, ...(billing ? { billing } : {}), pickup },
        }),
      createCheckout: (
        body: {
          addressId: string;
          expectedTotalMinor?: string;
          billing?: BillingBody;
          /** Comercios donde el comprador prefiere retirar en tienda. */
          pickup?: string[];
        },
        idempotencyKey: string,
      ) => http.request<CheckoutDto>('POST', '/checkouts', { body, idempotencyKey }),
      checkout: (id: string) => http.request<CheckoutDto>('GET', `/checkouts/${id}`),
      cancelCheckout: (id: string) =>
        http.request<CheckoutDto>('POST', `/checkouts/${id}/cancel`, { body: {} }),
      orders: (query: { page?: number; pageSize?: number; status?: string } = {}) =>
        http.request<Paginated<BuyerOrderRowDto>>('GET', '/orders', { query }),
      order: (id: string) => http.request<SellerOrderDto>('GET', `/orders/${id}`),
      invoices: (orderId: string) =>
        http.request<InvoiceDto[]>('GET', `/orders/${orderId}/invoices`),
      tracking: (orderId: string) =>
        http.request<ShipmentEventDto[]>('GET', `/orders/${orderId}/tracking`),
      requestReturn: (
        orderId: string,
        body: {
          reason: string;
          note: string | null;
          items: { orderItemId: string; quantity: number }[];
        },
      ) => http.request<ReturnDto>('POST', `/orders/${orderId}/returns`, { body }),
      returns: (query: { page?: number; pageSize?: number } = {}) =>
        http.request<Paginated<ReturnDto>>('GET', '/returns', { query }),
      cancelReturn: (id: string) =>
        http.request<ReturnDto>('POST', `/returns/${id}/cancel`, { body: {} }),
      /** Inicia (o reanuda) el cobro de UN pedido. */
      startPayment: (orderId: string) =>
        http.request<PaymentIntentDto>('POST', `/orders/${orderId}/pay`, { body: {} }),
      payment: (id: string) => http.request<PaymentIntentDto>('GET', `/payments/${id}`),
      /** Pasarela de PRUEBA (solo proveedor simulado; 404 en otro caso). */
      fakeCharge: (id: string) => http.request<FakeChargeDto>('GET', `/payments/${id}/fake`),
      fakeResolve: (id: string, outcome: 'approve' | 'reject' | 'pending') =>
        http.request<{ result: string; intent: PaymentIntentDto }>(
          'POST',
          `/payments/${id}/fake/resolve`,
          {
            body: { outcome },
          },
        ),
    },
    account: {
      changePassword: (currentPassword: string, newPassword: string) =>
        http.request<void>('POST', '/account/password', { body: { currentPassword, newPassword } }),
      sessions: () => http.request<SessionInfoDto[]>('GET', '/account/sessions'),
      revokeSession: (id: string) => http.request<void>('DELETE', `/account/sessions/${id}`),
      revokeOtherSessions: () =>
        http.request<{ revoked: number }>('POST', '/account/sessions/revoke-others', { body: {} }),
    },
    auth: {
      register: (body: {
        email: string;
        password: string;
        displayName: string;
        audience: Exclude<SessionAudience, 'ADMIN'>;
      }) => http.request<Accepted>('POST', '/auth/register', { body }),
      login: (body: { email: string; password: string; audience: SessionAudience }) =>
        http.request<MeDto>('POST', '/auth/login', { body }),
      logout: () => http.request<void>('POST', '/auth/logout', { body: {} }),
      forgot: (body: { email: string; audience: SessionAudience }) =>
        http.request<Accepted>('POST', '/auth/password/forgot', { body }),
      reset: (body: { token: string; password: string }) =>
        http.request<void>('POST', '/auth/password/reset', { body }),
      setupPreview: (token: string) =>
        http.request<{ displayName: string; email: string; businesses: string[] }>(
          'POST',
          '/auth/account/setup/preview',
          { body: { token } },
        ),
      setupAccount: (body: { token: string; password: string; acceptTerms: true }) =>
        http.request<{ ok: true }>('POST', '/auth/account/setup', { body }),
      verifyEmail: (token: string) =>
        http.request<void>('POST', '/auth/email/verify', { body: { token } }),
      mfa: {
        status: () => http.request<MfaStatusDto>('GET', '/auth/mfa'),
        setup: () => http.request<MfaSetupDto>('POST', '/auth/mfa/setup', { body: {} }),
        enable: (code: string) =>
          http.request<MfaRecoveryCodesDto>('POST', '/auth/mfa/enable', { body: { code } }),
        verify: (body: { code?: string; recoveryCode?: string }) =>
          http.request<MfaStatusDto & { recoveryCodeUsed: boolean }>('POST', '/auth/mfa/verify', {
            body,
          }),
        regenerateCodes: (code: string) =>
          http.request<MfaRecoveryCodesDto>('POST', '/auth/mfa/recovery-codes', {
            body: { code },
          }),
        disable: (body: { password: string; code: string }) =>
          http.request<void>('POST', '/auth/mfa/disable', { body }),
      },
      resendVerification: (audience: Exclude<SessionAudience, 'ADMIN'>) =>
        http.request<Accepted>('POST', '/auth/email/resend', { body: { audience } }),
    },
    me: {
      get: () => http.request<MeDto>('GET', '/me'),
      update: (body: { displayName?: string; phone?: string | null }) =>
        http.request<MeDto>('PATCH', '/me', { body }),
    },
    seller: {
      merchants: () => http.request<MembershipDto[]>('GET', '/seller/merchants'),
      createMerchant: (body: CreateMerchantBody, idempotencyKey: string) =>
        http.request<SellerMerchantDto>('POST', '/seller/merchants', { body, idempotencyKey }),
      selectMerchant: (merchantId: string) =>
        http.request<void>('POST', '/seller/merchants/select', { body: { merchantId } }),
      current: () => http.request<SellerMerchantDto>('GET', '/seller/merchants/current'),
      updateCurrent: (body: UpdateMerchantBody) =>
        http.request<SellerMerchantDto>('PATCH', '/seller/merchants/current', { body }),
      putIdentity: (body: { type: 'DNI' | 'CE' | 'RUC'; number: string }) =>
        http.request<SellerMerchantDto>('PUT', '/seller/merchants/current/identity', { body }),
      removeIdentity: () =>
        http.request<SellerMerchantDto>('DELETE', '/seller/merchants/current/identity'),
      putTaxProfile: (body: TaxProfileBody) =>
        http.request<SellerMerchantDto>('PUT', '/seller/merchants/current/tax-profile', { body }),
      submit: () =>
        http.request<SellerMerchantDto>('POST', '/seller/merchants/current/submit', { body: {} }),
      capabilities: () =>
        http.request<MerchantCapabilitiesDto>('GET', '/seller/merchants/current/capabilities'),
      timeline: () => http.request<StatusEventDto[]>('GET', '/seller/merchants/current/timeline'),
      dashboard: () => http.request<SellerDashboardDto>('GET', '/seller/dashboard'),
      team: () =>
        http.request<{ members: TeamMemberDto[]; invitations: TeamInvitationDto[] }>(
          'GET',
          '/seller/settings/team',
        ),
      inviteMember: (body: { email: string; role: 'MANAGER' | 'STAFF' }) =>
        http.request<TeamInvitationDto>('POST', '/seller/settings/team/invitations', { body }),
      revokeInvitation: (id: string) =>
        http.request<void>('DELETE', `/seller/settings/team/invitations/${id}`),
      changeMemberRole: (userId: string, role: 'MANAGER' | 'STAFF') =>
        http.request<void>('PATCH', `/seller/settings/team/${userId}`, { body: { role } }),
      removeMember: (userId: string) =>
        http.request<void>('DELETE', `/seller/settings/team/${userId}`),
      acceptInvitation: (token: string) =>
        http.request<{ merchantId: string }>('POST', '/seller/invitations/accept', {
          body: { token },
        }),
      store: () => http.request<StoreSettingsDto>('GET', '/seller/store'),
      updateStore: (body: {
        description?: string | null;
        shippingPolicy?: string | null;
        returnPolicy?: string | null;
        businessHours?: string | null;
        lowStockThreshold?: number;
        whatsappNumber?: string | null;
        pickupEnabled?: boolean;
        publicStoreEnabled?: boolean;
        pickupInstructions?: string | null;
        defaultItemWeightGrams?: number;
      }) => http.request<StoreSettingsDto>('PATCH', '/seller/store', { body }),
      setLogo: (file: File) => {
        const formData = new FormData();
        formData.set('file', file);
        return http.request<StoreSettingsDto>('PUT', '/seller/store/logo', { formData });
      },
      removeLogo: () => http.request<StoreSettingsDto>('DELETE', '/seller/store/logo'),
      orders: (
        query: {
          page?: number;
          pageSize?: number;
          status?: string;
          q?: string;
          from?: string;
          to?: string;
        } = {},
      ) => http.request<Paginated<SellerOrderRowDto>>('GET', '/seller/orders', { query }),
      merchantChanges: () => http.request<MerchantChangeDto[]>('GET', '/seller/merchant-changes'),
      requestTaxChange: (body: {
        ruc: string;
        legalName: string;
        fiscalAddress: string;
        ubigeo: string;
        reason: string;
        documentIds?: string[];
        password?: string;
      }) =>
        http.request<MerchantChangeDto>('POST', '/seller/merchant-changes/tax-profile', { body }),
      requestOwnershipChange: (body: {
        newOwnerUserId: string;
        reason: string;
        documentIds?: string[];
        password?: string;
      }) => http.request<MerchantChangeDto>('POST', '/seller/merchant-changes/ownership', { body }),
      cancelMerchantChange: (id: string) =>
        http.request<MerchantChangeDto[]>('POST', `/seller/merchant-changes/${id}/cancel`, {
          body: {},
        }),
      documents: () => http.request<SellerDocumentsDto>('GET', '/seller/documents'),
      notifications: () => http.request<PanelNotificationsDto>('GET', '/seller/notifications'),
      markNotificationsSeen: () =>
        http.request<void>('POST', '/seller/notifications/seen', { body: {} }),
      duplicateProduct: (id: string) =>
        http.request<ProductDto>('POST', `/seller/products/${id}/duplicate`, { body: {} }),
      order: (id: string) => http.request<SellerOrderDetailDto>('GET', `/seller/orders/${id}`),
      prepareOrder: (id: string) =>
        http.request<SellerOrderDetailDto>('POST', `/seller/orders/${id}/prepare`, { body: {} }),
      shipOrder: (id: string, body: { carrier?: string; trackingCode?: string | null }) =>
        http.request<SellerOrderDetailDto>('POST', `/seller/orders/${id}/ship`, { body }),
      deliverOrder: (id: string) =>
        http.request<SellerOrderDetailDto>('POST', `/seller/orders/${id}/deliver`, { body: {} }),
      shippingRates: () => http.request<ShippingRateDto[]>('GET', '/seller/shipping-rates'),
      saveShippingRate: (body: ShippingRateBody) =>
        http.request<ShippingRateDto>('PUT', '/seller/shipping-rates', { body }),
      deleteShippingRate: (id: string) =>
        http.request<void>('DELETE', `/seller/shipping-rates/${id}`),
      searchProducts: (q: string) =>
        http.request<ProductSearchItemDto[]>('GET', '/seller/catalog/search', { query: { q } }),
      products: (query: { page?: number; pageSize?: number; status?: string; q?: string } = {}) =>
        http.request<Paginated<ProductDto>>('GET', '/seller/products', { query }),
      product: (id: string) => http.request<ProductDto>('GET', `/seller/products/${id}`),
      createProduct: (body: CreateProductBody, idempotencyKey: string) =>
        http.request<ProductDto>('POST', '/seller/products', { body, idempotencyKey }),
      updateProduct: (id: string, body: UpdateProductBody) =>
        http.request<ProductDto>('PATCH', `/seller/products/${id}`, { body }),
      submitProduct: (id: string) =>
        http.request<ProductDto>('POST', `/seller/products/${id}/submit`, { body: {} }),
      archiveProduct: (id: string) =>
        http.request<ProductDto>('POST', `/seller/products/${id}/archive`, { body: {} }),
      deleteProduct: (id: string) => http.request<void>('DELETE', `/seller/products/${id}`),
      addVariant: (
        id: string,
        body: {
          attributes: Record<string, string>;
          gtin?: string | null;
          weightGrams?: number | null;
          lengthCm?: number | null;
          widthCm?: number | null;
          heightCm?: number | null;
        },
      ) => http.request<ProductDto>('POST', `/seller/products/${id}/variants`, { body }),
      updateVariant: (
        id: string,
        variantId: string,
        body: {
          gtin?: string | null;
          isActive?: boolean;
          weightGrams?: number | null;
          lengthCm?: number | null;
          widthCm?: number | null;
          heightCm?: number | null;
        },
      ) =>
        http.request<ProductDto>('PATCH', `/seller/products/${id}/variants/${variantId}`, { body }),
      deleteVariant: (id: string, variantId: string) =>
        http.request<ProductDto>('DELETE', `/seller/products/${id}/variants/${variantId}`),
      uploadImage: (id: string, file: File) => {
        const formData = new FormData();
        formData.set('file', file);
        return http.request<ProductDto>('POST', `/seller/products/${id}/media`, { formData });
      },
      deleteImage: (id: string, mediaId: string) =>
        http.request<ProductDto>('DELETE', `/seller/products/${id}/media/${mediaId}`),
      updateImage: (
        id: string,
        mediaId: string,
        body: { altText?: string | null; variantId?: string | null },
      ) => http.request<ProductDto>('PATCH', `/seller/products/${id}/media/${mediaId}`, { body }),
      reorderImages: (id: string, ids: string[]) =>
        http.request<ProductDto>('PUT', `/seller/products/${id}/media/order`, { body: { ids } }),
      listings: (query: { page?: number; pageSize?: number; status?: string; q?: string } = {}) =>
        http.request<Paginated<ListingDto>>('GET', '/seller/listings', { query }),
      listing: (id: string) => http.request<ListingDto>('GET', `/seller/listings/${id}`),
      createListing: (body: CreateListingBody, idempotencyKey: string) =>
        http.request<ListingDto>('POST', '/seller/listings', { body, idempotencyKey }),
      updateListing: (id: string, body: UpdateListingBody) =>
        http.request<ListingDto>('PATCH', `/seller/listings/${id}`, { body }),
      listingAction: (id: string, action: 'submit' | 'pause' | 'resume') =>
        http.request<ListingDto>('POST', `/seller/listings/${id}/${action}`, { body: {} }),
      bulkImportProducts: (body: { csv: string; dryRun: boolean; warehouseId?: string }) =>
        http.request<BulkProductsResultDto>('POST', '/seller/bulk/products', { body }),
      bulkImport: (body: { csv: string; dryRun: boolean; warehouseId?: string }) =>
        http.request<BulkImportResultDto>('POST', '/seller/listings/bulk-import', { body }),
      customers: (
        query: {
          page?: number;
          pageSize?: number;
          q?: string;
          source?: string;
          archived?: string;
        } = {},
      ) => http.request<CustomerListDto>('GET', '/seller/customers', { query }),
      customer: (id: string) =>
        http.request<CustomerDetailDto>('GET', `/seller/customers/${encodeURIComponent(id)}`),
      createCustomer: (body: CustomerBody) =>
        http.request<CustomerDto>('POST', '/seller/customers', { body }),
      updateCustomer: (id: string, body: Partial<CustomerBody> & { archived?: boolean }) =>
        http.request<CustomerDto>('PATCH', `/seller/customers/${encodeURIComponent(id)}`, { body }),
      suppliers: (
        query: { page?: number; pageSize?: number; q?: string; archived?: string } = {},
      ) => http.request<SupplierListDto>('GET', '/seller/suppliers', { query }),
      createSupplier: (body: SupplierBody) =>
        http.request<SupplierDto>('POST', '/seller/suppliers', { body }),
      updateSupplier: (id: string, body: Partial<SupplierBody> & { archived?: boolean }) =>
        http.request<SupplierDto>('PATCH', `/seller/suppliers/${encodeURIComponent(id)}`, { body }),
      purchases: (
        query: { page?: number; pageSize?: number; supplierId?: string; status?: string } = {},
      ) => http.request<Paginated<PurchaseDto>>('GET', '/seller/purchases', { query }),
      purchase: (id: string) =>
        http.request<PurchaseDetailDto>('GET', `/seller/purchases/${encodeURIComponent(id)}`),
      createPurchase: (body: PurchaseBody, idempotencyKey: string) =>
        http.request<PurchaseDetailDto>('POST', '/seller/purchases', { body, idempotencyKey }),
      cancelPurchase: (id: string, reason: string) =>
        http.request<PurchaseDetailDto>(
          'POST',
          `/seller/purchases/${encodeURIComponent(id)}/cancel`,
          { body: { reason } },
        ),
      sales: (
        query: {
          page?: number;
          pageSize?: number;
          status?: string;
          method?: string;
          customerId?: string;
          from?: string;
          to?: string;
        } = {},
      ) => http.request<SaleListDto>('GET', '/seller/sales', { query }),
      sale: (id: string) =>
        http.request<SaleDetailDto>('GET', `/seller/sales/${encodeURIComponent(id)}`),
      createSale: (body: SaleBody, idempotencyKey: string) =>
        http.request<SaleDetailDto>('POST', '/seller/sales', { body, idempotencyKey }),
      cancelSale: (id: string, reason: string) =>
        http.request<SaleDetailDto>('POST', `/seller/sales/${encodeURIComponent(id)}/cancel`, {
          body: { reason },
        }),
      warehouses: () => http.request<WarehouseDto[]>('GET', '/seller/warehouses'),
      createWarehouse: (body: WarehouseBody) =>
        http.request<WarehouseDto>('POST', '/seller/warehouses', { body }),
      updateWarehouse: (id: string, body: Partial<WarehouseBody> & { isActive?: boolean }) =>
        http.request<WarehouseDto>('PATCH', `/seller/warehouses/${id}`, { body }),
      inventory: (
        query: {
          page?: number;
          pageSize?: number;
          q?: string;
          warehouseId?: string;
          lowStock?: string;
        } = {},
      ) => http.request<Paginated<InventoryRowDto>>('GET', '/seller/inventory', { query }),
      movements: (
        query: { page?: number; pageSize?: number; listingId?: string; warehouseId?: string } = {},
      ) =>
        http.request<Paginated<InventoryMovementDto>>('GET', '/seller/inventory/movements', {
          query,
        }),
      adjustStock: (body: AdjustStockBody, idempotencyKey: string) =>
        http.request<InventoryRowDto>('POST', '/seller/inventory/adjust', { body, idempotencyKey }),
      transferStock: (body: TransferStockBody, idempotencyKey: string) =>
        http.request<{ from: InventoryRowDto; to: InventoryRowDto }>(
          'POST',
          '/seller/inventory/transfer',
          { body, idempotencyKey },
        ),
      invoices: (query: { page?: number; pageSize?: number; status?: string } = {}) =>
        http.request<Paginated<InvoiceDto>>('GET', '/seller/billing/invoices', { query }),
      issuer: () =>
        http.request<{ issuers: IssuerDto[]; provider: FiscalProviderStatusDto }>(
          'GET',
          '/seller/billing/issuer',
        ),
      sellerTracking: (orderId: string) =>
        http.request<ShipmentEventDto[]>('GET', `/seller/orders/${orderId}/tracking`),
      addTrackingEvent: (orderId: string, body: { status: string; message: string | null }) =>
        http.request<ShipmentEventDto[]>('POST', `/seller/orders/${orderId}/tracking-events`, {
          body,
        }),
      sellerReturns: (query: { page?: number; pageSize?: number; status?: string } = {}) =>
        http.request<Paginated<ReturnDto>>('GET', '/seller/returns', { query }),
      approveReturn: (id: string, note: string | null) =>
        http.request<ReturnDto>('POST', `/seller/returns/${id}/approve`, { body: { note } }),
      rejectReturn: (id: string, note: string) =>
        http.request<ReturnDto>('POST', `/seller/returns/${id}/reject`, { body: { note } }),
      receiveReturn: (
        id: string,
        body: { note: string | null; items: { orderItemId: string; restock: boolean }[] },
      ) => http.request<ReturnDto>('POST', `/seller/returns/${id}/receive`, { body }),
      payments: (query: { page?: number; pageSize?: number } = {}) =>
        http.request<Paginated<SellerPaymentRowDto>>('GET', '/seller/payments', { query }),
      paymentConnection: () =>
        http.request<PaymentConnectionDto>('GET', '/seller/payments/connection'),
      connectPayments: () =>
        http.request<PaymentConnectionDto>('POST', '/seller/payments/connect', { body: {} }),
      disconnectPayments: () =>
        http.request<PaymentConnectionDto>('DELETE', '/seller/payments/connection'),
      commissions: (query: { page?: number; pageSize?: number } = {}) =>
        http.request<Paginated<CommissionDto>>('GET', '/seller/commissions', { query }),
    },
    admin: {
      dashboard: () => http.request<AdminDashboardDto>('GET', '/admin/dashboard'),
      merchants: (query: {
        page?: number;
        pageSize?: number;
        status?: string;
        type?: string;
        verification?: string;
        payments?: string;
        from?: string;
        to?: string;
        q?: string;
      }) => http.request<Paginated<AdminMerchantRowDto>>('GET', '/admin/merchants', { query }),
      reviewIdentity: (id: string, decision: 'VERIFIED' | 'REJECTED', reason?: string) =>
        http.request<{ verificationLevel: string; identityDocStatus: string }>(
          'POST',
          `/admin/merchants/${id}/identity`,
          { body: reason ? { decision, reason } : { decision } },
        ),
      createBusiness: (body: {
        name: string;
        slug?: string;
        ownerName: string;
        ownerEmail: string;
        contactPhone: string;
        whatsappNumber?: string;
        sellerKind?: 'INDIVIDUAL' | 'BUSINESS' | 'ONLINE_STORE';
      }) =>
        http.request<{
          merchantId: string;
          name: string;
          slug: string;
          ownerEmail: string;
          ownerHadAccount: boolean;
          setupUrl: string | null;
        }>('POST', '/admin/merchants', { body }),
      sendSetupLink: (id: string, sendEmail: boolean) =>
        http.request<{ setupUrl: string }>('POST', `/admin/merchants/${id}/setup-link`, {
          body: { sendEmail },
        }),
      applications: (query: { page?: number; pageSize?: number }) =>
        http.request<Paginated<AdminMerchantRowDto>>('GET', '/admin/merchants/applications', {
          query,
        }),
      merchant: (id: string) =>
        http.request<AdminMerchantDetailDto>('GET', `/admin/merchants/${id}`),
      merchantChanges: (
        query: { page?: number; pageSize?: number; status?: string; kind?: string } = {},
      ) => http.request<Paginated<MerchantChangeDto>>('GET', '/admin/merchant-changes', { query }),
      approveMerchantChange: (id: string, note?: string) =>
        http.request<MerchantChangeDto>('POST', `/admin/merchant-changes/${id}/approve`, {
          body: note ? { note } : {},
        }),
      rejectMerchantChange: (id: string, note: string) =>
        http.request<MerchantChangeDto>('POST', `/admin/merchant-changes/${id}/reject`, {
          body: { note },
        }),
      merchantDocuments: (id: string) =>
        http.request<SellerDocumentsDto>('GET', `/admin/merchants/${id}/documents`),
      acceptDocument: (id: string, note: string | null) =>
        http.request<SellerDocumentsDto>('POST', `/admin/documents/${id}/accept`, {
          body: { note },
        }),
      rejectDocument: (id: string, note: string) =>
        http.request<SellerDocumentsDto>('POST', `/admin/documents/${id}/reject`, {
          body: { note },
        }),
      merchantTeam: (id: string) =>
        http.request<{ members: TeamMemberDto[]; invitations: TeamInvitationDto[] }>(
          'GET',
          `/admin/merchants/${id}/team`,
        ),
      inviteToMerchant: (id: string, body: { email: string; role: 'MANAGER' | 'STAFF' }) =>
        http.request<TeamInvitationDto>('POST', `/admin/merchants/${id}/team/invitations`, {
          body,
        }),
      revokeMerchantInvitation: (id: string, invitationId: string) =>
        http.request<void>('DELETE', `/admin/merchants/${id}/team/invitations/${invitationId}`),
      removeMerchantMember: (id: string, userId: string) =>
        http.request<void>('DELETE', `/admin/merchants/${id}/team/${userId}`),
      merchantAction: (id: string, action: AdminMerchantAction, reason?: string) =>
        http.request<AdminMerchantDetailDto>('POST', `/admin/merchants/${id}/${action}`, {
          body: reason ? { reason } : {},
        }),
      orders: (
        query: {
          page?: number;
          pageSize?: number;
          status?: string;
          merchantId?: string;
          q?: string;
          delayed?: string;
          refunded?: string;
          partial?: string;
          minTotal?: string;
          maxTotal?: string;
          from?: string;
          to?: string;
        } = {},
      ) => http.request<Paginated<AdminOrderRowDto>>('GET', '/admin/orders', { query }),
      order: (id: string) => http.request<AdminOrderDetailDto>('GET', `/admin/orders/${id}`),
      checkouts: (query: { page?: number; pageSize?: number; status?: string; q?: string } = {}) =>
        http.request<Paginated<AdminCheckoutRowDto>>('GET', '/admin/checkouts', { query }),
      checkout: (id: string) =>
        http.request<AdminCheckoutDetailDto>('GET', `/admin/checkouts/${id}`),
      catalogProducts: (
        query: {
          page?: number;
          pageSize?: number;
          status?: string;
          q?: string;
          categoryId?: string;
        } = {},
      ) => http.request<Paginated<AdminProductRowDto>>('GET', '/admin/catalog/products', { query }),
      catalogProduct: (id: string) =>
        http.request<AdminProductDetailDto>('GET', `/admin/catalog/products/${id}`),
      moderateProduct: (id: string, action: ProductModerationEndpoint, reason?: string) =>
        http.request<AdminProductDetailDto>('POST', `/admin/catalog/products/${id}/${action}`, {
          body: reason ? { reason } : {},
        }),
      catalogListings: (
        query: {
          page?: number;
          pageSize?: number;
          status?: string;
          q?: string;
          merchantId?: string;
        } = {},
      ) => http.request<Paginated<AdminListingRowDto>>('GET', '/admin/catalog/listings', { query }),
      moderateListing: (id: string, action: ListingModerationEndpoint, reason?: string) =>
        http.request<AdminListingRowDto>('POST', `/admin/catalog/listings/${id}/${action}`, {
          body: reason ? { reason } : {},
        }),
      categories: () => http.request<CategoryNodeDto[]>('GET', '/admin/catalog/categories'),
      createCategory: (body: CategoryBody) =>
        http.request<CategoryDto>('POST', '/admin/catalog/categories', { body }),
      updateCategory: (id: string, body: Partial<CategoryBody>) =>
        http.request<CategoryDto>('PATCH', `/admin/catalog/categories/${id}`, { body }),
      deleteCategory: (id: string) =>
        http.request<void>('DELETE', `/admin/catalog/categories/${id}`),
      brands: () => http.request<BrandDto[]>('GET', '/admin/catalog/brands'),
      createBrand: (body: BrandBody) =>
        http.request<BrandDto>('POST', '/admin/catalog/brands', { body }),
      updateBrand: (id: string, body: Partial<BrandBody>) =>
        http.request<BrandDto>('PATCH', `/admin/catalog/brands/${id}`, { body }),
      deleteBrand: (id: string) => http.request<void>('DELETE', `/admin/catalog/brands/${id}`),
      invoices: (
        query: {
          page?: number;
          pageSize?: number;
          status?: string;
          type?: string;
          q?: string;
        } = {},
      ) => http.request<Paginated<AdminInvoiceDto>>('GET', '/admin/billing/invoices', { query }),
      invoice: (id: string) =>
        http.request<AdminInvoiceDto>('GET', `/admin/billing/invoices/${id}`),
      retryInvoice: (id: string) =>
        http.request<AdminInvoiceDto>('POST', `/admin/billing/invoices/${id}/retry`, { body: {} }),
      issuers: (query: { page?: number; pageSize?: number } = {}) =>
        http.request<Paginated<IssuerDto>>('GET', '/admin/billing/issuers', { query }),
      verifyIssuer: (id: string) =>
        http.request<IssuerDto>('POST', `/admin/billing/issuers/${id}/verify`, { body: {} }),
      rejectIssuer: (id: string, reason: string) =>
        http.request<IssuerDto>('POST', `/admin/billing/issuers/${id}/reject`, {
          body: { reason },
        }),
      fiscalProvider: () =>
        http.request<FiscalProviderStatusDto>('GET', '/admin/billing/providers'),
      shipments: (
        query: {
          page?: number;
          pageSize?: number;
          status?: string;
          delayed?: 'true';
          noTracking?: 'true';
          carrier?: string;
        } = {},
      ) => http.request<Paginated<AdminShipmentRowDto>>('GET', '/admin/shipments', { query }),
      returns: (query: { page?: number; pageSize?: number; status?: string } = {}) =>
        http.request<Paginated<ReturnDto>>('GET', '/admin/returns', { query }),
      approveReturn: (id: string, note: string | null) =>
        http.request<ReturnDto>('POST', `/admin/returns/${id}/approve`, { body: { note } }),
      rejectReturn: (id: string, note: string) =>
        http.request<ReturnDto>('POST', `/admin/returns/${id}/reject`, { body: { note } }),
      payments: (query: { page?: number; pageSize?: number; status?: string; q?: string } = {}) =>
        http.request<Paginated<AdminPaymentRowDto>>('GET', '/admin/payments', { query }),
      payment: (id: string) => http.request<AdminPaymentDetailDto>('GET', `/admin/payments/${id}`),
      refreshPayment: (id: string) =>
        http.request<AdminPaymentDetailDto>('POST', `/admin/payments/${id}/refresh`, { body: {} }),
      refundPayment: (
        id: string,
        body: { amountMinor?: string; reason: string; returnId?: string },
        idempotencyKey: string,
      ) =>
        http.request<AdminPaymentDetailDto>('POST', `/admin/payments/${id}/refunds`, {
          body,
          idempotencyKey,
        }),
      reconciliationCases: (
        query: { page?: number; pageSize?: number; status?: 'OPEN' | 'RESOLVED' } = {},
      ) =>
        http.request<Paginated<ReconciliationCaseDto>>('GET', '/admin/payments/reconciliation', {
          query,
        }),
      resolveCase: (id: string, resolution: string) =>
        http.request<ReconciliationCaseDto>(
          'POST',
          `/admin/payments/reconciliation/${id}/resolve`,
          {
            body: { resolution },
          },
        ),
      commissionRules: () => http.request<CommissionRuleDto[]>('GET', '/admin/commissions/rules'),
      createCommissionRule: (
        body: Partial<CommissionRuleBody> & { rateBps: number; validFrom: string },
      ) => http.request<CommissionRuleDto>('POST', '/admin/commissions/rules', { body }),
      updateCommissionRule: (id: string, body: Partial<CommissionRuleBody>) =>
        http.request<CommissionRuleDto>('PATCH', `/admin/commissions/rules/${id}`, { body }),
      simulateCommission: (body: {
        merchantId: string;
        categoryId?: string | null;
        baseMinor: string;
      }) => http.request<CommissionSimulationDto>('POST', '/admin/commissions/simulate', { body }),
      commissions: (query: { page?: number; pageSize?: number; merchantId?: string } = {}) =>
        http.request<Paginated<CommissionDto>>('GET', '/admin/commissions', { query }),
      ledger: (query: { page?: number; pageSize?: number; sourceType?: string } = {}) =>
        http.request<Paginated<LedgerJournalDto>>('GET', '/admin/ledger', { query }),
      ledgerTotals: () =>
        http.request<{ kind: string; debitMinor: string; creditMinor: string }[]>(
          'GET',
          '/admin/ledger/totals',
        ),
      audit: (query: {
        page?: number;
        pageSize?: number;
        action?: string;
        resourceType?: string;
        merchantId?: string;
      }) => http.request<Paginated<AuditLogDto>>('GET', '/admin/audit', { query }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Genera una clave de idempotencia para reintentos seguros de una mutación. */
export const newIdempotencyKey = (): string => globalThis.crypto.randomUUID();
