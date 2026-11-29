-- §BUYLIST-ES (API_CONTRACT_BUYLIST_ES §1, §4.8, §8): enciende F1-F4 de una vez (dueño 2026-11-28). Dos pasos, EN ESTE ORDEN: (1) normaliza las líneas en curso anteriores al
-- encendido (I-R2-1); (2) los dos diales, misma tabla M10 que sembró F1. Ambos idempotentes.
-- Reversa SIN despliegue: super_admin apaga ambos en M10 (afecta solo cotizaciones nuevas; las líneas creadas conservan su congelado).
-- Reversa SQL de los diales: UPDATE "ConfigSetting" SET "valueJson" = 'false'::jsonb WHERE "key" IN ('buylist_spanish_enabled','buylist_league_enabled');
-- El paso (1) no tiene reversa útil (marca como recibida «igual a lo declarado» una línea que ya lo era); no toca montos ni desgloses.

-- (1) §4.8 I-R2-1: «línea anterior» = `versionOffers IS NULL` (todo código nuevo lo escribe, aunque sea `{}`) e idioma `en`. Se recibió como lo declarado. NO toca
-- `receivedBreakdown` (queda NULL ⇒ se paga lo aprobado / lo pactado en la baja), ni offeredPriceCents, approvedPriceCents, revisedPriceCents, offerBreakdown, quotedPriceCents.
UPDATE "SellRequestItem"
SET "receivedLanguage" = "language", "receivedCardProductId" = "cardProductId", "receivedVersionSet" = true
WHERE "receivedVersionSet" = false
  AND "versionOffers" IS NULL
  AND "language" = 'en'
  AND (
    ("itemStatus" = 'aprobada' AND "inventoryItemId" IS NULL)
    OR ("itemStatus" = 'ajustada' AND "revisionState" = 'pending')
  );

-- (2) Diales.
INSERT INTO "ConfigSetting" ("key", "valueJson", "updatedBy", "updatedAt") VALUES
  ('buylist_spanish_enabled', 'true'::jsonb, 'migration:buylist-es-enable', CURRENT_TIMESTAMP),
  ('buylist_league_enabled', 'true'::jsonb, 'migration:buylist-es-enable', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "valueJson" = 'true'::jsonb, "updatedBy" = 'migration:buylist-es-enable', "updatedAt" = CURRENT_TIMESTAMP;
