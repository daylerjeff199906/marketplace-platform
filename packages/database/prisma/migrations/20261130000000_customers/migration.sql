-- CreateEnum
CREATE TYPE "CustomerSource" AS ENUM ('MANUAL', 'PUBLIC_INQUIRY');

-- CreateTable
CREATE TABLE "Customer" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "source" "CustomerSource" NOT NULL DEFAULT 'MANUAL',
    "archivedAt" TIMESTAMPTZ(3),
    "lastContactAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerInquiry" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "productId" UUID,
    "productName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerInquiry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Customer_merchantId_phone_key" ON "Customer"("merchantId", "phone");

-- CreateIndex
CREATE INDEX "Customer_merchantId_archivedAt_name_idx" ON "Customer"("merchantId", "archivedAt", "name");

-- CreateIndex
CREATE INDEX "Customer_merchantId_lastContactAt_idx" ON "Customer"("merchantId", "lastContactAt");

-- CreateIndex
CREATE INDEX "CustomerInquiry_merchantId_createdAt_idx" ON "CustomerInquiry"("merchantId", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerInquiry_customerId_createdAt_idx" ON "CustomerInquiry"("customerId", "createdAt");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerInquiry" ADD CONSTRAINT "CustomerInquiry_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerInquiry" ADD CONSTRAINT "CustomerInquiry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un cliente debe poder identificarse: teléfono o correo (el nombre solo no basta).
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_contact_chk" CHECK ("phone" IS NOT NULL OR "email" IS NOT NULL);

-- Un correo identifica a un solo cliente por comercio (sin distinguir mayúsculas).
CREATE UNIQUE INDEX "Customer_merchantId_email_lower_key" ON "Customer" ("merchantId", lower("email")) WHERE "email" IS NOT NULL;
