import type { Paginated } from './errors.js';
import type { MerchantStatus, MerchantType, VerificationLevel } from './enums.js';
import type { InventoryMovementType, ListingStatus, ProductStatus } from './catalog.js';

/** Importes en unidad mínima: BigInt serializado como string decimal (docs/02: no romper JSON). */
export type MinorString = string;

export interface CategoryDto {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
}
export interface CategoryNodeDto extends CategoryDto {
  /** Productos visibles (aprobados, con oferta activa y stock) incluyendo subcategorías. Solo en la API pública. */
  visibleProducts?: number;
  children: CategoryNodeDto[];
}

export interface BrandDto {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
}

export interface MediaDto {
  id: string;
  position: number;
  altText: string | null;
  /** Variante a la que pertenece la foto (null = general del producto). */
  variantId: string | null;
  mime: string;
  sizeBytes: number;
}

export interface VariantDto {
  id: string;
  attributes: Record<string, string>;
  gtin: string | null;
  /** Peso y medidas para el envío por peso/volumen (opcionales). */
  weightGrams: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  isActive: boolean;
}

export interface ProductDto {
  id: string;
  ownerMerchantId: string;
  ownerMerchantName: string;
  name: string;
  slug: string;
  description: string;
  status: ProductStatus;
  statusReason: string | null;
  version: number;
  category: { id: string; name: string; slug: string };
  brand: { id: string; name: string; slug: string } | null;
  variants: VariantDto[];
  media: MediaDto[];
  /** true cuando la ficha pertenece al comercio que consulta (puede editarla). */
  editable: boolean;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductSearchItemDto {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  category: string;
  variants: { id: string; attributes: Record<string, string> }[];
  coverMediaId: string | null;
}

export interface StockSummaryDto {
  onHand: number;
  reserved: number;
  available: number;
}

export interface ListingDto {
  id: string;
  merchantId: string;
  variantId: string;
  product: { id: string; name: string; slug: string; status: ProductStatus; editable: boolean };
  variantAttributes: Record<string, string>;
  sellerSku: string;
  priceMinor: MinorString;
  currency: 'PEN';
  status: ListingStatus;
  statusReason: string | null;
  pausedByAdmin: boolean;
  version: number;
  stock: StockSummaryDto;
  coverMediaId: string | null;
  /** Motivos por los que la oferta aún no es visible para compradores (vacío = visible). */
  blockers: string[];
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseDto {
  id: string;
  name: string;
  ubigeo: string;
  addressLine: string;
  isActive: boolean;
  unitsOnHand: number;
}

export interface InventoryRowDto {
  listingId: string;
  warehouseId: string;
  warehouseName: string;
  sellerSku: string;
  productName: string;
  variantAttributes: Record<string, string>;
  onHand: number;
  reserved: number;
  available: number;
  lowStock: boolean;
}

export interface InventoryMovementDto {
  id: string;
  type: InventoryMovementType;
  quantity: number;
  onHandAfter: number;
  reason: string | null;
  actorName: string | null;
  warehouseName: string;
  sellerSku: string;
  createdAt: string;
}

/* ---------- Tienda pública ---------- */

export interface PublicProductCardDto {
  slug: string;
  name: string;
  brand: string | null;
  category: { name: string; slug: string };
  minPriceMinor: MinorString;
  currency: 'PEN';
  offersCount: number;
  coverMediaId: string | null;
}

export interface PublicOfferDto {
  listingId: string;
  merchant: {
    slug: string;
    name: string;
    type: MerchantType;
    verificationLevel: VerificationLevel;
    /** WhatsApp para pedir (dígitos con código de país), o null. */
    whatsapp: string | null;
  };
  /** false = el vendedor muestra su catálogo pero aún no habilita ventas. */
  purchasable: boolean;
  priceMinor: MinorString;
  currency: 'PEN';
  availability: 'IN_STOCK' | 'LOW_STOCK';
  /** Solo cuando quedan pocas unidades. */
  availableQty: number | null;
}

export interface PublicProductDetailDto {
  slug: string;
  name: string;
  description: string;
  brand: { name: string; slug: string } | null;
  category: { name: string; slug: string };
  breadcrumb: { name: string; slug: string }[];
  media: MediaDto[];
  variants: { id: string; attributes: Record<string, string>; offers: PublicOfferDto[] }[];
}

export interface PublicFacetsDto {
  brands: { slug: string; name: string; count: number }[];
  merchants: { slug: string; name: string; count: number }[];
}

/* ---------- Administración ---------- */

export interface AdminProductRowDto {
  id: string;
  name: string;
  ownerMerchantName: string;
  ownerMerchantId: string;
  category: string;
  brand: string | null;
  status: ProductStatus;
  variantsCount: number;
  listingsCount: number;
  imagesCount: number;
  createdAt: string;
  submittedAt: string | null;
}

export interface AdminListingRowDto {
  id: string;
  sellerSku: string;
  priceMinor: MinorString;
  status: ListingStatus;
  statusReason: string | null;
  pausedByAdmin: boolean;
  product: { id: string; name: string; status: ProductStatus };
  variantAttributes: Record<string, string>;
  merchant: { id: string; name: string; status: MerchantStatus; type: MerchantType };
  available: number;
  imagesCount: number;
  coverMediaId: string | null;
  blockers: string[];
  submittedAt: string | null;
  createdAt: string;
}

export interface AdminProductDetailDto extends ProductDto {
  listings: AdminListingRowDto[];
  availableActions: string[];
}

export type PublicProductListDto = Paginated<PublicProductCardDto> & { facets: PublicFacetsDto };
