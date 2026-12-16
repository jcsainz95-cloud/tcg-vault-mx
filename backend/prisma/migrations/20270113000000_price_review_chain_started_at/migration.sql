-- §FRENO-CADUCA (API_CONTRACT_FRENO_PRECIO). ADITIVA e idempotente.
-- PriceReviewCase.chainStartedAt: cuándo empezó la cadena de casos renacidos de una variante (el barrido pasa el caso a
-- `superseded` y abre otro cada día; sin esto la antigüedad se reinicia a diario).
ALTER TABLE "PriceReviewCase" ADD COLUMN IF NOT EXISTS "chainStartedAt" TIMESTAMP(3);

-- Relleno: por variante+eje, min(createdAt) de la racha sin hueco > 2 días entre casos consecutivos.
WITH ordered AS (
  SELECT "id", "cardId", "productType", "gradeKey", "finish", "cardProductId", "sealedProductId", "axis", "createdAt",
         LAG("createdAt") OVER w AS prev
  FROM "PriceReviewCase"
  WINDOW w AS (PARTITION BY "cardId", "productType", "gradeKey", "finish", "cardProductId", "sealedProductId", "axis" ORDER BY "createdAt", "id")
), grouped AS (
  SELECT *, SUM(CASE WHEN prev IS NULL OR "createdAt" - prev > INTERVAL '2 days' THEN 1 ELSE 0 END)
            OVER (PARTITION BY "cardId", "productType", "gradeKey", "finish", "cardProductId", "sealedProductId", "axis" ORDER BY "createdAt", "id") AS g
  FROM ordered
), starts AS (
  SELECT "id", MIN("createdAt") OVER (PARTITION BY "cardId", "productType", "gradeKey", "finish", "cardProductId", "sealedProductId", "axis", g) AS s
  FROM grouped
)
UPDATE "PriceReviewCase" c SET "chainStartedAt" = starts.s FROM starts WHERE c."id" = starts."id" AND c."chainStartedAt" IS NULL;
