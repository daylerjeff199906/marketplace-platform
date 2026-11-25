-- AlterTable
ALTER TABLE "MediaAsset" ADD COLUMN "variantId" UUID;

-- CreateIndex
CREATE INDEX "MediaAsset_variantId_idx" ON "MediaAsset"("variantId");

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Una foto solo puede asignarse a una variante de SU propio producto (defensa en profundidad: la API ya lo valida).
CREATE OR REPLACE FUNCTION media_variant_same_product() RETURNS trigger AS $$
BEGIN
  IF NEW."variantId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "ProductVariant" v WHERE v.id = NEW."variantId" AND v."productId" = NEW."productId"
  ) THEN
    RAISE EXCEPTION 'La variante no pertenece al producto de la imagen' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MediaAsset_variant_guard" BEFORE INSERT OR UPDATE OF "variantId", "productId" ON "MediaAsset"
  FOR EACH ROW EXECUTE FUNCTION media_variant_same_product();
