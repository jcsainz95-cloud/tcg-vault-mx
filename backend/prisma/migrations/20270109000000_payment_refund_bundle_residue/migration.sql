-- §BOVEDA-WA-ACC 2.6i (BWA-62) — residuo del paquete por invariante: columnas congeladas en la fila del reembolso de faltante.
-- ADITIVA: 3 columnas + 1 índice en "PaymentRefund". Sin DROP.
-- ROLLBACK:
-- DROP INDEX IF EXISTS "PaymentRefund_accBundleId_idx";
-- ALTER TABLE "PaymentRefund" DROP COLUMN IF EXISTS "carriesResidue", DROP COLUMN IF EXISTS "bundleUnits", DROP COLUMN IF EXISTS "accBundleId";
ALTER TABLE "PaymentRefund" ADD COLUMN "accBundleId" TEXT;
ALTER TABLE "PaymentRefund" ADD COLUMN "bundleUnits" INTEGER;
ALTER TABLE "PaymentRefund" ADD COLUMN "carriesResidue" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "PaymentRefund_accBundleId_idx" ON "PaymentRefund"("accBundleId");

-- Relleno IDEMPOTENTE de filas previas (`vacc-wmissing:` de un componente de paquete): paquete = su línea de pedido, unidades = `accessoryQty`,
-- residuo = importe ≠ q × floor(P/U) (U = Σ unidades colocadas del paquete). Solo toca filas aún sin `accBundleId`. La función no se ha
-- publicado: en producción son 0 filas.
UPDATE "PaymentRefund" pr
   SET "accBundleId" = pr."orderAccessoryLineId",
       "bundleUnits" = pr."accessoryQty",
       "carriesResidue" = (
         pr."amountCents" <> pr."accessoryQty" * (
           (SELECT oal."unitPriceCents" FROM "OrderAccessoryLine" oal WHERE oal.id = pr."orderAccessoryLineId")
           / GREATEST((SELECT COALESCE(SUM(i."quantity"), 0) FROM "VaultPlacementAccessoryItem" i WHERE i."orderAccessoryLineId" = pr."orderAccessoryLineId"), 1)))
 WHERE pr."idempotencyKey" LIKE 'vacc-wmissing:%'
   AND pr."accBundleId" IS NULL
   AND pr."accessoryQty" IS NOT NULL
   AND pr."orderAccessoryLineId" IS NOT NULL
   AND EXISTS (SELECT 1 FROM "VaultPlacementAccessoryItem" i2 WHERE i2."orderAccessoryLineId" = pr."orderAccessoryLineId" AND i2."bundleComponentId" IS NOT NULL);
