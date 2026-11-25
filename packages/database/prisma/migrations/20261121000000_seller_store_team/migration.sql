-- AlterTable
ALTER TABLE "Merchant" ADD COLUMN     "businessHours" TEXT,
ADD COLUMN     "logoKey" TEXT,
ADD COLUMN     "logoMime" TEXT,
ADD COLUMN     "logoSha256" TEXT,
ADD COLUMN     "returnPolicy" TEXT,
ADD COLUMN     "shippingPolicy" TEXT;

-- CreateTable
CREATE TABLE "MerchantInvitation" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "MerchantRole" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "invitedById" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MerchantInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MerchantInvitation_tokenHash_key" ON "MerchantInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "MerchantInvitation_merchantId_createdAt_idx" ON "MerchantInvitation"("merchantId", "createdAt");

-- CreateIndex
CREATE INDEX "MerchantInvitation_email_idx" ON "MerchantInvitation"("email");

-- AddForeignKey
ALTER TABLE "MerchantInvitation" ADD CONSTRAINT "MerchantInvitation_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantInvitation" ADD CONSTRAINT "MerchantInvitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ola 1 (vendedor): restricciones que Prisma no declara
ALTER TABLE "Merchant"
  ADD CONSTRAINT "Merchant_logo_chk" CHECK (("logoKey" IS NULL) = ("logoMime" IS NULL) AND ("logoKey" IS NULL) = ("logoSha256" IS NULL)),
  ADD CONSTRAINT "Merchant_policies_len_chk" CHECK (
    COALESCE(length("shippingPolicy"), 0) <= 2000 AND COALESCE(length("returnPolicy"), 0) <= 2000 AND COALESCE(length("businessHours"), 0) <= 300
  );

-- Una sola invitación PENDIENTE por comercio y correo.
CREATE UNIQUE INDEX "MerchantInvitation_pending_key" ON "MerchantInvitation" ("merchantId", "email")
  WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;
ALTER TABLE "MerchantInvitation" ADD CONSTRAINT "MerchantInvitation_role_chk" CHECK ("role" <> 'OWNER');
