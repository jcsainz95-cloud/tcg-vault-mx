-- §RASTREO-GUIAS-FUERA §3 (API_CONTRACT_RASTREO_GUIAS_FUERA). Solo esquema: sin pasos de datos, sin backfill, compatible hacia atrás.
-- REVERSA: el código anterior ignora las columnas; los CHECK ensanchados pueden quedarse.
ALTER TABLE "ShipmentRequest"
  ADD COLUMN IF NOT EXISTS "trackingCarrierCode" TEXT,
  ADD COLUMN IF NOT EXISTS "trackingFollowSince" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "externalTrackingRef" TEXT,
  ADD COLUMN IF NOT EXISTS "externalTrackingIssue" TEXT,
  ADD COLUMN IF NOT EXISTS "externalRegisteredAt" TIMESTAMP(3);

-- Los dos CHECK se ENSANCHAN (ninguna fila existente deja de cumplir).
ALTER TABLE "ShipmentRequest" DROP CONSTRAINT IF EXISTS "shipment_carrier_status_requires_provider";
ALTER TABLE "ShipmentRequest" ADD CONSTRAINT "shipment_carrier_status_requires_provider"
  CHECK ("carrierStatus" IS NULL OR "providerShipmentId" IS NOT NULL OR "trackingCarrierCode" IS NOT NULL);

ALTER TABLE "ShipmentRequest" DROP CONSTRAINT IF EXISTS "shipment_delivered_notice_skydropx_only";
ALTER TABLE "ShipmentRequest" ADD CONSTRAINT "shipment_delivered_notice_skydropx_only"
  CHECK ("deliveredNoticeSentAt" IS NULL OR ("labelSource" IS NOT NULL AND
    ("labelSource"::text IN ('skydropx', 'in_person') OR ("labelSource"::text = 'manual' AND "trackingCarrierCode" IS NOT NULL))));
