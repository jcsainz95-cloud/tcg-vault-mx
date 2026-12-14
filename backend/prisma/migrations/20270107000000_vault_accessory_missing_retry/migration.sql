-- §BOVEDA-WA-ACC §2.6d (BWA-33..38; QA c201cb9a). ADITIVA: tres columnas nuevas y un CHECK ensanchado. Cero UPDATE / DELETE / INSERT de filas.
--  - `ShipmentVaultAccessoryLine.refundAttempt` (intento de `refund-missing`; el 0 conserva la llave de 2.6) y `lastAttemptFailed`
--    (el último intento fracasó de forma definitiva ⇒ «Falló, reintenta»).
--  - `refundState` admite `closed` (el reembolso total ya devolvió lo que quedaba, faltantes incluidos).
--  - `ShipmentRequest.cancelReason` (`emptied_by_refund` = el reembolso total lo dejó sin unidades; null en los demás).
-- REVERSA (la corre `accessories-m73-refund-shapes.e2e-spec.ts` AC-B51 ANTES de la de `20270106000000_vault_accessory_allocation`; quitar el «-- » inicial).
-- El CHECK ensanchado se deja (es más laxo; restaurarlo podría fallar con filas `closed`).
-- REVERSA:BEGIN
-- ALTER TABLE "ShipmentRequest" DROP COLUMN IF EXISTS "cancelReason";
-- ALTER TABLE "ShipmentVaultAccessoryLine" DROP CONSTRAINT IF EXISTS "shipment_vault_accessory_line_refund_attempt";
-- ALTER TABLE "ShipmentVaultAccessoryLine" DROP COLUMN IF EXISTS "lastAttemptFailed", DROP COLUMN IF EXISTS "refundAttempt";
-- REVERSA:END

ALTER TABLE "ShipmentVaultAccessoryLine" ADD COLUMN "refundAttempt" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ShipmentVaultAccessoryLine" ADD COLUMN "lastAttemptFailed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "shipment_vault_accessory_line_refund_attempt" CHECK ("refundAttempt" >= 0);
ALTER TABLE "ShipmentVaultAccessoryLine" DROP CONSTRAINT IF EXISTS "shipment_vault_accessory_line_refund_state_domain";
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "shipment_vault_accessory_line_refund_state_domain" CHECK ("refundState" IN ('none', 'offered', 'refunded', 'closed'));
ALTER TABLE "ShipmentRequest" ADD COLUMN "cancelReason" TEXT;
