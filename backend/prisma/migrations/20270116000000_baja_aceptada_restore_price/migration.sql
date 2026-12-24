-- §BAJA-ACEPTADA regla 6 (docs/API_CONTRACT_BAJA_ACEPTADA.md). SOLO DATOS; corre una vez al desplegar, sin correos.
-- «Fila mal»: baja aceptada, línea comprada, que guarda MÁS que lo aceptado. Solo en solicitudes vivas y sin pagar
-- (estado no terminal, `closedAt` y `paidAt` nulos). Solo se BAJA. Cada línea corregida deja su asiento; el total
-- aprobado queda como lo calcula el servidor (`countingLineWhere()`; nulo si ninguna línea cuenta).
-- Idempotente: la 2.ª corrida no encuentra filas mal.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT s."id" FROM "SellRequest" s
     WHERE s."status" NOT IN ('pagada', 'rechazada', 'abandonada', 'expirada')
       AND s."paidAt" IS NULL
       AND s."closedAt" IS NULL
       AND EXISTS (
         SELECT 1 FROM "SellRequestItem" i
          WHERE i."sellRequestId" = s."id"
            AND i."revisionState" = 'accepted'
            AND i."itemStatus" IN ('aprobada', 'convertida_inventario')
            AND i."approvedPriceCents" > i."revisedPriceCents"
       )
     ORDER BY s."id"
     FOR UPDATE
  LOOP
    WITH bad AS (
      SELECT "id", "approvedPriceCents" AS "oldCents"
        FROM "SellRequestItem"
       WHERE "sellRequestId" = r."id"
         AND "revisionState" = 'accepted'
         AND "itemStatus" IN ('aprobada', 'convertida_inventario')
         AND "approvedPriceCents" > "revisedPriceCents"
         FOR UPDATE
    ), fixed AS (
      UPDATE "SellRequestItem" i SET "approvedPriceCents" = i."revisedPriceCents"
        FROM bad
       WHERE i."id" = bad."id"
      RETURNING i."id", bad."oldCents", i."approvedPriceCents" AS "newCents"
    )
    INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "before", "after")
    SELECT gen_random_uuid()::text, 'buylist.item.accepted_price_restore', 'SellRequestItem', f."id",
           jsonb_build_object('approvedPriceCents', f."oldCents"),
           jsonb_build_object('approvedPriceCents', f."newCents", 'sellRequestId', r."id")
      FROM fixed f;

    UPDATE "SellRequest" SET "approvedTotalCents" = (
      SELECT SUM(c."approvedPriceCents") FROM "SellRequestItem" c
       WHERE c."sellRequestId" = r."id"
         AND c."approvedPriceCents" IS NOT NULL
         AND c."itemStatus" <> 'rechazada'
         AND (c."offerDecision" IS NULL OR c."offerDecision" <> 'skip')
    ) WHERE "id" = r."id";
  END LOOP;
END $$;
