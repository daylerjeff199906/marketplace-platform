-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'REMOVED');

-- AlterTable
ALTER TABLE "Merchant" ADD COLUMN     "lowStockThreshold" INTEGER NOT NULL DEFAULT 5;

-- AlterTable
ALTER TABLE "MerchantMember" ADD COLUMN     "notificationsSeenAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "SellerDocument" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "uploadedById" UUID NOT NULL,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SellerDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SellerDocument_merchantId_status_createdAt_idx" ON "SellerDocument"("merchantId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "SellerDocument" ADD CONSTRAINT "SellerDocument_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SellerDocument" ADD CONSTRAINT "SellerDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SellerDocument" ADD CONSTRAINT "SellerDocument_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ola 1: restricciones que Prisma no declara
ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_lowstock_chk" CHECK ("lowStockThreshold" BETWEEN 0 AND 1000);
ALTER TABLE "SellerDocument"
  ADD CONSTRAINT "SellerDocument_kind_chk" CHECK ("kind" IN ('RUC_FICHA', 'DNI_REPRESENTANTE', 'LICENCIA', 'OTRO')),
  ADD CONSTRAINT "SellerDocument_size_chk" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 5242880),
  ADD CONSTRAINT "SellerDocument_mime_chk" CHECK ("mime" IN ('application/pdf', 'image/jpeg', 'image/png')),
  ADD CONSTRAINT "SellerDocument_review_chk" CHECK (
    ("status" IN ('ACCEPTED', 'REJECTED')) = ("reviewedAt" IS NOT NULL)
  );
