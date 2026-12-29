-- §CARDSHOW-PUERTA §11.2 (CSP-Q1): qué lectura o toque dejó cada llegada y cada entrada, para que «Reintentar» conteste lo
-- mismo. Solo aditiva y repetible; las filas que ya existen quedan sin valor. Reversa: quitar las dos columnas.
ALTER TABLE "CardShowArrival" ADD COLUMN IF NOT EXISTS "attemptId" TEXT;
ALTER TABLE "CardShowPassEntry" ADD COLUMN IF NOT EXISTS "attemptId" TEXT;
