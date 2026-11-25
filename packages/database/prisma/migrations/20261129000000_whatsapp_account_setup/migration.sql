-- AlterEnum
ALTER TYPE "UserTokenPurpose" ADD VALUE 'ACCOUNT_SETUP';

-- AlterTable
ALTER TABLE "Merchant" ADD COLUMN "whatsappNumber" TEXT;

-- Solo dígitos con código de país (8 a 15): el formato que exige wa.me.
ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_whatsapp_chk" CHECK (
  "whatsappNumber" IS NULL OR "whatsappNumber" ~ '^[0-9]{8,15}$'
);
