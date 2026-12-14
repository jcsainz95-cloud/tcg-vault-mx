-- §BOVEDA-WA-ACC (2.6, BWA-23) — la caja de un RETIRO con accesorios. Aditiva: dos columnas nuevas con DEFAULT, un CHECK;
-- cero UPDATE/DELETE de filas existentes (ningún retiro previo eligió caja: `boxReview=false`, `boxSnapshot` nulo).
-- Reversa: ALTER TABLE "ShipmentRequest" DROP CONSTRAINT "shipment_box_review", DROP COLUMN "boxReview", DROP COLUMN "boxSnapshot";
ALTER TABLE "ShipmentRequest" ADD COLUMN IF NOT EXISTS "boxSnapshot" JSONB,
ADD COLUMN IF NOT EXISTS "boxReview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ShipmentRequest" DROP CONSTRAINT IF EXISTS "shipment_box_review";
ALTER TABLE "ShipmentRequest" ADD CONSTRAINT "shipment_box_review" CHECK (NOT "boxReview" OR "boxSnapshot" IS NOT NULL);
