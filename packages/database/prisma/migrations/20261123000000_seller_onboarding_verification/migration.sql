-- CreateEnum
CREATE TYPE "SellerKind" AS ENUM ('INDIVIDUAL', 'BUSINESS', 'ONLINE_STORE');

-- CreateEnum
CREATE TYPE "VerificationLevel" AS ENUM ('UNVERIFIED', 'IDENTITY_VERIFIED', 'BUSINESS_VERIFIED');

-- CreateEnum
CREATE TYPE "IdentityDocType" AS ENUM ('DNI', 'CE', 'RUC');

-- CreateEnum
CREATE TYPE "IdentityDocStatus" AS ENUM ('NOT_PROVIDED', 'PENDING', 'VERIFIED', 'REJECTED');

-- AlterTable
ALTER TABLE "Merchant" ADD COLUMN     "identityDocNumber" TEXT,
ADD COLUMN     "identityDocStatus" "IdentityDocStatus" NOT NULL DEFAULT 'NOT_PROVIDED',
ADD COLUMN     "identityDocType" "IdentityDocType",
ADD COLUMN     "identityReviewNote" TEXT,
ADD COLUMN     "identityVerifiedAt" TIMESTAMPTZ(3),
ADD COLUMN     "onboardingStep" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sellerKind" "SellerKind" NOT NULL DEFAULT 'INDIVIDUAL',
ADD COLUMN     "verificationLevel" "VerificationLevel" NOT NULL DEFAULT 'UNVERIFIED';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "hasPassword" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "UserIdentity" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastLoginAt" TIMESTAMPTZ(3),

    CONSTRAINT "UserIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserIdentity_provider_subject_key" ON "UserIdentity"("provider", "subject");

-- CreateIndex
CREATE UNIQUE INDEX "UserIdentity_userId_provider_key" ON "UserIdentity"("userId", "provider");

-- CreateIndex
CREATE INDEX "Merchant_identityDocType_identityDocNumber_idx" ON "Merchant"("identityDocType", "identityDocNumber");

-- AddForeignKey
ALTER TABLE "UserIdentity" ADD CONSTRAINT "UserIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Coherencia del documento de identidad: sin número no hay tipo, y VERIFIED exige número y fecha.
ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_identity_doc_chk" CHECK (
  (("identityDocType" IS NULL) = ("identityDocNumber" IS NULL))
  AND ("identityDocStatus" = 'NOT_PROVIDED') = ("identityDocNumber" IS NULL)
  AND ("identityDocStatus" <> 'VERIFIED' OR "identityVerifiedAt" IS NOT NULL)
);
ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_onboarding_step_chk" CHECK ("onboardingStep" BETWEEN 0 AND 4);
-- Un nivel verificado exige que el comercio sea la plataforma, tenga identidad verificada o un RUC verificado.
-- (La coherencia fina la aplica la API al recalcular; aquí solo se impide un estado absurdo.)
ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_verification_chk" CHECK (
  "verificationLevel" = 'UNVERIFIED' OR "type" = 'PLATFORM' OR "identityDocStatus" = 'VERIFIED'
  OR "verificationLevel" = 'BUSINESS_VERIFIED'
);

-- Datos existentes: la plataforma es un negocio verificado por definición; un RUC ya verificado por un administrador
-- (flujo previo de emisores) equivale a «Negocio verificado». No se promueve a nadie más.
UPDATE "Merchant" SET "sellerKind" = 'BUSINESS', "verificationLevel" = 'BUSINESS_VERIFIED' WHERE "type" = 'PLATFORM';
UPDATE "Merchant" m SET "sellerKind" = 'BUSINESS', "verificationLevel" = 'BUSINESS_VERIFIED'
WHERE m."type" = 'THIRD_PARTY' AND EXISTS (
  SELECT 1 FROM "MerchantTaxProfile" t WHERE t."merchantId" = m.id AND t.status = 'VERIFIED');
