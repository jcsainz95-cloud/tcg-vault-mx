-- §BOVEDA-WA-ACC §2.6b/§2.6c (QA 0d526eeb: VAC-1, B2, menor 5). ADITIVA: tabla y columnas nuevas, ensanchado de dos CHECK y un
-- CONSTRAINT TRIGGER. Cero UPDATE / DELETE sobre filas existentes; el único movimiento de datos es un INSERT ... SELECT que copia a la tabla
-- nueva las asignaciones que hoy viven en `ShipmentVaultAccessoryLine.custodyAllocation` (JSON) de las líneas aún no devueltas.
-- REVERSA (la corre `accessories-m73-refund-shapes.e2e-spec.ts` AC-B51 ANTES de la de `20270104000000_vault_accessories`; quitar el «-- » inicial).
-- Los dos CHECK ensanchados (`shipment_vault_accessory_line_quantity` ≥ 0 y `VaultPlacement_cancelled_seals_chk`) se dejan: son más laxos y
-- restaurarlos podría fallar con filas ya válidas bajo la regla nueva.
-- REVERSA:BEGIN
-- DROP TRIGGER IF EXISTS "vault_accessory_units_invariant_alloc" ON "ShipmentVaultAccessoryAllocation";
-- DROP TRIGGER IF EXISTS "vault_accessory_units_invariant_item" ON "VaultPlacementAccessoryItem";
-- DROP FUNCTION IF EXISTS vault_accessory_units_invariant_check();
-- DROP TABLE IF EXISTS "ShipmentVaultAccessoryAllocation";
-- ALTER TABLE "ShipmentVaultAccessoryLine" DROP CONSTRAINT IF EXISTS "shipment_vault_accessory_line_refund_state";
-- ALTER TABLE "ShipmentVaultAccessoryLine" DROP CONSTRAINT IF EXISTS "shipment_vault_accessory_line_refund_state_domain";
-- ALTER TABLE "ShipmentVaultAccessoryLine" DROP COLUMN IF EXISTS "refundState", DROP COLUMN IF EXISTS "refundedAt";
-- ALTER TABLE "VaultPlacementAccessoryItem" DROP CONSTRAINT IF EXISTS "vault_accessory_item_refunded";
-- ALTER TABLE "VaultPlacementAccessoryItem" DROP COLUMN IF EXISTS "refundedQty";
-- REVERSA:END

ALTER TABLE "VaultPlacementAccessoryItem" ADD COLUMN "refundedQty" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "VaultPlacementAccessoryItem" ADD CONSTRAINT "vault_accessory_item_refunded" CHECK ("refundedQty" >= 0);

ALTER TABLE "ShipmentVaultAccessoryLine" ADD COLUMN "refundState" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "shipment_vault_accessory_line_refund_state_domain" CHECK ("refundState" IN ('none', 'offered', 'refunded'));
ALTER TABLE "ShipmentVaultAccessoryLine" ADD COLUMN "refundedAt" TIMESTAMP(3);
-- una línea puede quedar en 0 si un reembolso total saca todas sus unidades (§2.6c); entonces se cierra con `returnedAt`.
ALTER TABLE "ShipmentVaultAccessoryLine" DROP CONSTRAINT IF EXISTS "shipment_vault_accessory_line_quantity";
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "shipment_vault_accessory_line_quantity" CHECK ("quantity" >= 0);
ALTER TABLE "ShipmentVaultAccessoryLine" ADD CONSTRAINT "shipment_vault_accessory_line_refund_state"
  CHECK (("refundState" = 'refunded') = ("refundedAt" IS NOT NULL));

CREATE TABLE "ShipmentVaultAccessoryAllocation" (
    "id" TEXT NOT NULL,
    "shipmentLineId" TEXT NOT NULL,
    "vaultItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "missingQty" INTEGER NOT NULL DEFAULT 0,
    "refundedQty" INTEGER NOT NULL DEFAULT 0,
    "returnedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ShipmentVaultAccessoryAllocation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ShipmentVaultAccessoryAllocation_shipmentLineId_idx" ON "ShipmentVaultAccessoryAllocation"("shipmentLineId");
CREATE INDEX "ShipmentVaultAccessoryAllocation_vaultItemId_idx" ON "ShipmentVaultAccessoryAllocation"("vaultItemId");
ALTER TABLE "ShipmentVaultAccessoryAllocation" ADD CONSTRAINT "ShipmentVaultAccessoryAllocation_shipmentLineId_fkey"
  FOREIGN KEY ("shipmentLineId") REFERENCES "ShipmentVaultAccessoryLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShipmentVaultAccessoryAllocation" ADD CONSTRAINT "ShipmentVaultAccessoryAllocation_vaultItemId_fkey"
  FOREIGN KEY ("vaultItemId") REFERENCES "VaultPlacementAccessoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShipmentVaultAccessoryAllocation" ADD CONSTRAINT "shipment_vault_accessory_allocation_qty"
  CHECK ("quantity" >= 0 AND "missingQty" >= 0 AND "refundedQty" >= 0 AND "missingQty" + "refundedQty" <= "quantity");

-- Copia de las asignaciones JSON de hoy (solo INSERT): una fila por elemento {itemId, qty} de cada línea no devuelta.
INSERT INTO "ShipmentVaultAccessoryAllocation" ("id", "shipmentLineId", "vaultItemId", "quantity", "missingQty")
SELECT gen_random_uuid()::text, l."id", e.elem->>'itemId', (e.elem->>'qty')::int, 0
  FROM "ShipmentVaultAccessoryLine" l
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(l."custodyAllocation") = 'array' THEN l."custodyAllocation" ELSE '[]'::jsonb END) AS e(elem)
 WHERE l."returnedAt" IS NULL
   AND EXISTS (SELECT 1 FROM "VaultPlacementAccessoryItem" i WHERE i."id" = e.elem->>'itemId')
   AND (e.elem->>'qty')::int >= 1;

-- Invariante de unidades (§2.6b), por fila de custodia: custodyQty + refundedQty + Σ asignaciones vivas ≤ quantity − missingQty.
-- DEFERRABLE INITIALLY DEFERRED: se comprueba al confirmar, así el orden de las escrituras dentro de la tx no importa.
CREATE OR REPLACE FUNCTION vault_accessory_units_invariant_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item_id text;
  over_by int;
BEGIN
  IF TG_TABLE_NAME = 'VaultPlacementAccessoryItem' THEN item_id := NEW."id"; ELSE item_id := NEW."vaultItemId"; END IF;
  SELECT i."custodyQty" + i."refundedQty" + COALESCE((SELECT SUM(a."quantity") FROM "ShipmentVaultAccessoryAllocation" a
                                                      WHERE a."vaultItemId" = i."id" AND a."returnedAt" IS NULL), 0)
         - (i."quantity" - i."missingQty")
    INTO over_by FROM "VaultPlacementAccessoryItem" i WHERE i."id" = item_id;
  IF over_by IS NOT NULL AND over_by > 0 THEN
    RAISE EXCEPTION 'vault_accessory_units_invariant: la fila % excede sus unidades en % (custodia + reembolsadas + retiros vivos)', item_id, over_by
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER "vault_accessory_units_invariant_item"
  AFTER INSERT OR UPDATE OF "custodyQty", "refundedQty", "missingQty", "quantity" ON "VaultPlacementAccessoryItem"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION vault_accessory_units_invariant_check();
CREATE CONSTRAINT TRIGGER "vault_accessory_units_invariant_alloc"
  AFTER INSERT OR UPDATE OF "quantity", "returnedAt", "vaultItemId" ON "ShipmentVaultAccessoryAllocation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION vault_accessory_units_invariant_check();

-- Menor 5 (§2.6c): un contracargo sobre una colocación `placed` CONSERVA placedAt/placedByUserId/locationId (historia de dónde se
-- guardaron las cartas). Solo `cancelReason = 'chargeback'` puede llevar sellos de colocación; las demás causas siguen sin ellos.
ALTER TABLE "VaultPlacement" DROP CONSTRAINT IF EXISTS "VaultPlacement_cancelled_seals_chk";
ALTER TABLE "VaultPlacement" ADD CONSTRAINT "VaultPlacement_cancelled_seals_chk"
  CHECK ("status" <> 'cancelled' OR (
    "cancelledAt" IS NOT NULL AND "cancelReason" IS NOT NULL
    AND ("cancelReason"::text = 'chargeback' OR ("placedAt" IS NULL AND "placedByUserId" IS NULL AND "locationId" IS NULL))));
