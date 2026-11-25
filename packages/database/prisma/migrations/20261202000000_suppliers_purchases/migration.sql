-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('RECEIVED', 'CANCELED');

-- CreateTable
CREATE TABLE "Supplier" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "taxId" TEXT,
    "contactName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "supplierId" UUID,
    "reference" TEXT,
    "purchasedOn" DATE NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'RECEIVED',
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "totalMinor" BIGINT NOT NULL,
    "notes" TEXT,
    "idempotencyKey" TEXT,
    "createdById" UUID NOT NULL,
    "canceledAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseItem" (
    "id" UUID NOT NULL,
    "purchaseId" UUID NOT NULL,
    "listingId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCostMinor" BIGINT NOT NULL,
    "productName" TEXT NOT NULL,
    "sellerSku" TEXT NOT NULL,

    CONSTRAINT "PurchaseItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_merchantId_name_key" ON "Supplier"("merchantId", "name");

-- CreateIndex
CREATE INDEX "Supplier_merchantId_archivedAt_name_idx" ON "Supplier"("merchantId", "archivedAt", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_merchantId_idempotencyKey_key" ON "Purchase"("merchantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Purchase_merchantId_purchasedOn_idx" ON "Purchase"("merchantId", "purchasedOn");

-- CreateIndex
CREATE INDEX "Purchase_supplierId_purchasedOn_idx" ON "Purchase"("supplierId", "purchasedOn");

-- CreateIndex
CREATE INDEX "PurchaseItem_purchaseId_idx" ON "PurchaseItem"("purchaseId");

-- CreateIndex
CREATE INDEX "PurchaseItem_listingId_idx" ON "PurchaseItem"("listingId");

-- AddForeignKey
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Importes y cantidades coherentes (el dinero nunca es negativo; una línea siempre recibe al menos una unidad).
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_total_chk" CHECK ("totalMinor" >= 0);
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_quantity_chk" CHECK ("quantity" > 0);
ALTER TABLE "PurchaseItem" ADD CONSTRAINT "PurchaseItem_cost_chk" CHECK ("unitCostMinor" >= 0);

-- Una compra anulada deja fecha y motivo; una vigente, no.
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_cancel_chk" CHECK (
  ("status" = 'CANCELED' AND "canceledAt" IS NOT NULL AND "cancelReason" IS NOT NULL)
  OR ("status" = 'RECEIVED' AND "canceledAt" IS NULL AND "cancelReason" IS NULL)
);

-- Lo comprado es inmutable: las líneas no se editan ni se borran (corregir = anular la compra).
CREATE OR REPLACE FUNCTION purchase_item_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'PurchaseItem es inmutable: anula la compra para corregirla';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER purchase_item_immutable_trg BEFORE UPDATE OR DELETE ON "PurchaseItem"
  FOR EACH ROW EXECUTE FUNCTION purchase_item_immutable();
