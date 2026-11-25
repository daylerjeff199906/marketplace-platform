-- CreateEnum
CREATE TYPE "FulfillmentMethod" AS ENUM ('DELIVERY', 'PICKUP');

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN "weightGrams" INTEGER,
ADD COLUMN "lengthCm" INTEGER,
ADD COLUMN "widthCm" INTEGER,
ADD COLUMN "heightCm" INTEGER;

-- AlterTable
ALTER TABLE "ShippingRate" ADD COLUMN "baseWeightGrams" INTEGER,
ADD COLUMN "extraPerKgMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN "maxWeightGrams" INTEGER;

-- AlterTable
ALTER TABLE "Merchant" ADD COLUMN "pickupEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "pickupInstructions" TEXT,
ADD COLUMN "defaultItemWeightGrams" INTEGER NOT NULL DEFAULT 500;

-- AlterTable
ALTER TABLE "SellerOrder" ADD COLUMN "fulfillment" "FulfillmentMethod" NOT NULL DEFAULT 'DELIVERY',
ADD COLUMN "billableGrams" INTEGER,
ADD COLUMN "pickupSnapshot" JSONB;

-- Valores razonables: nunca negativos ni absurdos (la API ya valida; esto es defensa en profundidad).
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_dims_chk" CHECK (
  ("weightGrams" IS NULL OR ("weightGrams" > 0 AND "weightGrams" <= 1000000))
  AND ("lengthCm" IS NULL OR ("lengthCm" > 0 AND "lengthCm" <= 500))
  AND ("widthCm" IS NULL OR ("widthCm" > 0 AND "widthCm" <= 500))
  AND ("heightCm" IS NULL OR ("heightCm" > 0 AND "heightCm" <= 500))
);
ALTER TABLE "ShippingRate" ADD CONSTRAINT "ShippingRate_weight_chk" CHECK (
  ("baseWeightGrams" IS NULL OR ("baseWeightGrams" > 0 AND "baseWeightGrams" <= 1000000))
  AND "extraPerKgMinor" >= 0
  AND ("maxWeightGrams" IS NULL OR ("maxWeightGrams" > 0 AND "maxWeightGrams" <= 1000000))
);
ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_default_weight_chk" CHECK (
  "defaultItemWeightGrams" > 0 AND "defaultItemWeightGrams" <= 1000000
);
-- Un pedido de recojo guarda a dónde ir a retirarlo; uno a domicilio, no.
ALTER TABLE "SellerOrder" ADD CONSTRAINT "SellerOrder_pickup_chk" CHECK (
  ("fulfillment" = 'PICKUP') = ("pickupSnapshot" IS NOT NULL)
);
-- El recojo no cobra envío.
ALTER TABLE "SellerOrder" ADD CONSTRAINT "SellerOrder_pickup_free_chk" CHECK (
  "fulfillment" <> 'PICKUP' OR "shippingMinor" = 0
);
