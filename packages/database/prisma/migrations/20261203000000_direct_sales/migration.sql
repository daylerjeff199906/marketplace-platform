-- CreateEnum
CREATE TYPE "SaleStatus" AS ENUM ('COMPLETED', 'CANCELED');

-- CreateEnum
CREATE TYPE "SalePaymentMethod" AS ENUM ('CASH', 'YAPE', 'PLIN', 'TRANSFER', 'CARD', 'OTHER');

-- AlterTable
ALTER TABLE "Merchant" ADD COLUMN "nextSaleNumber" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "Sale" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "customerId" UUID,
    "soldOn" DATE NOT NULL,
    "status" "SaleStatus" NOT NULL DEFAULT 'COMPLETED',
    "paymentMethod" "SalePaymentMethod" NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "subtotalMinor" BIGINT NOT NULL,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL,
    "notes" TEXT,
    "idempotencyKey" TEXT,
    "createdById" UUID NOT NULL,
    "canceledAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleItem" (
    "id" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "productName" TEXT NOT NULL,
    "variantLabel" TEXT NOT NULL,
    "sellerSku" TEXT NOT NULL,

    CONSTRAINT "SaleItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Sale_merchantId_number_key" ON "Sale"("merchantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Sale_merchantId_idempotencyKey_key" ON "Sale"("merchantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Sale_merchantId_soldOn_idx" ON "Sale"("merchantId", "soldOn");

-- CreateIndex
CREATE INDEX "Sale_customerId_soldOn_idx" ON "Sale"("customerId", "soldOn");

-- CreateIndex
CREATE INDEX "SaleItem_saleId_idx" ON "SaleItem"("saleId");

-- CreateIndex
CREATE INDEX "SaleItem_listingId_idx" ON "SaleItem"("listingId");

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Importes coherentes: total = subtotal - descuento, sin negativos y el descuento nunca supera el subtotal.
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_amounts_chk" CHECK (
  "subtotalMinor" >= 0 AND "discountMinor" >= 0 AND "discountMinor" <= "subtotalMinor"
  AND "totalMinor" = "subtotalMinor" - "discountMinor"
);
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_quantity_chk" CHECK ("quantity" > 0);
ALTER TABLE "SaleItem" ADD CONSTRAINT "SaleItem_price_chk" CHECK ("unitPriceMinor" >= 0);

-- Una venta anulada deja fecha y motivo; una vigente, no.
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_cancel_chk" CHECK (
  ("status" = 'CANCELED' AND "canceledAt" IS NOT NULL AND "cancelReason" IS NOT NULL)
  OR ("status" = 'COMPLETED' AND "canceledAt" IS NULL AND "cancelReason" IS NULL)
);

-- Lo vendido es inmutable: las líneas no se editan ni se borran (corregir = anular la venta).
CREATE OR REPLACE FUNCTION sale_item_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'SaleItem es inmutable: anula la venta para corregirla';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER sale_item_immutable_trg BEFORE UPDATE OR DELETE ON "SaleItem"
  FOR EACH ROW EXECUTE FUNCTION sale_item_immutable();
