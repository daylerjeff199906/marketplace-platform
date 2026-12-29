-- Documento opcional del cliente (DNI, RUC, carné de extranjería u otro).
CREATE TYPE "CustomerDocumentType" AS ENUM ('DNI', 'RUC', 'CE', 'OTHER');

ALTER TABLE "Customer"
  ADD COLUMN "documentType" "CustomerDocumentType",
  ADD COLUMN "documentNumber" TEXT;

-- Tipo y número van juntos.
ALTER TABLE "Customer"
  ADD CONSTRAINT "Customer_document_pair_check"
  CHECK (("documentType" IS NULL) = ("documentNumber" IS NULL));
