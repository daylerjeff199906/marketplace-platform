-- AlterEnum
ALTER TYPE "TaxProfileStatus" ADD VALUE 'SUPERSEDED';

-- CreateEnum
CREATE TYPE "MerchantChangeKind" AS ENUM ('TAX_PROFILE', 'OWNERSHIP');

-- CreateEnum
CREATE TYPE "MerchantChangeStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELED');

-- CreateTable
CREATE TABLE "MerchantChangeRequest" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "kind" "MerchantChangeKind" NOT NULL,
    "status" "MerchantChangeStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "documentIds" UUID[],
    "decidedById" UUID,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MerchantChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MerchantChangeRequest_status_createdAt_idx" ON "MerchantChangeRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "MerchantChangeRequest_merchantId_createdAt_idx" ON "MerchantChangeRequest"("merchantId", "createdAt");

-- AddForeignKey
ALTER TABLE "MerchantChangeRequest" ADD CONSTRAINT "MerchantChangeRequest_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantChangeRequest" ADD CONSTRAINT "MerchantChangeRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantChangeRequest" ADD CONSTRAINT "MerchantChangeRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Una sola solicitud pendiente por comercio y tipo (evita pedidos duplicados o contradictorios).
CREATE UNIQUE INDEX "MerchantChangeRequest_one_pending_idx" ON "MerchantChangeRequest" ("merchantId", "kind") WHERE "status" = 'PENDING';

-- Coherencia: decidir (aprobar o rechazar) deja autor y fecha; cancelar o seguir pendiente, no.
ALTER TABLE "MerchantChangeRequest" ADD CONSTRAINT "MerchantChangeRequest_decision_chk" CHECK (
  ("status" IN ('APPROVED', 'REJECTED') AND "decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL)
  OR ("status" = 'CANCELED' AND "decidedAt" IS NOT NULL)
  OR ("status" = 'PENDING' AND "decidedById" IS NULL AND "decidedAt" IS NULL)
);
ALTER TABLE "MerchantChangeRequest" ADD CONSTRAINT "MerchantChangeRequest_rejected_note_chk" CHECK (
  "status" <> 'REJECTED' OR ("decisionNote" IS NOT NULL AND length("decisionNote") >= 5)
);

-- Lo decidido es inmutable: solo una solicitud PENDIENTE puede cambiar (y nunca lo que se pidió).
CREATE OR REPLACE FUNCTION merchant_change_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MerchantChangeRequest es append-only: no se puede borrar' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'Una solicitud ya decidida no se puede modificar' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."merchantId" <> OLD."merchantId" OR NEW."kind" <> OLD."kind" OR NEW."payload" <> OLD."payload"
     OR NEW."reason" <> OLD."reason" OR NEW."requestedById" <> OLD."requestedById"
     OR NEW."documentIds" <> OLD."documentIds" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'No se puede cambiar lo que se solicitó' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MerchantChangeRequest_guard" BEFORE UPDATE OR DELETE ON "MerchantChangeRequest"
  FOR EACH ROW EXECUTE FUNCTION merchant_change_guard();
