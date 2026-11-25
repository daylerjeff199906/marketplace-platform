-- CreateEnum
CREATE TYPE "CartStatus" AS ENUM ('ACTIVE', 'CONVERTED');

-- CreateEnum
CREATE TYPE "CheckoutStatus" AS ENUM ('PAYMENT_PENDING', 'PARTIALLY_PAID', 'PAID', 'CANCELED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SellerOrderStatus" AS ENUM ('PENDING_PAYMENT', 'PAID', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELED', 'EXPIRED');

-- CreateTable
CREATE TABLE "BuyerAddress" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "recipientName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "ubigeo" TEXT NOT NULL,
    "addressLine" TEXT NOT NULL,
    "reference" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BuyerAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cart" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "CartStatus" NOT NULL DEFAULT 'ACTIVE',
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Cart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CartItem" (
    "id" UUID NOT NULL,
    "cartId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CartItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Checkout" (
    "id" UUID NOT NULL,
    "buyerId" UUID NOT NULL,
    "cartId" UUID,
    "status" "CheckoutStatus" NOT NULL DEFAULT 'PAYMENT_PENDING',
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "subtotalMinor" BIGINT NOT NULL,
    "shippingMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "addressSnapshot" JSONB NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Checkout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SellerOrder" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "checkoutId" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "status" "SellerOrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "subtotalMinor" BIGINT NOT NULL,
    "shippingMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SellerOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" UUID NOT NULL,
    "sellerOrderId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "variantId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderStatusHistory" (
    "id" UUID NOT NULL,
    "sellerOrderId" UUID NOT NULL,
    "fromStatus" "SellerOrderStatus",
    "toStatus" "SellerOrderStatus" NOT NULL,
    "actorId" UUID,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shipment" (
    "id" UUID NOT NULL,
    "sellerOrderId" UUID NOT NULL,
    "carrier" TEXT NOT NULL,
    "trackingCode" TEXT,
    "shippedAt" TIMESTAMPTZ(3),
    "deliveredAt" TIMESTAMPTZ(3),
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShippingRate" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "department" TEXT NOT NULL,
    "priceMinor" BIGINT NOT NULL,
    "freeOverMinor" BIGINT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ShippingRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BuyerAddress_userId_deletedAt_idx" ON "BuyerAddress"("userId", "deletedAt");

-- CreateIndex
CREATE INDEX "Cart_userId_status_idx" ON "Cart"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CartItem_cartId_listingId_key" ON "CartItem"("cartId", "listingId");

-- CreateIndex
CREATE INDEX "Checkout_buyerId_createdAt_idx" ON "Checkout"("buyerId", "createdAt");

-- CreateIndex
CREATE INDEX "Checkout_status_expiresAt_idx" ON "Checkout"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Checkout_buyerId_idempotencyKey_key" ON "Checkout"("buyerId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SellerOrder_number_key" ON "SellerOrder"("number");

-- CreateIndex
CREATE INDEX "SellerOrder_merchantId_status_createdAt_idx" ON "SellerOrder"("merchantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SellerOrder_checkoutId_idx" ON "SellerOrder"("checkoutId");

-- CreateIndex
CREATE UNIQUE INDEX "SellerOrder_checkoutId_merchantId_key" ON "SellerOrder"("checkoutId", "merchantId");

-- CreateIndex
CREATE INDEX "OrderItem_sellerOrderId_idx" ON "OrderItem"("sellerOrderId");

-- CreateIndex
CREATE INDEX "OrderItem_listingId_idx" ON "OrderItem"("listingId");

-- CreateIndex
CREATE INDEX "OrderStatusHistory_sellerOrderId_createdAt_idx" ON "OrderStatusHistory"("sellerOrderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_sellerOrderId_key" ON "Shipment"("sellerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "ShippingRate_merchantId_department_key" ON "ShippingRate"("merchantId", "department");

-- AddForeignKey
ALTER TABLE "InventoryReservation" ADD CONSTRAINT "InventoryReservation_checkoutId_fkey" FOREIGN KEY ("checkoutId") REFERENCES "Checkout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerAddress" ADD CONSTRAINT "BuyerAddress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SellerOrder" ADD CONSTRAINT "SellerOrder_checkoutId_fkey" FOREIGN KEY ("checkoutId") REFERENCES "Checkout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SellerOrder" ADD CONSTRAINT "SellerOrder_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShippingRate" ADD CONSTRAINT "ShippingRate_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- Restricciones que Prisma no modela (Fase 3)
-- ============================================================================

-- Un comprador tiene como máximo UN carrito activo.
CREATE UNIQUE INDEX "Cart_one_active_per_user_idx" ON "Cart" ("userId") WHERE "status" = 'ACTIVE';

ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_quantity_chk" CHECK ("quantity" BETWEEN 1 AND 20);
ALTER TABLE "BuyerAddress" ADD CONSTRAINT "BuyerAddress_ubigeo_chk" CHECK ("ubigeo" ~ '^[0-9]{6}$');
-- Una sola dirección predeterminada vigente por comprador.
CREATE UNIQUE INDEX "BuyerAddress_one_default_idx" ON "BuyerAddress" ("userId") WHERE "isDefault" AND "deletedAt" IS NULL;

-- Dinero: céntimos enteros no negativos y totales coherentes (invariante 7). Moneda PEN por ahora.
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_amounts_chk"
  CHECK ("subtotalMinor" >= 0 AND "shippingMinor" >= 0 AND "totalMinor" = "subtotalMinor" + "shippingMinor");
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_currency_chk" CHECK ("currency" = 'PEN');
ALTER TABLE "SellerOrder" ADD CONSTRAINT "SellerOrder_amounts_chk"
  CHECK ("subtotalMinor" >= 0 AND "shippingMinor" >= 0 AND "taxMinor" >= 0
         AND "totalMinor" = "subtotalMinor" + "shippingMinor" AND "taxMinor" <= "totalMinor");
ALTER TABLE "SellerOrder" ADD CONSTRAINT "SellerOrder_currency_chk" CHECK ("currency" = 'PEN');
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_amounts_chk"
  CHECK ("quantity" > 0 AND "unitPriceMinor" > 0 AND "taxMinor" >= 0 AND "totalMinor" = "unitPriceMinor" * "quantity");
ALTER TABLE "ShippingRate" ADD CONSTRAINT "ShippingRate_department_chk" CHECK ("department" = '*' OR "department" ~ '^[0-9]{2}$');
ALTER TABLE "ShippingRate" ADD CONSTRAINT "ShippingRate_amounts_chk"
  CHECK ("priceMinor" >= 0 AND ("freeOverMinor" IS NULL OR "freeOverMinor" > 0));

-- Historial de pedidos inmutable (invariante 11).
CREATE TRIGGER "OrderStatusHistory_append_only" BEFORE UPDATE OR DELETE ON "OrderStatusHistory"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Invariante 3: cada SellerOrder contiene artículos de UN solo comercio, aunque falle la aplicación.
CREATE OR REPLACE FUNCTION order_item_same_merchant() RETURNS trigger AS $$
DECLARE
  order_merchant uuid;
  listing_merchant uuid;
BEGIN
  SELECT "merchantId" INTO order_merchant FROM "SellerOrder" WHERE "id" = NEW."sellerOrderId";
  SELECT "merchantId" INTO listing_merchant FROM "Listing" WHERE "id" = NEW."listingId";
  IF order_merchant IS DISTINCT FROM listing_merchant THEN
    RAISE EXCEPTION 'Un pedido solo puede contener artículos de su propio comercio' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "OrderItem_same_merchant" BEFORE INSERT ON "OrderItem"
  FOR EACH ROW EXECUTE FUNCTION order_item_same_merchant();

-- Los items de un pedido nunca se editan ni borran (snapshot de la compra).
CREATE TRIGGER "OrderItem_append_only" BEFORE UPDATE OR DELETE ON "OrderItem"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Búsqueda de pedidos activos por vencer (job de expiración).
CREATE INDEX "Checkout_pending_expiry_idx" ON "Checkout" ("expiresAt") WHERE "status" = 'PAYMENT_PENDING';
