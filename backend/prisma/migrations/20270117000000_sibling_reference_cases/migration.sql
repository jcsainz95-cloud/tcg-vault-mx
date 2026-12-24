-- §REFERENCIA-HERMANA §4/§5 (API_CONTRACT_REFERENCIA_HERMANA). SOLO DATOS: sin esquema, un bloque DO, sin RAISE, idempotente
-- (2.ª pasada: 0 cambios) y corre en base vacía. Sin datos personales: ids de carta/caso y cifras.
-- «Normal» = filas sin producto o de producto set_base/other. «Hermana» = producto stamped, promo, deck_exclusive o variant.
-- «Fila normal» excluye las que escribió «Aceptar» un caso (`resolvedPriceRefId` de casos accepted). «A ±10 %» = entre 0.9 y 1.1 veces.
-- REVERSA: revertir el código basta; la migración queda aplicada. Lo cerrado y borrado está en "AuditLog"
-- (`pricing.review.sibling_closed`: estado, base y propuesto previos; `pricing.review.sibling_accept_deleted`: la fila entera).
-- CONCURRENCIA (el servidor viejo sigue escribiendo): los casos se bloquean (`FOR UPDATE`, por id) antes de cerrarlos y SOLO se asienta lo que
-- `RETURNING` devuelve. Cierre y borrado van juntos; ante interbloqueo o candado ocupado (espera 5 s) se deshacen los dos y se reintenta,
-- 12 veces con 1 s de pausa (≈71 s). Agotados NO aborta (el servidor no arrancaría): deja `pricing.review.sibling_deferred` y sigue.
DO $$
DECLARE
  done boolean := false;
  state text;
BEGIN
  -- fuera del bloque con EXCEPTION: deshacer un intento no la revierte; `true` ⇒ solo esta transacción.
  PERFORM set_config('lock_timeout', '5s', true);

  FOR attempt IN 1..12 LOOP
    BEGIN
      -- 1) Casos vigentes contaminados.
      WITH locked AS (
        SELECT k."id", k."status", k."baselineMxnCents", k."proposedMxnCents", k."cardId", k."gradeKey", k."finish"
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
        ORDER BY k."id"
        FOR UPDATE OF k
      ), closed AS (
        UPDATE "PriceReviewCase" u SET "status" = 'superseded', "resolvedAction" = 'sibling_reference', "resolvedAt" = CURRENT_TIMESTAMP
        FROM locked
        WHERE u."id" = locked."id"
        RETURNING u."id", u."status" AS "newStatus", u."resolvedAction", locked."status", locked."baselineMxnCents", locked."proposedMxnCents",
                  locked."cardId", locked."gradeKey", locked."finish"
      )
      INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "before", "after")
      SELECT gen_random_uuid()::text, 'pricing.review.sibling_closed', 'PriceReviewCase', c."id",
             jsonb_build_object('status', c."status", 'baselineMxnCents', c."baselineMxnCents", 'proposedMxnCents', c."proposedMxnCents"),
             jsonb_build_object('cardId', c."cardId", 'gradeKey', c."gradeKey", 'finish', c."finish", 'status', c."newStatus", 'resolvedAction', c."resolvedAction")
      FROM closed c;

      -- 2) La fila que escribió «Aceptar» con la cifra de una hermana (sigue intacta: sin USD y no manual). «Precio a mano» no se toca.
      -- Sentencia APARTE: ve lo que un «Aceptar» ajeno confirmó mientras se esperaba arriba.
      WITH deleted AS (
        DELETE FROM "PriceReference" r
        USING "PriceReviewCase" k
        WHERE k."status" = 'accepted' AND r."id" = k."resolvedPriceRefId"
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
        RETURNING r."id", r."cardId", r."productType", r."gradeKey", r."finish", r."source", r."priceMxnCents", r."capturedDate", r."evidenceDate", r."refKind",
                  k."id" AS "caseId"
      )
      INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "before", "after")
      SELECT gen_random_uuid()::text, 'pricing.review.sibling_accept_deleted', 'PriceReference', d."id",
             jsonb_build_object('cardId', d."cardId", 'productType', d."productType", 'gradeKey', d."gradeKey", 'finish', d."finish", 'source', d."source",
                                'priceMxnCents', d."priceMxnCents", 'capturedDate', d."capturedDate", 'evidenceDate', d."evidenceDate", 'refKind', d."refKind"),
             jsonb_build_object('caseId', d."caseId")
      FROM deleted d;

      done := true;
      EXIT;
    EXCEPTION WHEN deadlock_detected OR lock_not_available THEN
      state := SQLSTATE;
      IF attempt < 12 THEN
        PERFORM pg_sleep(1);
      END IF;
    END;
  END LOOP;

  -- Intentos agotados: se anota lo pendiente, sin tocarlo y sin candados.
  IF NOT done THEN
    INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "after")
    SELECT gen_random_uuid()::text, 'pricing.review.sibling_deferred', 'PriceReviewCase', k."id", jsonb_build_object('attempts', 12, 'sqlstate', state)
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
      AND NOT EXISTS (SELECT 1 FROM "AuditLog" l WHERE l."action" = 'pricing.review.sibling_deferred' AND l."entityId" = k."id");

    INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "after")
    SELECT DISTINCT ON (r."id") gen_random_uuid()::text, 'pricing.review.sibling_deferred', 'PriceReference', r."id", jsonb_build_object('attempts', 12, 'sqlstate', state)
    FROM "PriceReviewCase" k
    JOIN "PriceReference" r ON r."id" = k."resolvedPriceRefId"
    WHERE k."status" = 'accepted'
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
      AND NOT EXISTS (SELECT 1 FROM "AuditLog" l WHERE l."action" = 'pricing.review.sibling_deferred' AND l."entityId" = r."id");
  END IF;

  -- 3) El censo (UNA fila, solo la primera vez).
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
      -- lo que quedó SIN aplicar por candados ajenos (debe ser 0)
      'deferredCases', (SELECT count(*) FROM "AuditLog" l WHERE l."action" = 'pricing.review.sibling_deferred' AND l."entityType" = 'PriceReviewCase'),
      'deferredRows', (SELECT count(*) FROM "AuditLog" l WHERE l."action" = 'pricing.review.sibling_deferred' AND l."entityType" = 'PriceReference')
    )
  WHERE NOT EXISTS (SELECT 1 FROM "AuditLog" l WHERE l."action" = 'pricing.sibling_reference.census');
END $$;
