-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ListingStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED');

-- CreateEnum
CREATE TYPE "InventoryMovementType" AS ENUM ('RECEIPT', 'ADJUSTMENT', 'TRANSFER_IN', 'TRANSFER_OUT', 'SALE', 'RETURN');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'CONSUMED', 'RELEASED', 'EXPIRED');

-- CreateTable
CREATE TABLE "Category" (
    "id" UUID NOT NULL,
    "parentId" UUID,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Brand" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Brand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" UUID NOT NULL,
    "ownerMerchantId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "brandId" UUID,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "ProductStatus" NOT NULL DEFAULT 'DRAFT',
    "statusReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "submittedAt" TIMESTAMPTZ(3),
    "moderatedAt" TIMESTAMPTZ(3),
    "moderatedById" UUID,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductVariant" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "variantKey" TEXT NOT NULL,
    "attributes" JSONB NOT NULL,
    "gtin" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "altText" TEXT,
    "createdById" UUID,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Listing" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "variantId" UUID NOT NULL,
    "sellerSku" TEXT NOT NULL,
    "priceMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "status" "ListingStatus" NOT NULL DEFAULT 'DRAFT',
    "statusReason" TEXT,
    "pausedByAdmin" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "submittedAt" TIMESTAMPTZ(3),
    "moderatedAt" TIMESTAMPTZ(3),
    "moderatedById" UUID,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Listing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Warehouse" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "ubigeo" TEXT NOT NULL,
    "addressLine" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryBalance" (
    "id" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "onHand" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "InventoryBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryMovement" (
    "id" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "type" "InventoryMovementType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "onHandAfter" INTEGER NOT NULL,
    "reason" TEXT,
    "sourceType" TEXT,
    "sourceId" TEXT,
    "idempotencyKey" TEXT,
    "actorId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryReservation" (
    "id" UUID NOT NULL,
    "checkoutId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryReservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");

-- CreateIndex
CREATE INDEX "Category_parentId_sortOrder_idx" ON "Category"("parentId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Brand_slug_key" ON "Brand"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");

-- CreateIndex
CREATE INDEX "Product_categoryId_status_idx" ON "Product"("categoryId", "status");

-- CreateIndex
CREATE INDEX "Product_status_submittedAt_idx" ON "Product"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "Product_ownerMerchantId_status_idx" ON "Product"("ownerMerchantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Product_ownerMerchantId_idempotencyKey_key" ON "Product"("ownerMerchantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "ProductVariant_gtin_idx" ON "ProductVariant"("gtin");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_productId_variantKey_key" ON "ProductVariant"("productId", "variantKey");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_objectKey_key" ON "MediaAsset"("objectKey");

-- CreateIndex
CREATE INDEX "MediaAsset_productId_position_idx" ON "MediaAsset"("productId", "position");

-- CreateIndex
CREATE INDEX "Listing_variantId_status_idx" ON "Listing"("variantId", "status");

-- CreateIndex
CREATE INDEX "Listing_merchantId_status_idx" ON "Listing"("merchantId", "status");

-- CreateIndex
CREATE INDEX "Listing_status_submittedAt_idx" ON "Listing"("status", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Listing_merchantId_sellerSku_key" ON "Listing"("merchantId", "sellerSku");

-- CreateIndex
CREATE UNIQUE INDEX "Listing_merchantId_variantId_key" ON "Listing"("merchantId", "variantId");

-- CreateIndex
CREATE UNIQUE INDEX "Listing_merchantId_idempotencyKey_key" ON "Listing"("merchantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Warehouse_merchantId_isActive_idx" ON "Warehouse"("merchantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_merchantId_name_key" ON "Warehouse"("merchantId", "name");

-- CreateIndex
CREATE INDEX "InventoryBalance_warehouseId_idx" ON "InventoryBalance"("warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryBalance_listingId_warehouseId_key" ON "InventoryBalance"("listingId", "warehouseId");

-- CreateIndex
CREATE INDEX "InventoryMovement_listingId_warehouseId_createdAt_idx" ON "InventoryMovement"("listingId", "warehouseId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryMovement_merchantId_createdAt_idx" ON "InventoryMovement"("merchantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryMovement_merchantId_idempotencyKey_key" ON "InventoryMovement"("merchantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "InventoryReservation_status_expiresAt_idx" ON "InventoryReservation"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "InventoryReservation_listingId_status_idx" ON "InventoryReservation"("listingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryReservation_checkoutId_listingId_warehouseId_key" ON "InventoryReservation"("checkoutId", "listingId", "warehouseId");

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_ownerMerchantId_fkey" FOREIGN KEY ("ownerMerchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_moderatedById_fkey" FOREIGN KEY ("moderatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_moderatedById_fkey" FOREIGN KEY ("moderatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Warehouse" ADD CONSTRAINT "Warehouse_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBalance" ADD CONSTRAINT "InventoryBalance_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBalance" ADD CONSTRAINT "InventoryBalance_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- Restricciones que Prisma no modela (Fase 2)
-- ============================================================================

-- Búsqueda de catálogo: trigramas para coincidencia parcial por nombre (ILIKE '%término%').
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "Product_name_trgm_idx" ON "Product" USING gin (lower("name") gin_trgm_ops);

-- Formatos y rangos de dominio.
ALTER TABLE "Category" ADD CONSTRAINT "Category_slug_format_chk" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE "Category" ADD CONSTRAINT "Category_not_own_parent_chk" CHECK ("parentId" IS NULL OR "parentId" <> "id");
ALTER TABLE "Brand" ADD CONSTRAINT "Brand_slug_format_chk" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
CREATE UNIQUE INDEX "Brand_name_lower_idx" ON "Brand" (lower("name"));
ALTER TABLE "Product" ADD CONSTRAINT "Product_slug_format_chk" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE "Product" ADD CONSTRAINT "Product_reason_chk"
  CHECK ("status" <> 'REJECTED' OR ("statusReason" IS NOT NULL AND length(btrim("statusReason")) >= 5));
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_gtin_chk" CHECK ("gtin" IS NULL OR "gtin" ~ '^[0-9]{8}$|^[0-9]{12,14}$');
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_mime_chk" CHECK ("mime" IN ('image/jpeg', 'image/png', 'image/webp'));
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_size_chk" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 5242880);

-- Dinero: céntimos enteros, moneda PEN por ahora, precio positivo y acotado (invariante 7).
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_price_chk" CHECK ("priceMinor" > 0 AND "priceMinor" <= 100000000);
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_currency_chk" CHECK ("currency" = 'PEN');
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_sku_format_chk" CHECK ("sellerSku" ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$');
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_reason_chk"
  CHECK ("status" <> 'REJECTED' OR ("statusReason" IS NOT NULL AND length(btrim("statusReason")) >= 5));
ALTER TABLE "Warehouse" ADD CONSTRAINT "Warehouse_ubigeo_chk" CHECK ("ubigeo" ~ '^[0-9]{6}$');

-- Inventario: nunca negativo y nunca reservar más de lo físico (docs/02: saldo por oferta+almacén).
ALTER TABLE "InventoryBalance" ADD CONSTRAINT "InventoryBalance_nonnegative_chk"
  CHECK ("onHand" >= 0 AND "reserved" >= 0 AND "reserved" <= "onHand");
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_qty_chk" CHECK ("quantity" <> 0 AND "onHandAfter" >= 0);
ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_qty_chk" CHECK ("quantity" > 0);

-- El libro de movimientos es inmutable (invariante 11): corregir = nuevo movimiento compensatorio.
CREATE TRIGGER "InventoryMovement_append_only" BEFORE UPDATE OR DELETE ON "InventoryMovement"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Defensa en profundidad (invariante 4): un saldo/movimiento/reserva solo puede unir una oferta con un
-- almacén del MISMO comercio, aunque un bug de aplicación lo intentara.
CREATE OR REPLACE FUNCTION inventory_same_merchant() RETURNS trigger AS $$
DECLARE
  listing_merchant uuid;
  warehouse_merchant uuid;
BEGIN
  SELECT "merchantId" INTO listing_merchant FROM "Listing" WHERE "id" = NEW."listingId";
  SELECT "merchantId" INTO warehouse_merchant FROM "Warehouse" WHERE "id" = NEW."warehouseId";
  IF listing_merchant IS DISTINCT FROM warehouse_merchant THEN
    RAISE EXCEPTION 'La oferta y el almacén deben pertenecer al mismo comercio' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "InventoryBalance_same_merchant" BEFORE INSERT ON "InventoryBalance"
  FOR EACH ROW EXECUTE FUNCTION inventory_same_merchant();
CREATE TRIGGER "InventoryMovement_same_merchant" BEFORE INSERT ON "InventoryMovement"
  FOR EACH ROW EXECUTE FUNCTION inventory_same_merchant();
CREATE TRIGGER "InventoryReservation_same_merchant" BEFORE INSERT ON "InventoryReservation"
  FOR EACH ROW EXECUTE FUNCTION inventory_same_merchant();

-- Índices de lectura pública: ofertas activas por variante y reservas vigentes por vencer.
CREATE INDEX "Listing_active_variant_idx" ON "Listing" ("variantId") WHERE "status" = 'ACTIVE';
CREATE INDEX "InventoryReservation_active_expiry_idx" ON "InventoryReservation" ("expiresAt") WHERE "status" = 'ACTIVE';
