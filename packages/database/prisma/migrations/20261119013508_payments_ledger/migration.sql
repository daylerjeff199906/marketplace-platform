-- CreateEnum
CREATE TYPE "PaymentIntentStatus" AS ENUM ('CREATED', 'PENDING', 'APPROVED', 'FAILED', 'CANCELED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CHARGEBACK');

-- CreateEnum
CREATE TYPE "ConnectionStatus" AS ENUM ('CONNECTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "WebhookStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'QUARANTINED', 'FAILED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('PENDING', 'ACCRUED', 'PARTIALLY_REVERSED', 'REVERSED');

-- CreateEnum
CREATE TYPE "ReconciliationType" AS ENUM ('LATE_PAYMENT', 'AMOUNT_MISMATCH', 'MERCHANT_MISMATCH', 'UNKNOWN_CHARGE');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "LedgerAccountKind" AS ENUM ('PROVIDER_RECEIVABLE', 'MERCHANT_EXPECTED', 'PLATFORM_FEE_REVENUE');

-- CreateEnum
CREATE TYPE "LedgerSide" AS ENUM ('DEBIT', 'CREDIT');

-- CreateTable
CREATE TABLE "ProviderConnection" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "externalAccountId" TEXT NOT NULL,
    "accessTokenEnc" TEXT,
    "refreshTokenEnc" TEXT,
    "tokenExpiresAt" TIMESTAMPTZ(3),
    "status" "ConnectionStatus" NOT NULL DEFAULT 'CONNECTED',
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "connectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ProviderConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthState" (
    "id" UUID NOT NULL,
    "stateHash" TEXT NOT NULL,
    "merchantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentIntent" (
    "id" UUID NOT NULL,
    "sellerOrderId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "marketplaceFeeMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "status" "PaymentIntentStatus" NOT NULL DEFAULT 'CREATED',
    "externalChargeId" TEXT,
    "redirectUrl" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PaymentIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTransaction" (
    "id" UUID NOT NULL,
    "intentId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "externalPaymentId" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "refundedMinor" BIGINT NOT NULL DEFAULT 0,
    "providerFeeMinor" BIGINT,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "approvedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" UUID NOT NULL,
    "paymentTransactionId" UUID NOT NULL,
    "sellerOrderId" UUID NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "RefundStatus" NOT NULL,
    "providerRefundId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "requestedById" UUID NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookInbox" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "status" "WebhookStatus" NOT NULL DEFAULT 'RECEIVED',
    "note" TEXT,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),

    CONSTRAINT "WebhookInbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionRule" (
    "id" UUID NOT NULL,
    "merchantId" UUID,
    "categoryId" UUID,
    "rateBps" INTEGER NOT NULL,
    "fixedFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "validFrom" TIMESTAMPTZ(3) NOT NULL,
    "validTo" TIMESTAMPTZ(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CommissionRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Commission" (
    "id" UUID NOT NULL,
    "sellerOrderId" UUID NOT NULL,
    "ruleId" UUID,
    "ruleSnapshot" JSONB NOT NULL,
    "baseMinor" BIGINT NOT NULL,
    "rateBps" INTEGER NOT NULL,
    "fixedFeeMinor" BIGINT NOT NULL,
    "feeMinor" BIGINT NOT NULL,
    "reversedMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "CommissionStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Commission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationCase" (
    "id" UUID NOT NULL,
    "type" "ReconciliationType" NOT NULL,
    "status" "ReconciliationStatus" NOT NULL DEFAULT 'OPEN',
    "intentId" UUID,
    "webhookInboxId" UUID,
    "details" JSONB NOT NULL,
    "resolution" TEXT,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReconciliationCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" UUID NOT NULL,
    "kind" "LedgerAccountKind" NOT NULL,
    "ownerKey" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerJournal" (
    "id" UUID NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerJournal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" UUID NOT NULL,
    "journalId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "side" "LedgerSide" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FakeProviderCharge" (
    "id" UUID NOT NULL,
    "externalChargeId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "merchantId" UUID NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "marketplaceFeeMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "state" TEXT NOT NULL DEFAULT 'PENDING',
    "refundedMinor" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FakeProviderCharge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProviderConnection_merchantId_provider_status_idx" ON "ProviderConnection"("merchantId", "provider", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderConnection_merchantId_provider_externalAccountId_key" ON "ProviderConnection"("merchantId", "provider", "externalAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthState_stateHash_key" ON "OAuthState"("stateHash");

-- CreateIndex
CREATE INDEX "PaymentIntent_sellerOrderId_status_idx" ON "PaymentIntent"("sellerOrderId", "status");

-- CreateIndex
CREATE INDEX "PaymentIntent_status_updatedAt_idx" ON "PaymentIntent"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_provider_idempotencyKey_key" ON "PaymentIntent"("provider", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_provider_externalChargeId_key" ON "PaymentIntent"("provider", "externalChargeId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_intentId_key" ON "PaymentTransaction"("intentId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_provider_providerAccountId_externalPayme_key" ON "PaymentTransaction"("provider", "providerAccountId", "externalPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_idempotencyKey_key" ON "Refund"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Refund_sellerOrderId_idx" ON "Refund"("sellerOrderId");

-- CreateIndex
CREATE INDEX "WebhookInbox_status_receivedAt_idx" ON "WebhookInbox"("status", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookInbox_provider_accountId_eventId_key" ON "WebhookInbox"("provider", "accountId", "eventId");

-- CreateIndex
CREATE INDEX "CommissionRule_isActive_validFrom_idx" ON "CommissionRule"("isActive", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "Commission_sellerOrderId_key" ON "Commission"("sellerOrderId");

-- CreateIndex
CREATE INDEX "ReconciliationCase_status_createdAt_idx" ON "ReconciliationCase"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ReconciliationCase_intentId_idx" ON "ReconciliationCase"("intentId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_kind_ownerKey_currency_key" ON "LedgerAccount"("kind", "ownerKey", "currency");

-- CreateIndex
CREATE INDEX "LedgerJournal_createdAt_idx" ON "LedgerJournal"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerJournal_sourceType_sourceId_key" ON "LedgerJournal"("sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "LedgerEntry_journalId_idx" ON "LedgerEntry"("journalId");

-- CreateIndex
CREATE INDEX "LedgerEntry_accountId_createdAt_idx" ON "LedgerEntry"("accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FakeProviderCharge_externalChargeId_key" ON "FakeProviderCharge"("externalChargeId");

-- CreateIndex
CREATE UNIQUE INDEX "FakeProviderCharge_idempotencyKey_key" ON "FakeProviderCharge"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "ProviderConnection" ADD CONSTRAINT "ProviderConnection_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentTransactionId_fkey" FOREIGN KEY ("paymentTransactionId") REFERENCES "PaymentTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commission" ADD CONSTRAINT "Commission_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commission" ADD CONSTRAINT "Commission_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "CommissionRule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationCase" ADD CONSTRAINT "ReconciliationCase_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationCase" ADD CONSTRAINT "ReconciliationCase_webhookInboxId_fkey" FOREIGN KEY ("webhookInboxId") REFERENCES "WebhookInbox"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationCase" ADD CONSTRAINT "ReconciliationCase_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "LedgerJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- Restricciones que Prisma no modela (Fase 4)
-- ============================================================================

-- Un pedido tiene como máximo UN intento de pago abierto; los fallidos/cancelados no cuentan.
CREATE UNIQUE INDEX "PaymentIntent_one_open_per_order_idx" ON "PaymentIntent" ("sellerOrderId") WHERE "status" IN ('CREATED', 'PENDING');

-- Dinero: céntimos enteros, PEN, comisión nunca mayor al cobro, reembolsos nunca mayores a lo cobrado.
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_amounts_chk"
  CHECK ("amountMinor" > 0 AND "marketplaceFeeMinor" >= 0 AND "marketplaceFeeMinor" <= "amountMinor" AND "currency" = 'PEN');
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_amounts_chk"
  CHECK ("amountMinor" > 0 AND "refundedMinor" >= 0 AND "refundedMinor" <= "amountMinor"
         AND ("providerFeeMinor" IS NULL OR "providerFeeMinor" >= 0) AND "currency" = 'PEN');
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_amount_chk" CHECK ("amountMinor" > 0);
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_rate_chk"
  CHECK ("rateBps" BETWEEN 0 AND 5000 AND "fixedFeeMinor" >= 0 AND ("validTo" IS NULL OR "validTo" > "validFrom"));
ALTER TABLE "Commission" ADD CONSTRAINT "Commission_amounts_chk"
  CHECK ("baseMinor" >= 0 AND "feeMinor" >= 0 AND "feeMinor" <= "baseMinor"
         AND "reversedMinor" >= 0 AND "reversedMinor" <= "feeMinor" AND "rateBps" BETWEEN 0 AND 5000);
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_amount_chk" CHECK ("amountMinor" > 0);
ALTER TABLE "FakeProviderCharge" ADD CONSTRAINT "FakeProviderCharge_amounts_chk"
  CHECK ("amountMinor" > 0 AND "refundedMinor" >= 0 AND "refundedMinor" <= "amountMinor");

-- Libro contable inmutable (invariante 11): se corrige con un asiento compensatorio, nunca editando.
CREATE TRIGGER "LedgerJournal_append_only" BEFORE UPDATE OR DELETE ON "LedgerJournal"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER "LedgerEntry_append_only" BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Partida doble: cada asiento tiene al menos 2 líneas y sum(débitos) = sum(créditos). Se verifica al CONFIRMAR la
-- transacción (diferido), de modo que un bug de aplicación no puede dejar un asiento descuadrado.
CREATE OR REPLACE FUNCTION ledger_journal_balanced() RETURNS trigger AS $$
DECLARE
  jid uuid;
  debits bigint;
  credits bigint;
  lines integer;
BEGIN
  IF TG_TABLE_NAME = 'LedgerJournal' THEN
    jid := NEW."id";
  ELSE
    jid := NEW."journalId";
  END IF;
  SELECT COALESCE(SUM("amountMinor") FILTER (WHERE "side" = 'DEBIT'), 0),
         COALESCE(SUM("amountMinor") FILTER (WHERE "side" = 'CREDIT'), 0),
         COUNT(*)
    INTO debits, credits, lines
    FROM "LedgerEntry" WHERE "journalId" = jid;
  IF lines < 2 OR debits <> credits THEN
    RAISE EXCEPTION 'Asiento % descuadrado: débitos % <> créditos % (% líneas)', jid, debits, credits, lines
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "LedgerEntry_balanced" AFTER INSERT ON "LedgerEntry"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_journal_balanced();
CREATE CONSTRAINT TRIGGER "LedgerJournal_balanced" AFTER INSERT ON "LedgerJournal"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_journal_balanced();

-- Las entradas de un asiento deben ser de la misma moneda (PEN): las cuentas llevan la moneda y se crean por moneda.
CREATE INDEX "PaymentIntent_provider_status_idx" ON "PaymentIntent" ("provider", "status");
