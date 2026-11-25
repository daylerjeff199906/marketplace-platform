-- CreateEnum
CREATE TYPE "ReturnEvidenceSide" AS ENUM ('BUYER', 'SELLER');

-- CreateTable
CREATE TABLE "ReturnEvidence" (
    "id" UUID NOT NULL,
    "returnId" UUID NOT NULL,
    "side" "ReturnEvidenceSide" NOT NULL,
    "uploadedById" UUID NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ReturnEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReturnEvidence_returnId_side_removedAt_idx" ON "ReturnEvidence"("returnId", "side", "removedAt");

-- AddForeignKey
ALTER TABLE "ReturnEvidence" ADD CONSTRAINT "ReturnEvidence_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "Return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnEvidence" ADD CONSTRAINT "ReturnEvidence_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tamaño razonable, solo formatos admitidos y hash SHA-256 en hexadecimal.
ALTER TABLE "ReturnEvidence" ADD CONSTRAINT "ReturnEvidence_size_chk" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 5242880);
ALTER TABLE "ReturnEvidence" ADD CONSTRAINT "ReturnEvidence_mime_chk" CHECK ("mime" IN ('image/jpeg', 'image/png', 'application/pdf'));
ALTER TABLE "ReturnEvidence" ADD CONSTRAINT "ReturnEvidence_sha_chk" CHECK ("sha256" ~ '^[0-9a-f]{64}$');

-- La evidencia es parte del expediente: solo se puede «retirar» (removedAt), nunca borrar ni reescribir su contenido.
CREATE OR REPLACE FUNCTION return_evidence_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ReturnEvidence es append-only: no se puede borrar' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."returnId" <> OLD."returnId" OR NEW."side" <> OLD."side" OR NEW."uploadedById" <> OLD."uploadedById"
     OR NEW."filename" <> OLD."filename" OR NEW."mime" <> OLD."mime" OR NEW."sizeBytes" <> OLD."sizeBytes"
     OR NEW."sha256" <> OLD."sha256" OR NEW."objectKey" <> OLD."objectKey" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'ReturnEvidence solo permite fijar removedAt' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."removedAt" IS NOT NULL AND NEW."removedAt" IS DISTINCT FROM OLD."removedAt" THEN
    RAISE EXCEPTION 'La evidencia retirada no se puede restaurar' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ReturnEvidence_guard" BEFORE UPDATE OR DELETE ON "ReturnEvidence"
  FOR EACH ROW EXECUTE FUNCTION return_evidence_guard();
