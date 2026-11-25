-- Un documento retirado (REMOVED) conserva su revisión previa (si la tuvo); solo ACCEPTED/REJECTED exigen revisor y fecha.
ALTER TABLE "SellerDocument" DROP CONSTRAINT "SellerDocument_review_chk";
ALTER TABLE "SellerDocument" ADD CONSTRAINT "SellerDocument_review_chk" CHECK (
  "status" = 'REMOVED' OR (("status" IN ('ACCEPTED', 'REJECTED')) = ("reviewedAt" IS NOT NULL))
);
