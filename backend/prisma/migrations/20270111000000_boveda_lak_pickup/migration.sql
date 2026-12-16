-- §BOVEDA-LAK (API_CONTRACT_BOVEDA_LAK §2.5) — recoger en Lak un retiro de bóveda. ADITIVA: 3 columnas en "ShipmentRequest" (enum "OrderFulfillment" reutilizado) + 1 CHECK.
-- Sin DROP ni UPDATE. Filas previas: fulfillment = 'ship' (DEFAULT), sellos NULL; el CHECK las cumple por construcción.
-- ROLLBACK:
-- ALTER TABLE "ShipmentRequest" DROP CONSTRAINT IF EXISTS "ShipmentRequest_pickup_lak_chk";
-- ALTER TABLE "ShipmentRequest" DROP COLUMN IF EXISTS "deliveredByUserId", DROP COLUMN IF EXISTS "pickupDeliveredAt", DROP COLUMN IF EXISTS "fulfillment";
ALTER TABLE "ShipmentRequest"
  ADD COLUMN "fulfillment" "OrderFulfillment" NOT NULL DEFAULT 'ship',
  ADD COLUMN "pickupDeliveredAt" TIMESTAMP(3),
  ADD COLUMN "deliveredByUserId" TEXT;

-- Recoger en Lak no tiene guía ni cobra envío: lo garantiza la base, no solo el servicio.
ALTER TABLE "ShipmentRequest"
  ADD CONSTRAINT "ShipmentRequest_pickup_lak_chk" CHECK ("fulfillment" <> 'pickup_lak' OR ("trackingNumber" IS NULL AND "shippingFeeCents" = 0));
