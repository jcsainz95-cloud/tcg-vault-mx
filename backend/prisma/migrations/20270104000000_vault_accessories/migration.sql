-- §BOVEDA-WA-ACC (docs/API_CONTRACT_BOVEDA_WA_ACC.md §2.3, BWA-15/16/18/19) — accesorios en bóveda. ADITIVA: solo CREATE / ADD COLUMN /
-- ensanchar un CHECK y reemplazar un trigger; cero UPDATE / DELETE sobre filas existentes (las filas actuales cumplen todo lo nuevo:
-- los CHECK nuevos viven en tablas nuevas y el ensanchado de `PaymentRefund_item_missing_chk` solo AGREGA una forma admitida).
--
-- ============================================ REVERSA (documentada, NO automática) ============================================
-- Solo si NINGÚN accesorio se ha vendido a bóveda (`SELECT count(*) FROM "VaultPlacementAccessoryItem"` = 0): si no, ⛔ NO se revierte
-- (borraría la custodia de los clientes); se desactivan los accesorios y se dejan las tablas. Con 0 filas, el bloque de abajo ENTERO
-- (entre los marcadores; quitar el «-- » inicial de cada línea). Lo ejecuta tal cual `accessories-m73-refund-shapes.e2e-spec.ts` (AC-B51)
-- antes de la reversa de M-73, porque las tablas de aquí dependen de las de M-73.
-- REVERSA:BEGIN
-- DROP TRIGGER IF EXISTS "vault_placement_status_custody" ON "VaultPlacement";
-- DROP FUNCTION IF EXISTS vault_placement_status_custody_check();
-- ALTER TABLE "PaymentRefund" DROP CONSTRAINT IF EXISTS "payment_refund_vault_accessory_item";
-- ALTER TABLE "PaymentRefund" DROP CONSTRAINT IF EXISTS "PaymentRefund_item_missing_chk";
-- ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_item_missing_chk"
--   CHECK (("kind"::text = 'item_missing') = (
--     "missingReason" IS NOT NULL AND (
--       ("orderItemId" IS NOT NULL AND "shipmentItemId" IS NOT NULL
--         AND "orderAccessoryLineId" IS NULL AND "shipmentAccessoryLineId" IS NULL)
--       OR
--       ("orderAccessoryLineId" IS NOT NULL AND "shipmentAccessoryLineId" IS NOT NULL
--         AND "orderItemId" IS NULL AND "shipmentItemId" IS NULL))));
-- ALTER TABLE "PaymentRefund" DROP CONSTRAINT IF EXISTS "PaymentRefund_vaultPlacementAccessoryItemId_fkey";
-- DROP INDEX IF EXISTS "PaymentRefund_vaultPlacementAccessoryItemId_key";
-- ALTER TABLE "PaymentRefund" DROP COLUMN IF EXISTS "vaultPlacementAccessoryItemId";
-- DROP TABLE IF EXISTS "ShipmentVaultAccessoryLine", "VaultPlacementAccessoryItem";
-- DROP FUNCTION IF EXISTS vault_accessory_item_custody_check();
-- CREATE OR REPLACE FUNCTION order_accessory_line_direct_ship_check() RETURNS trigger LANGUAGE plpgsql AS $$
-- BEGIN
--   IF NOT EXISTS (SELECT 1 FROM "Order" o WHERE o."id" = NEW."orderId" AND o."fulfillmentMode"::text = 'direct_ship') THEN
--     RAISE EXCEPTION 'order_accessory_line_direct_ship: el pedido % no es direct_ship (I-AC-4)', NEW."orderId" USING ERRCODE = 'check_violation';
--   END IF;
--   RETURN NULL;
-- END
-- $$;
-- DROP TRIGGER IF EXISTS "order_accessory_line_direct_ship" ON "OrderAccessoryLine";
-- CREATE CONSTRAINT TRIGGER "order_accessory_line_direct_ship" AFTER INSERT OR UPDATE OF "orderId" ON "OrderAccessoryLine"
--   FOR EACH ROW EXECUTE FUNCTION order_accessory_line_direct_ship_check();
-- DELETE FROM "_prisma_migrations" WHERE migration_name = '20270104000000_vault_accessories';
-- REVERSA:END
-- ===============================================================================================================================

-- AlterTable
ALTER TABLE "PaymentRefund" ADD COLUMN "vaultPlacementAccessoryItemId" TEXT;

-- CreateTable
CREATE TABLE "VaultPlacementAccessoryItem" (
    "id" TEXT NOT NULL,
    "placementId" TEXT NOT NULL,
    "orderAccessoryLineId" TEXT NOT NULL,
    "bundleComponentId" TEXT,
    "accessoryId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "prepStatus" "PreparationItemStatus" NOT NULL DEFAULT 'pending',
    "missingQty" INTEGER NOT NULL DEFAULT 0,
    "missingReason" "MissingReason",
    "prepMarkedAt" TIMESTAMP(3),
    "prepMarkedByUserId" TEXT,
    "custodyQty" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VaultPlacementAccessoryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentVaultAccessoryLine" (
    "id" TEXT NOT NULL,
    "shipmentRequestId" TEXT NOT NULL,
    "accessoryId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "prepStatus" "PreparationItemStatus" NOT NULL DEFAULT 'pending',
    "missingQty" INTEGER NOT NULL DEFAULT 0,
    "missingReason" "MissingReason",
    "prepMarkedAt" TIMESTAMP(3),
    "prepMarkedByUserId" TEXT,
    "custodyAllocation" JSONB NOT NULL DEFAULT '[]',
    "returnedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentVaultAccessoryLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VaultPlacementAccessoryItem_placementId_idx" ON "VaultPlacementAccessoryItem"("placementId");
CREATE INDEX "VaultPlacementAccessoryItem_accessoryId_idx" ON "VaultPlacementAccessoryItem"("accessoryId");
CREATE INDEX "ShipmentVaultAccessoryLine_shipmentRequestId_idx" ON "ShipmentVaultAccessoryLine"("shipmentRequestId");
CREATE INDEX "ShipmentVaultAccessoryLine_accessoryId_idx" ON "ShipmentVaultAccessoryLine"("accessoryId");
CREATE UNIQUE INDEX "PaymentRefund_vaultPlacementAccessoryItemId_key" ON "PaymentRefund"("vaultPlacementAccessoryItemId");

-- Únicos PARCIALES (BWA-6/19): un renglón suelto ⇒ UNA fila; un componente de paquete ⇒ UNA fila. `createMany … skipDuplicates`
-- (ON CONFLICT DO NOTHING sin objetivo) los respeta ⇒ el reintento del webhook no duplica.
CREATE UNIQUE INDEX "VaultPlacementAccessoryItem_line_loose_key" ON "VaultPlacementAccessoryItem"("orderAccessoryLineId") WHERE "bundleComponentId" IS NULL;
CREATE UNIQUE INDEX "VaultPlacementAccessoryItem_component_key" ON "VaultPlacementAccessoryItem"("bundleComponentId") WHERE "bundleComponentId" IS NOT NULL;

-- AddForeignKey
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_vaultPlacementAccessoryItemId_fkey" FOREIGN KEY ("vaultPlacementAccessoryItemId") REFERENCES "VaultPlacementAccessoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VaultPlacementAccessoryItem" ADD CONSTRAINT "VaultPlacementAccessoryItem_placementId_fkey" FOREIGN KEY ("placementId") REFERENCES "VaultPlacement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VaultPlacementAccessoryItem" ADD CONSTRAINT "VaultPlacementAccessoryItem_orderAccessoryLineId_fkey" FOREIGN KEY ("orderAccessoryLineId") REFERENCES "OrderAccessoryLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VaultPlacementAccessoryItem" ADD CONSTRAINT "VaultPlacementAccessoryItem_bundleComponentId_fkey" FOREIGN KEY ("bundleComponentId") REFERENCES "OrderEnergyBundleComponent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VaultPlacementAccessoryItem" ADD CONSTRAINT "VaultPlacementAccessoryItem_accessoryId_fkey" FOREIGN KEY ("accessoryId") REFERENCES "Accessory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "ShipmentVaultAccessoryLine_shipmentRequestId_fkey" FOREIGN KEY ("shipmentRequestId") REFERENCES "ShipmentRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "ShipmentVaultAccessoryLine_accessoryId_fkey" FOREIGN KEY ("accessoryId") REFERENCES "Accessory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---- CHECKs (BWA-9/16): enteros y coherencia del faltante y de la custodia ----
ALTER TABLE "VaultPlacementAccessoryItem" ADD CONSTRAINT "vault_accessory_item_quantity" CHECK ("quantity" >= 1);
ALTER TABLE "VaultPlacementAccessoryItem" ADD CONSTRAINT "vault_accessory_item_missing"
  CHECK ("missingQty" >= 0 AND "missingQty" <= "quantity"
    AND (("prepStatus"::text = 'missing') = ("missingQty" >= 1 AND "missingReason" IS NOT NULL))
    AND ("prepStatus"::text = 'missing' OR ("missingQty" = 0 AND "missingReason" IS NULL)));
ALTER TABLE "VaultPlacementAccessoryItem" ADD CONSTRAINT "vault_accessory_item_custody"
  CHECK ("custodyQty" >= 0 AND "custodyQty" <= "quantity" - "missingQty");
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "shipment_vault_accessory_line_quantity" CHECK ("quantity" >= 1);
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "shipment_vault_accessory_line_missing"
  CHECK ("missingQty" >= 0 AND "missingQty" <= "quantity"
    AND (("prepStatus"::text = 'missing') = ("missingQty" >= 1 AND "missingReason" IS NOT NULL))
    AND ("prepStatus"::text = 'missing' OR ("missingQty" = 0 AND "missingReason" IS NULL)));

-- `custodyQty = 0` mientras el placement no esté `placed` (BWA-9): es un CHECK entre tablas ⇒ CONSTRAINT TRIGGER (no diferible),
-- por los dos lados: la fila de custodia y el estado de la colocación.
CREATE OR REPLACE FUNCTION vault_accessory_item_custody_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."custodyQty" > 0 AND NOT EXISTS (
    SELECT 1 FROM "VaultPlacement" p WHERE p."id" = NEW."placementId" AND p."status"::text = 'placed'
  ) THEN
    RAISE EXCEPTION 'vault_accessory_item_custody: custodyQty > 0 con la colocación % no colocada', NEW."placementId"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER "vault_accessory_item_custody_placed"
  AFTER INSERT OR UPDATE OF "custodyQty", "placementId" ON "VaultPlacementAccessoryItem"
  FOR EACH ROW EXECUTE FUNCTION vault_accessory_item_custody_check();

CREATE OR REPLACE FUNCTION vault_placement_status_custody_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status"::text <> 'placed' AND EXISTS (
    SELECT 1 FROM "VaultPlacementAccessoryItem" i WHERE i."placementId" = NEW."id" AND i."custodyQty" > 0
  ) THEN
    RAISE EXCEPTION 'vault_placement_status_custody: la colocación % deja de estar placed con custodia de accesorios', NEW."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER "vault_placement_status_custody"
  AFTER UPDATE OF "status" ON "VaultPlacement"
  FOR EACH ROW EXECUTE FUNCTION vault_placement_status_custody_check();

-- ---- PaymentRefund: el faltante de un accesorio de bóveda es una 3.ª forma de `item_missing` ----
-- (ensancha `PaymentRefund_item_missing_chk` de M-73; las filas existentes cumplen las dos formas de antes, que se conservan).
ALTER TABLE "PaymentRefund" DROP CONSTRAINT IF EXISTS "PaymentRefund_item_missing_chk";
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_item_missing_chk"
  CHECK (("kind"::text = 'item_missing') = (
    "missingReason" IS NOT NULL AND (
      ("orderItemId" IS NOT NULL AND "shipmentItemId" IS NOT NULL
        AND "orderAccessoryLineId" IS NULL AND "shipmentAccessoryLineId" IS NULL AND "vaultPlacementAccessoryItemId" IS NULL)
      OR
      ("orderAccessoryLineId" IS NOT NULL AND "shipmentAccessoryLineId" IS NOT NULL
        AND "orderItemId" IS NULL AND "shipmentItemId" IS NULL AND "vaultPlacementAccessoryItemId" IS NULL)
      OR
      ("orderAccessoryLineId" IS NOT NULL AND "vaultPlacementAccessoryItemId" IS NOT NULL
        AND "orderItemId" IS NULL AND "shipmentItemId" IS NULL AND "shipmentAccessoryLineId" IS NULL))));
ALTER TABLE "PaymentRefund" DROP CONSTRAINT IF EXISTS "payment_refund_vault_accessory_item";
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "payment_refund_vault_accessory_item"
  CHECK ("vaultPlacementAccessoryItemId" IS NULL OR ("orderAccessoryLineId" IS NOT NULL AND "kind"::text = 'item_missing'));

-- ---- I-AC-4 reabierto (BWA-18): el renglón de accesorio vive en `direct_ship` O en `vault`. En `vault`, un paquete de energías
-- exige `deckOrderItemIds` NO vacío y TODOS `OrderItem` de la MISMA orden. `direct_ship` conserva su regla de M-73 (sin cambio).
CREATE OR REPLACE FUNCTION order_accessory_line_direct_ship_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  mode text;
BEGIN
  SELECT o."fulfillmentMode"::text INTO mode FROM "Order" o WHERE o."id" = NEW."orderId";
  IF mode IS NULL OR mode NOT IN ('direct_ship', 'vault') THEN
    RAISE EXCEPTION 'order_accessory_line_direct_ship: el pedido % no es direct_ship ni vault (I-AC-4)', NEW."orderId"
      USING ERRCODE = 'check_violation';
  END IF;
  IF mode = 'vault' AND NEW."kind"::text = 'energy_bundle' THEN
    IF COALESCE(array_length(NEW."deckOrderItemIds", 1), 0) = 0
       OR EXISTS (
         SELECT 1 FROM unnest(NEW."deckOrderItemIds") AS d(id)
          WHERE NOT EXISTS (SELECT 1 FROM "OrderItem" oi WHERE oi."id" = d.id AND oi."orderId" = NEW."orderId")
       ) THEN
      RAISE EXCEPTION 'order_accessory_line_direct_ship: el paquete de la orden % (vault) exige deckOrderItemIds de la misma orden', NEW."orderId"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END
$$;
DROP TRIGGER IF EXISTS "order_accessory_line_direct_ship" ON "OrderAccessoryLine";
CREATE CONSTRAINT TRIGGER "order_accessory_line_direct_ship"
  AFTER INSERT OR UPDATE OF "orderId", "deckOrderItemIds", "kind" ON "OrderAccessoryLine"
  FOR EACH ROW EXECUTE FUNCTION order_accessory_line_direct_ship_check();
