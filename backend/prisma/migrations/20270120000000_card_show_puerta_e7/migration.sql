-- §CARDSHOW-PUERTA E7 (docs/API_CONTRACT_CARDSHOW_PUERTA.md §6). Aditiva e idempotente, con UN cambio de dato:
-- «tarjeta en puerta» pasa a nacer encendida y se enciende en los eventos no heredados (hasta hoy la casilla no hacía nada).
-- Reversa: quitar las dos columnas y el índice y volver el DEFAULT a false (la casilla se apaga desde el panel).
ALTER TABLE "CardShowCashCut" ADD COLUMN IF NOT EXISTS "clientKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "CardShowCashCut_clientKey_key" ON "CardShowCashCut" ("clientKey");
ALTER TABLE "CardShowEventDay" ADD COLUMN IF NOT EXISTS "cutReminderSentAt" TIMESTAMP(3);
ALTER TABLE "CardShowEvent" ALTER COLUMN "doorCardEnabled" SET DEFAULT true;
UPDATE "CardShowEvent" SET "doorCardEnabled" = true WHERE "isLegacy" = false AND "doorCardEnabled" = false;
