-- §BAJA-ACEPTADA regla 6 (docs/API_CONTRACT_BAJA_ACEPTADA.md). SOLO DATOS; corre una vez al desplegar, sin correos.
-- «Fila mal»: baja aceptada, línea comprada, que guarda MÁS que lo aceptado. Solo en solicitudes vivas y sin pagar
-- (estado no terminal, `closedAt` y `paidAt` nulos). Solo se BAJA. Cada línea corregida deja su asiento; el total
-- aprobado queda como lo calcula el servidor (`countingLineWhere()`; nulo si ninguna línea cuenta).
-- Idempotente: la 2.ª corrida no encuentra filas mal.
-- Reintento: TODO el recorrido va en un solo bloque con `EXCEPTION`; ante interbloqueo o candado ocupado se deshace
-- entero (suelta sus candados de solicitud y de línea, y sus asientos) y se repite, hasta 5 intentos con 1 s entre
-- ellos. Nunca un bloque por solicitud: conservaría líneas ya tomadas y el ciclo volvería. Ningún otro error se
-- atrapa. Agotados los intentos NO aborta (el servidor no arrancaría): sin candados, deja un asiento `_deferred` por
-- cada solicitud que siga mal; las corrige `pay-spei` (regla 4) o `approve` (regla 1). Ese `INSERT` va en su propio
-- bloque con los mismos dos errores: si tampoco puede (p. ej. `AuditLog` tomado), termina sin error y sin rastro.
-- Límite de sentencia: `statement_timeout = 0` mientras corre y `RESET` al terminar, para que un límite de la base o del
-- rol no aborte el despliegue. Van como sentencias propias ANTES y DESPUÉS del `DO`: dentro no apagan el reloj de la
-- sentencia que ya corre.
-- Espera acotada: `lock_timeout` de 5 s, local a la transacción. Sin él, la rama `lock_not_available` dependía de un
-- ajuste de producción que nadie puede leer, y una línea retenida se esperaba sin límite. Va antes del `LOOP` y fuera
-- del bloque: vale para todos los intentos. Peor caso con una línea retenida: 5 esperas de 5 s + 4 pausas ≈ 29 s.
SET statement_timeout = 0;

DO $$
DECLARE
  r RECORD;
  attempt INT := 0;
  failed_state TEXT;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  LOOP
    attempt := attempt + 1;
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
      EXIT;
    EXCEPTION WHEN deadlock_detected OR lock_not_available THEN
      failed_state := SQLSTATE;
    END;

    IF attempt >= 5 THEN
      BEGIN
        INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "after")
        SELECT gen_random_uuid()::text, 'buylist.request.accepted_price_restore_deferred', 'SellRequest', s."id",
               jsonb_build_object('attempts', attempt, 'sqlstate', failed_state)
          FROM "SellRequest" s
         WHERE s."status" NOT IN ('pagada', 'rechazada', 'abandonada', 'expirada')
           AND s."paidAt" IS NULL
           AND s."closedAt" IS NULL
           AND EXISTS (
             SELECT 1 FROM "SellRequestItem" i
              WHERE i."sellRequestId" = s."id"
                AND i."revisionState" = 'accepted'
                AND i."itemStatus" IN ('aprobada', 'convertida_inventario')
                AND i."approvedPriceCents" > i."revisedPriceCents"
           );
      EXCEPTION WHEN deadlock_detected OR lock_not_available THEN
        NULL;
      END;
      EXIT;
    END IF;
    PERFORM pg_sleep(1);
  END LOOP;
END $$;

RESET statement_timeout;
