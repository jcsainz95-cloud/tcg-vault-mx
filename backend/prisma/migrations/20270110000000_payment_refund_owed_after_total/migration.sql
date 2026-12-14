-- §BOVEDA-WA-ACC 2.6j (BWA-63) — fila de faltante en vuelo al reembolso total: su dinero sigue debido si falla después.
-- ADITIVA: 1 columna en "PaymentRefund". Sin DROP. Filas previas: false (en vuelo antes del despliegue no se marcan).
-- ROLLBACK:
-- ALTER TABLE "PaymentRefund" DROP COLUMN IF EXISTS "owedAfterTotal";
ALTER TABLE "PaymentRefund" ADD COLUMN "owedAfterTotal" BOOLEAN NOT NULL DEFAULT false;

-- Corrección del relleno de 20270109000000 (BWA-67): el residuo se reconoce comparando el importe SIN comisión (amountCents − processingFeeCents)
-- con q × floor(P/U); antes se comparaba el importe CON comisión y marcaba residuo en toda fila con comisión. La sentencia es IDEMPOTENTE y
-- también es correcta para las filas que escribe el código (misma fórmula). Solo filas de componentes de paquete (ya con `accBundleId`).
UPDATE "PaymentRefund" pr
   SET "carriesResidue" = (
         pr."amountCents" - pr."processingFeeCents" <> pr."accessoryQty" * (
           (SELECT oal."unitPriceCents" FROM "OrderAccessoryLine" oal WHERE oal.id = pr."orderAccessoryLineId")
           / GREATEST((SELECT COALESCE(SUM(i."quantity"), 0) FROM "VaultPlacementAccessoryItem" i WHERE i."orderAccessoryLineId" = pr."orderAccessoryLineId"), 1)))
 WHERE pr."idempotencyKey" LIKE 'vacc-wmissing:%'
   AND pr."accBundleId" IS NOT NULL
   AND pr."accessoryQty" IS NOT NULL
   AND pr."orderAccessoryLineId" IS NOT NULL;
