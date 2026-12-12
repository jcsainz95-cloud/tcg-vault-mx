-- §BALL (API_CONTRACT_BALL §1): código de patrón de reverse (Poké Ball, Master Ball…) en CardProduct. SOLO ADITIVA: 2 columnas nulas + CHECK (NOT VALID y luego VALIDATE en otra sentencia) + índice; 0 filas modificadas
-- (el job `pattern-reclassify` rellena después los `kind = 'variant'`).
-- REVERSA: DROP INDEX "CardProduct_cardId_pattern_idx"; ALTER TABLE "CardProduct" DROP CONSTRAINT "CardProduct_pattern_check"; ALTER TABLE "CardProduct" DROP COLUMN "patternLabel"; ALTER TABLE "CardProduct" DROP COLUMN "pattern"; DELETE FROM "_prisma_migrations" WHERE migration_name = '20270101000000_ball_pattern'
ALTER TABLE "CardProduct" ADD COLUMN "pattern" TEXT;
ALTER TABLE "CardProduct" ADD COLUMN "patternLabel" TEXT;
ALTER TABLE "CardProduct" ADD CONSTRAINT "CardProduct_pattern_check" CHECK (
  ("pattern" IS NULL OR ("kind" = 'variant'::"CardProductKind" AND "pattern" ~ '^[a-z][a-z0-9_]{0,39}$'))
  AND ("pattern" IS NOT NULL OR "patternLabel" IS NULL)
) NOT VALID;
ALTER TABLE "CardProduct" VALIDATE CONSTRAINT "CardProduct_pattern_check";
CREATE INDEX "CardProduct_cardId_pattern_idx" ON "CardProduct"("cardId", "pattern");
