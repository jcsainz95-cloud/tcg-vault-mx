-- §REFERENCIA-HERMANA §4/§5 (API_CONTRACT_REFERENCIA_HERMANA). SOLO DATOS: sin esquema, un bloque DO, sin RAISE, idempotente
-- (2.ª pasada: 0 cambios) y corre en base vacía. Sin datos personales: ids de carta/caso y cifras.
-- «Normal» = filas sin producto o de producto set_base/other. «Hermana» = producto stamped, promo, deck_exclusive o variant.
-- «Fila normal» excluye las que escribió «Aceptar» un caso (`resolvedPriceRefId` de casos accepted). «A ±10 %» = entre 0.9 y 1.1 veces.
-- REVERSA: revertir el código basta; la migración queda aplicada. Lo cerrado y borrado está en "AuditLog"
-- (`pricing.review.sibling_closed`: estado, base y propuesto previos; `pricing.review.sibling_accept_deleted`: la fila entera).
-- CONCURRENCIA (el servidor viejo sigue escribiendo). Una migración abortada o cortada deja al servidor sin arrancar, así que:
--  · nunca se ESPERA una fila: casos y filas con `FOR UPDATE … NOWAIT`; solo se asienta lo que `RETURNING` devuelve.
--  · todo o nada: ante candado ocupado o interbloqueo se deshacen cierre y borrado (se sueltan sus candados) y se reintenta
--    cada segundo hasta 75 s de reloj.
--  · agotado el plazo, UNA última pasada `SKIP LOCKED`: aplica lo libre por carta ENTERA (la carta con alguna candidata ocupada no
--    se toca) y deja un `pricing.review.sibling_deferred` por cada caso y fila que quedó.
--  · `lock_timeout` 5 s cubre los candados de tabla; diferidos y censo van cada uno en su bloque: si no pueden escribirse, termina
--    sin ese rastro. Sin `statement_timeout` durante el bloque (el de la base o el rol abortaría con `57014`).
SET statement_timeout = 0;

-- §REFERENCIA-HERMANA: un solo bloque. Candidatos definidos UNA vez (`case_from`, `row_where`); el texto es fijo, sin entradas.
DO $$
DECLARE
  -- Casos vigentes contaminados.
  case_from constant text := $q$
    FROM "PriceReviewCase" k
    WHERE k."status" IN ('open', 'kept') AND k."productType" = 'raw' AND k."cardProductId" IS NULL AND k."sealedProductId" IS NULL
      -- carta con producto normal
      AND EXISTS (SELECT 1 FROM "CardProduct" n WHERE n."cardId" = k."cardId" AND n."kind" IN ('set_base', 'other'))
      -- con fila de una hermana en la llave
      AND EXISTS (SELECT 1 FROM "PriceReference" s JOIN "CardProduct" sp ON sp."id" = s."cardProductId"
                  WHERE s."cardId" = k."cardId" AND s."productType" = 'raw' AND s."gradeKey" = k."gradeKey" AND s."finish" = k."finish"
                    AND s."refKind" = 'market' AND sp."kind" NOT IN ('set_base', 'other'))
      AND (
        k."baselineMxnCents" IS NULL
        -- ninguna fila normal queda a ±10 % de la base
        OR NOT EXISTS (SELECT 1 FROM "PriceReference" r LEFT JOIN "CardProduct" p ON p."id" = r."cardProductId"
                       WHERE r."cardId" = k."cardId" AND r."productType" = 'raw' AND r."gradeKey" = k."gradeKey" AND r."finish" = k."finish"
                         AND r."refKind" = 'market' AND (r."cardProductId" IS NULL OR p."kind" IN ('set_base', 'other'))
                         AND NOT EXISTS (SELECT 1 FROM "PriceReviewCase" a WHERE a."status" = 'accepted' AND a."resolvedPriceRefId" = r."id")
                         AND r."priceMxnCents" >= k."baselineMxnCents" * 0.9 AND r."priceMxnCents" <= k."baselineMxnCents" * 1.1)
        -- o (propuesto > 0) ninguna a ±10 % del propuesto
        OR (k."proposedMxnCents" > 0 AND NOT EXISTS (SELECT 1 FROM "PriceReference" r LEFT JOIN "CardProduct" p ON p."id" = r."cardProductId"
                       WHERE r."cardId" = k."cardId" AND r."productType" = 'raw' AND r."gradeKey" = k."gradeKey" AND r."finish" = k."finish"
                         AND r."refKind" = 'market' AND (r."cardProductId" IS NULL OR p."kind" IN ('set_base', 'other'))
                         AND NOT EXISTS (SELECT 1 FROM "PriceReviewCase" a WHERE a."status" = 'accepted' AND a."resolvedPriceRefId" = r."id")
                         AND r."priceMxnCents" >= k."proposedMxnCents" * 0.9 AND r."priceMxnCents" <= k."proposedMxnCents" * 1.1))
      )
  $q$;
  -- La fila que escribió «Aceptar» con la cifra de una hermana (sigue intacta: sin USD y no manual). «Precio a mano» no se toca.
  -- Sobre `"PriceReference" r` y `"PriceReviewCase" k`.
  row_where constant text := $q$
    k."status" = 'accepted' AND r."id" = k."resolvedPriceRefId"
      AND r."productType" = 'raw' AND r."refKind" = 'market' AND r."cardProductId" IS NULL
      AND r."priceUsdCents" IS NULL AND r."isManualOverride" = false AND r."source" <> 'manual'
      AND EXISTS (SELECT 1 FROM "CardProduct" n WHERE n."cardId" = r."cardId" AND n."kind" IN ('set_base', 'other'))
      -- a ±10 % de una hermana …
      AND EXISTS (SELECT 1 FROM "PriceReference" s JOIN "CardProduct" sp ON sp."id" = s."cardProductId"
                  WHERE s."cardId" = r."cardId" AND s."productType" = 'raw' AND s."gradeKey" = r."gradeKey" AND s."finish" = r."finish"
                    AND s."refKind" = 'market' AND sp."kind" NOT IN ('set_base', 'other')
                    AND s."priceMxnCents" >= r."priceMxnCents" * 0.9 AND s."priceMxnCents" <= r."priceMxnCents" * 1.1)
      -- … y de ninguna normal
      AND NOT EXISTS (SELECT 1 FROM "PriceReference" o LEFT JOIN "CardProduct" p ON p."id" = o."cardProductId"
                      WHERE o."cardId" = r."cardId" AND o."productType" = 'raw' AND o."gradeKey" = r."gradeKey" AND o."finish" = r."finish"
                        AND o."refKind" = 'market' AND (o."cardProductId" IS NULL OR p."kind" IN ('set_base', 'other'))
                        AND NOT EXISTS (SELECT 1 FROM "PriceReviewCase" a WHERE a."status" = 'accepted' AND a."resolvedPriceRefId" = o."id")
                        AND o."priceMxnCents" >= r."priceMxnCents" * 0.9 AND o."priceMxnCents" <= r."priceMxnCents" * 1.1)
  $q$;
  deadline timestamptz := clock_timestamp() + interval '75 seconds';
  attempts integer := 0;      -- intentos todo o nada
  final_pass boolean;
  done boolean := false;      -- un intento todo o nada entró completo
  state text;
  got_cases text[];           -- solo en la última pasada (NULL = todas)
  got_rows text[];
  busy_cards text[] := '{}';  -- cartas con alguna candidata que no se pudo tomar
  n_cases bigint;
  n_rows bigint;
  final_cases bigint := 0;
  final_rows bigint := 0;
  left_cases bigint := 0;
  left_rows bigint := 0;
BEGIN
  -- fuera de todo bloque con EXCEPTION: deshacer un intento no la revierte; `true` ⇒ solo esta transacción.
  PERFORM set_config('lock_timeout', '5s', true);

  LOOP
    final_pass := clock_timestamp() >= deadline;
    BEGIN
      IF final_pass THEN
        -- Primero TOMA lo libre y después enumera: lo no tomado marca su carta como ocupada.
        EXECUTE 'SELECT array(SELECT k."id" ' || case_from || ' ORDER BY k."id" FOR UPDATE OF k SKIP LOCKED)' INTO got_cases;
        EXECUTE 'SELECT array(SELECT r."id" FROM "PriceReference" r, "PriceReviewCase" k WHERE ' || row_where || ' FOR UPDATE OF r SKIP LOCKED)' INTO got_rows;
        EXECUTE 'SELECT array(SELECT k."cardId" ' || case_from || ' AND k."id" <> ALL($1))'
          ' || array(SELECT r."cardId" FROM "PriceReference" r, "PriceReviewCase" k WHERE ' || row_where || ' AND r."id" <> ALL($2))'
          INTO busy_cards USING got_cases, got_rows;
      END IF;

      -- 1) Cierre de casos.
      EXECUTE 'WITH locked AS (
          SELECT k."id", k."status", k."baselineMxnCents", k."proposedMxnCents", k."cardId", k."gradeKey", k."finish" '
        || case_from || ' AND ($1 IS NULL OR k."id" = ANY($1)) AND k."cardId" <> ALL($2)
          ORDER BY k."id"
          FOR UPDATE OF k NOWAIT
        ), closed AS (
          UPDATE "PriceReviewCase" u SET "status" = ''superseded'', "resolvedAction" = ''sibling_reference'', "resolvedAt" = CURRENT_TIMESTAMP
          FROM locked
          WHERE u."id" = locked."id"
          RETURNING u."id", u."status" AS "newStatus", u."resolvedAction", locked."status", locked."baselineMxnCents", locked."proposedMxnCents",
                    locked."cardId", locked."gradeKey", locked."finish"
        )
        INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "before", "after")
        SELECT gen_random_uuid()::text, ''pricing.review.sibling_closed'', ''PriceReviewCase'', c."id",
               jsonb_build_object(''status'', c."status", ''baselineMxnCents'', c."baselineMxnCents", ''proposedMxnCents'', c."proposedMxnCents"),
               jsonb_build_object(''cardId'', c."cardId", ''gradeKey'', c."gradeKey", ''finish'', c."finish", ''status'', c."newStatus", ''resolvedAction'', c."resolvedAction")
        FROM closed c'
        USING got_cases, busy_cards;
      GET DIAGNOSTICS n_cases = ROW_COUNT;

      -- 2) Las filas se toman sin esperar ANTES de borrarlas. Sentencias aparte: ven lo que un «Aceptar» ajeno confirmó entretanto.
      EXECUTE 'SELECT array(SELECT r."id" FROM "PriceReference" r, "PriceReviewCase" k WHERE ' || row_where
        || ' AND ($1 IS NULL OR r."id" = ANY($1)) AND r."cardId" <> ALL($2) FOR UPDATE OF r NOWAIT)'
        USING got_rows, busy_cards;
      EXECUTE 'WITH deleted AS (
          DELETE FROM "PriceReference" r
          USING "PriceReviewCase" k
          WHERE ' || row_where || ' AND ($1 IS NULL OR r."id" = ANY($1)) AND r."cardId" <> ALL($2)
          RETURNING r."id", r."cardId", r."productType", r."gradeKey", r."finish", r."source", r."priceMxnCents", r."capturedDate", r."evidenceDate", r."refKind",
                    k."id" AS "caseId"
        )
        INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "before", "after")
        SELECT gen_random_uuid()::text, ''pricing.review.sibling_accept_deleted'', ''PriceReference'', d."id",
               jsonb_build_object(''cardId'', d."cardId", ''productType'', d."productType", ''gradeKey'', d."gradeKey", ''finish'', d."finish", ''source'', d."source",
                                  ''priceMxnCents'', d."priceMxnCents", ''capturedDate'', d."capturedDate", ''evidenceDate'', d."evidenceDate", ''refKind'', d."refKind"),
               jsonb_build_object(''caseId'', d."caseId")
        FROM deleted d'
        USING got_rows, busy_cards;
      GET DIAGNOSTICS n_rows = ROW_COUNT;

      -- Las variables no se deshacen con el bloque: se asignan solo cuando entró entero.
      IF final_pass THEN
        final_cases := n_cases;
        final_rows := n_rows;
      ELSE
        done := true;
      END IF;
    EXCEPTION WHEN deadlock_detected OR lock_not_available THEN
      state := SQLSTATE;
    END;
    IF NOT final_pass THEN
      attempts := attempts + 1;
    END IF;
    EXIT WHEN done OR final_pass;
    PERFORM pg_sleep(1);
  END LOOP;

  -- Lo que quedó sin aplicar: se anota, sin tocarlo y sin pedir candados de fila.
  IF NOT done THEN
    BEGIN
      EXECUTE 'INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "after")
        SELECT gen_random_uuid()::text, ''pricing.review.sibling_deferred'', ''PriceReviewCase'', k."id", jsonb_build_object(''attempts'', $1, ''sqlstate'', $2) '
        || case_from || ' AND NOT EXISTS (SELECT 1 FROM "AuditLog" l WHERE l."action" = ''pricing.review.sibling_deferred'' AND l."entityId" = k."id")'
        USING attempts, state;
      EXECUTE 'INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "after")
        SELECT DISTINCT ON (r."id") gen_random_uuid()::text, ''pricing.review.sibling_deferred'', ''PriceReference'', r."id", jsonb_build_object(''attempts'', $1, ''sqlstate'', $2)
        FROM "PriceReference" r, "PriceReviewCase" k
        WHERE ' || row_where || ' AND NOT EXISTS (SELECT 1 FROM "AuditLog" l WHERE l."action" = ''pricing.review.sibling_deferred'' AND l."entityId" = r."id")'
        USING attempts, state;
    EXCEPTION WHEN deadlock_detected OR lock_not_available THEN
      NULL;
    END;
  END IF;

  -- 3) El censo (UNA fila, solo la primera vez).
  BEGIN
    -- contado sobre los datos (no sobre la bitácora): vale aunque el diferido no se haya podido anotar.
    IF NOT done THEN
      EXECUTE 'SELECT count(*) ' || case_from INTO left_cases;
      EXECUTE 'SELECT count(DISTINCT r."id") FROM "PriceReference" r, "PriceReviewCase" k WHERE ' || row_where INTO left_rows;
    END IF;
    INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "after")
    SELECT gen_random_uuid()::text, 'pricing.sibling_reference.census', 'Migration', '20270117000000_sibling_reference_cases',
      jsonb_build_object(
        'cardsWithNormalAndSister',
          (SELECT count(*) FROM "Card" c
           WHERE EXISTS (SELECT 1 FROM "CardProduct" n WHERE n."cardId" = c."id" AND n."kind" IN ('set_base', 'other'))
             AND EXISTS (SELECT 1 FROM "CardProduct" s WHERE s."cardId" = c."id" AND s."kind" NOT IN ('set_base', 'other'))),
        -- vigentes en esas cartas ANTES de cerrar = los que siguen vigentes + los cerrados aquí
        'liveCasesInThoseCards',
          (SELECT count(*) FROM "PriceReviewCase" k
           WHERE k."productType" = 'raw' AND k."cardProductId" IS NULL AND k."sealedProductId" IS NULL
             AND (k."status" IN ('open', 'kept') OR k."resolvedAction" = 'sibling_reference')
             AND EXISTS (SELECT 1 FROM "CardProduct" n WHERE n."cardId" = k."cardId" AND n."kind" IN ('set_base', 'other'))
             AND EXISTS (SELECT 1 FROM "CardProduct" s WHERE s."cardId" = k."cardId" AND s."kind" NOT IN ('set_base', 'other'))),
        'closedCases', (SELECT count(*) FROM "AuditLog" l WHERE l."action" = 'pricing.review.sibling_closed'),
        'closedCards', (SELECT count(DISTINCT l."after" ->> 'cardId') FROM "AuditLog" l WHERE l."action" = 'pricing.review.sibling_closed'),
        'acceptedCasesInThoseCards',
          (SELECT count(*) FROM "PriceReviewCase" k
           WHERE k."status" = 'accepted' AND k."productType" = 'raw' AND k."cardProductId" IS NULL AND k."sealedProductId" IS NULL
             AND EXISTS (SELECT 1 FROM "CardProduct" n WHERE n."cardId" = k."cardId" AND n."kind" IN ('set_base', 'other'))
             AND EXISTS (SELECT 1 FROM "CardProduct" s WHERE s."cardId" = k."cardId" AND s."kind" NOT IN ('set_base', 'other'))),
        'deletedAcceptRows', (SELECT count(*) FROM "AuditLog" l WHERE l."action" = 'pricing.review.sibling_accept_deleted'),
        -- piezas normales `listed` de esas cartas, y cuántas quedan sin NINGUNA fila normal
        'listedNormalPieces',
          (SELECT count(*) FROM "InventoryItem" i
           WHERE i."ownerType" = 'platform' AND i."status" = 'listed' AND i."productType" = 'raw'
             AND (i."cardProductId" IS NULL OR EXISTS (SELECT 1 FROM "CardProduct" p WHERE p."tcgplayerProductId" = i."cardProductId" AND p."kind" IN ('set_base', 'other')))
             AND EXISTS (SELECT 1 FROM "CardProduct" n WHERE n."cardId" = i."cardId" AND n."kind" IN ('set_base', 'other'))
             AND EXISTS (SELECT 1 FROM "CardProduct" s WHERE s."cardId" = i."cardId" AND s."kind" NOT IN ('set_base', 'other'))),
        'listedNormalPiecesWithoutPrice',
          (SELECT count(*) FROM "InventoryItem" i
           WHERE i."ownerType" = 'platform' AND i."status" = 'listed' AND i."productType" = 'raw'
             AND (i."cardProductId" IS NULL OR EXISTS (SELECT 1 FROM "CardProduct" p WHERE p."tcgplayerProductId" = i."cardProductId" AND p."kind" IN ('set_base', 'other')))
             AND EXISTS (SELECT 1 FROM "CardProduct" n WHERE n."cardId" = i."cardId" AND n."kind" IN ('set_base', 'other'))
             AND EXISTS (SELECT 1 FROM "CardProduct" s WHERE s."cardId" = i."cardId" AND s."kind" NOT IN ('set_base', 'other'))
             AND NOT EXISTS (SELECT 1 FROM "PriceReference" r LEFT JOIN "CardProduct" p ON p."id" = r."cardProductId"
                             WHERE r."cardId" = i."cardId" AND r."productType" = 'raw' AND r."gradeKey" = 'raw:NM' AND r."finish" = i."finish"
                               AND r."refKind" = 'market' AND (r."cardProductId" IS NULL OR p."kind" IN ('set_base', 'other')))),
        -- la excepción de la regla: cartas SIN producto normal con piezas `listed` (todas, y las que además tienen una hermana)
        'cardsWithoutNormalProductWithListed',
          (SELECT count(DISTINCT i."cardId") FROM "InventoryItem" i
           WHERE i."ownerType" = 'platform' AND i."status" = 'listed' AND i."productType" = 'raw'
             AND NOT EXISTS (SELECT 1 FROM "CardProduct" n WHERE n."cardId" = i."cardId" AND n."kind" IN ('set_base', 'other'))),
        'cardsWithSisterWithoutNormalWithListed',
          (SELECT count(DISTINCT i."cardId") FROM "InventoryItem" i
           WHERE i."ownerType" = 'platform' AND i."status" = 'listed' AND i."productType" = 'raw'
             AND NOT EXISTS (SELECT 1 FROM "CardProduct" n WHERE n."cardId" = i."cardId" AND n."kind" IN ('set_base', 'other'))
             AND EXISTS (SELECT 1 FROM "CardProduct" s WHERE s."cardId" = i."cardId")),
        -- corregidos en la última pasada (ya contados en `closedCases` / `deletedAcceptRows`)
        'finalPassCases', final_cases,
        'finalPassRows', final_rows,
        -- lo que quedó SIN aplicar por candados ajenos (debe ser 0)
        'deferredCases', left_cases,
        'deferredRows', left_rows
      )
    WHERE NOT EXISTS (SELECT 1 FROM "AuditLog" l WHERE l."action" = 'pricing.sibling_reference.census');
  EXCEPTION WHEN deadlock_detected OR lock_not_available THEN
    NULL;
  END;
END $$;

RESET statement_timeout;
