-- §BOVEDA-WA-ACC 2.6e (BWA-40) — monto de la oferta de faltante congelado al marcar. Aditiva (columna nullable + CHECK).
-- ROLLBACK:
-- ALTER TABLE "ShipmentVaultAccessoryLine" DROP CONSTRAINT IF EXISTS "ShipmentVaultAccessoryLine_offerCents_check";
-- ALTER TABLE "ShipmentVaultAccessoryLine" DROP COLUMN IF EXISTS "offerCents";
ALTER TABLE "ShipmentVaultAccessoryLine" ADD COLUMN "offerCents" INTEGER;
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "ShipmentVaultAccessoryLine_offerCents_check" CHECK ("offerCents" IS NULL OR "offerCents" >= 1);
