-- AlterTable
ALTER TABLE "MediaAsset" ADD COLUMN "thumbKey" TEXT,
ADD COLUMN "mediumKey" TEXT,
ADD COLUMN "width" INTEGER,
ADD COLUMN "height" INTEGER;

-- Dimensiones coherentes si se informan.
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_dims_chk" CHECK (
  ("width" IS NULL AND "height" IS NULL) OR ("width" > 0 AND "height" > 0)
);
