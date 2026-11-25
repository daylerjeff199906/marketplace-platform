-- CreateEnum
CREATE TYPE "FiscalDocType" AS ENUM ('FACTURA', 'BOLETA', 'NOTA_CREDITO');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('ON_HOLD', 'PENDING', 'ISSUING', 'SIMULATED', 'ACCEPTED', 'OBSERVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ReturnStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'CANCELED', 'RECEIVED', 'REFUNDED', 'CLOSED');

-- DropIndex
DROP INDEX "PaymentIntent_provider_status_idx";

-- AlterTable
ALTER TABLE "Checkout" ADD COLUMN     "billingDocNumber" TEXT,
ADD COLUMN     "billingDocType" TEXT,
ADD COLUMN     "billingName" TEXT;

-- AlterTable
ALTER TABLE "Refund" ADD COLUMN     "returnId" UUID;

-- CreateTable
CREATE TABLE "FiscalConnection" (
    "id" UUID NOT NULL,
    "merchantTaxProfileId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "secretRef" TEXT,
    "status" "ConnectionStatus" NOT NULL DEFAULT 'CONNECTED',
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FiscalConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceSeries" (
    "id" UUID NOT NULL,
    "merchantTaxProfileId" UUID NOT NULL,
    "documentType" "FiscalDocType" NOT NULL,
    "series" TEXT NOT NULL,
    "nextCorrelative" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceSeries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "merchantTaxProfileId" UUID,
    "sellerOrderId" UUID NOT NULL,
    "relatedInvoiceId" UUID,
    "refundId" UUID,
    "type" "FiscalDocType" NOT NULL,
    "series" TEXT,
    "number" INTEGER,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'ON_HOLD',
    "idempotencyKey" TEXT NOT NULL,
    "issuerRuc" TEXT,
    "issuerLegalName" TEXT,
    "issuerAddress" TEXT,
    "recipientDocType" TEXT NOT NULL,
    "recipientDocNumber" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "subtotalMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "reasonCode" TEXT,
    "reasonText" TEXT,
    "externalId" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceItem" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "taxableBaseMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL,
    "totalMinor" BIGINT NOT NULL,

    CONSTRAINT "InvoiceItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceAsset" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "contentType" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FiscalEvent" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "code" TEXT,
    "message" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FiscalEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentEvent" (
    "id" UUID NOT NULL,
    "shipmentId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT,
    "actorId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Return" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "sellerOrderId" UUID NOT NULL,
    "status" "ReturnStatus" NOT NULL DEFAULT 'REQUESTED',
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decisionNote" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Return_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReturnItem" (
    "id" UUID NOT NULL,
    "returnId" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "restock" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ReturnItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReturnEvent" (
    "id" UUID NOT NULL,
    "returnId" UUID NOT NULL,
    "fromStatus" "ReturnStatus",
    "toStatus" "ReturnStatus" NOT NULL,
    "actorId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReturnEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FiscalConnection_merchantTaxProfileId_provider_key" ON "FiscalConnection"("merchantTaxProfileId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceSeries_merchantTaxProfileId_documentType_series_key" ON "InvoiceSeries"("merchantTaxProfileId", "documentType", "series");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_refundId_key" ON "Invoice"("refundId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_idempotencyKey_key" ON "Invoice"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Invoice_merchantId_createdAt_idx" ON "Invoice"("merchantId", "createdAt");

-- CreateIndex
CREATE INDEX "Invoice_status_availableAt_idx" ON "Invoice"("status", "availableAt");

-- CreateIndex
CREATE INDEX "Invoice_sellerOrderId_idx" ON "Invoice"("sellerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_merchantTaxProfileId_type_series_number_key" ON "Invoice"("merchantTaxProfileId", "type", "series", "number");

-- CreateIndex
CREATE INDEX "InvoiceItem_invoiceId_idx" ON "InvoiceItem"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceAsset_invoiceId_kind_revision_key" ON "InvoiceAsset"("invoiceId", "kind", "revision");

-- CreateIndex
CREATE INDEX "FiscalEvent_invoiceId_createdAt_idx" ON "FiscalEvent"("invoiceId", "createdAt");

-- CreateIndex
CREATE INDEX "ShipmentEvent_shipmentId_createdAt_idx" ON "ShipmentEvent"("shipmentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Return_number_key" ON "Return"("number");

-- CreateIndex
CREATE INDEX "Return_sellerOrderId_idx" ON "Return"("sellerOrderId");

-- CreateIndex
CREATE INDEX "Return_status_createdAt_idx" ON "Return"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReturnItem_returnId_orderItemId_key" ON "ReturnItem"("returnId", "orderItemId");

-- CreateIndex
CREATE INDEX "ReturnEvent_returnId_createdAt_idx" ON "ReturnEvent"("returnId", "createdAt");

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "Return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FiscalConnection" ADD CONSTRAINT "FiscalConnection_merchantTaxProfileId_fkey" FOREIGN KEY ("merchantTaxProfileId") REFERENCES "MerchantTaxProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceSeries" ADD CONSTRAINT "InvoiceSeries_merchantTaxProfileId_fkey" FOREIGN KEY ("merchantTaxProfileId") REFERENCES "MerchantTaxProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_merchantTaxProfileId_fkey" FOREIGN KEY ("merchantTaxProfileId") REFERENCES "MerchantTaxProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_relatedInvoiceId_fkey" FOREIGN KEY ("relatedInvoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "InvoiceItem_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceAsset" ADD CONSTRAINT "InvoiceAsset_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FiscalEvent" ADD CONSTRAINT "FiscalEvent_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentEvent" ADD CONSTRAINT "ShipmentEvent_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentEvent" ADD CONSTRAINT "ShipmentEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Return" ADD CONSTRAINT "Return_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Return" ADD CONSTRAINT "Return_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Return" ADD CONSTRAINT "Return_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnItem" ADD CONSTRAINT "ReturnItem_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "Return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnItem" ADD CONSTRAINT "ReturnItem_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnEvent" ADD CONSTRAINT "ReturnEvent_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "Return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReturnEvent" ADD CONSTRAINT "ReturnEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================================================
-- Fase 5: restricciones que Prisma no declara
-- ============================================================================================================

ALTER TABLE "Checkout"
  ADD CONSTRAINT "Checkout_billing_chk" CHECK (
    ("billingDocType" IS NULL AND "billingDocNumber" IS NULL)
    OR ("billingDocType" IN ('DNI', 'RUC', 'CE') AND "billingDocNumber" IS NOT NULL AND "billingName" IS NOT NULL)
  );

ALTER TABLE "InvoiceSeries"
  ADD CONSTRAINT "InvoiceSeries_next_chk" CHECK ("nextCorrelative" >= 1),
  ADD CONSTRAINT "InvoiceSeries_format_chk" CHECK ("series" ~ '^[FB][A-Z0-9]{3}$');

ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_amounts_chk" CHECK ("subtotalMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" = "subtotalMinor" + "taxMinor"),
  ADD CONSTRAINT "Invoice_number_chk" CHECK ("number" IS NULL OR "number" >= 1),
  ADD CONSTRAINT "Invoice_numbered_chk" CHECK (("series" IS NULL) = ("number" IS NULL)),
  ADD CONSTRAINT "Invoice_recipient_chk" CHECK ("recipientDocType" IN ('DNI', 'RUC', 'CE', 'NONE')),
  ADD CONSTRAINT "Invoice_credit_note_chk" CHECK (
    ("type" = 'NOTA_CREDITO') = ("relatedInvoiceId" IS NOT NULL)
  ),
  -- Una factura exige RUC del receptor; el resto son boletas.
  ADD CONSTRAINT "Invoice_factura_ruc_chk" CHECK ("type" <> 'FACTURA' OR "recipientDocType" = 'RUC'),
  -- Con emisor asignado el snapshot fiscal es obligatorio y completo.
  ADD CONSTRAINT "Invoice_issuer_chk" CHECK (
    ("merchantTaxProfileId" IS NULL AND "issuerRuc" IS NULL)
    OR ("merchantTaxProfileId" IS NOT NULL AND "issuerRuc" IS NOT NULL AND "issuerLegalName" IS NOT NULL AND "issuerAddress" IS NOT NULL)
  ),
  -- Un comprobante numerado ya tiene emisor.
  ADD CONSTRAINT "Invoice_numbered_issuer_chk" CHECK ("number" IS NULL OR "merchantTaxProfileId" IS NOT NULL);

ALTER TABLE "InvoiceItem"
  ADD CONSTRAINT "InvoiceItem_amounts_chk" CHECK (
    "quantity" > 0 AND "taxableBaseMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" = "taxableBaseMinor" + "taxMinor"
  );

ALTER TABLE "InvoiceAsset"
  ADD CONSTRAINT "InvoiceAsset_kind_chk" CHECK ("kind" IN ('XML', 'PDF', 'CDR')),
  ADD CONSTRAINT "InvoiceAsset_size_chk" CHECK ("size" = octet_length("content"));

ALTER TABLE "ReturnItem" ADD CONSTRAINT "ReturnItem_qty_chk" CHECK ("quantity" > 0);

-- Historiales y archivos: append-only.
CREATE TRIGGER "FiscalEvent_append_only" BEFORE UPDATE OR DELETE ON "FiscalEvent"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER "ShipmentEvent_append_only" BEFORE UPDATE OR DELETE ON "ShipmentEvent"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER "ReturnEvent_append_only" BEFORE UPDATE OR DELETE ON "ReturnEvent"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER "InvoiceAsset_append_only" BEFORE UPDATE OR DELETE ON "InvoiceAsset"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER "InvoiceItem_append_only" BEFORE UPDATE OR DELETE ON "InvoiceItem"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Un comprobante solo puede emitirse con el RUC del comercio dueño del pedido (RUC A nunca emite el pedido de B).
CREATE OR REPLACE FUNCTION invoice_guard() RETURNS trigger AS $$
DECLARE
  order_merchant uuid;
  profile_merchant uuid;
  related_order uuid;
BEGIN
  SELECT "merchantId" INTO order_merchant FROM "SellerOrder" WHERE id = NEW."sellerOrderId";
  IF order_merchant IS DISTINCT FROM NEW."merchantId" THEN
    RAISE EXCEPTION 'El comprobante debe pertenecer al comercio del pedido' USING ERRCODE = '23514';
  END IF;
  IF NEW."merchantTaxProfileId" IS NOT NULL THEN
    SELECT "merchantId" INTO profile_merchant FROM "MerchantTaxProfile" WHERE id = NEW."merchantTaxProfileId";
    IF profile_merchant IS DISTINCT FROM order_merchant THEN
      RAISE EXCEPTION 'El emisor (RUC) no corresponde al comercio del pedido' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW."relatedInvoiceId" IS NOT NULL THEN
    SELECT "sellerOrderId" INTO related_order FROM "Invoice" WHERE id = NEW."relatedInvoiceId";
    IF related_order IS DISTINCT FROM NEW."sellerOrderId" THEN
      RAISE EXCEPTION 'La nota de crédito debe corresponder al mismo pedido que el comprobante original' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- Una vez numerado, el comprobante no cambia de emisor, numeración ni importes (los errores se corrigen con notas).
  IF TG_OP = 'UPDATE' AND OLD."number" IS NOT NULL AND (
       NEW."number" IS DISTINCT FROM OLD."number" OR NEW."series" IS DISTINCT FROM OLD."series"
    OR NEW."merchantTaxProfileId" IS DISTINCT FROM OLD."merchantTaxProfileId" OR NEW."issuerRuc" IS DISTINCT FROM OLD."issuerRuc"
    OR NEW."type" IS DISTINCT FROM OLD."type" OR NEW."totalMinor" IS DISTINCT FROM OLD."totalMinor"
    OR NEW."taxMinor" IS DISTINCT FROM OLD."taxMinor" OR NEW."subtotalMinor" IS DISTINCT FROM OLD."subtotalMinor"
    OR NEW."recipientDocNumber" IS DISTINCT FROM OLD."recipientDocNumber" OR NEW."sellerOrderId" IS DISTINCT FROM OLD."sellerOrderId") THEN
    RAISE EXCEPTION 'Un comprobante numerado es inmutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "Invoice_guard" BEFORE INSERT OR UPDATE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION invoice_guard();

-- Un ítem devuelto debe pertenecer al pedido de la devolución.
CREATE OR REPLACE FUNCTION return_item_guard() RETURNS trigger AS $$
DECLARE
  item_order uuid;
  return_order uuid;
BEGIN
  SELECT "sellerOrderId" INTO item_order FROM "OrderItem" WHERE id = NEW."orderItemId";
  SELECT "sellerOrderId" INTO return_order FROM "Return" WHERE id = NEW."returnId";
  IF item_order IS DISTINCT FROM return_order THEN
    RAISE EXCEPTION 'El artículo devuelto no pertenece al pedido de la devolución' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "ReturnItem_guard" BEFORE INSERT ON "ReturnItem"
  FOR EACH ROW EXECUTE FUNCTION return_item_guard();
