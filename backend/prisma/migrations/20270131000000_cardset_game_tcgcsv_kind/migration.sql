-- §MOTOR-CARTAS lote 1 · B1 (API_CONTRACT_MOTOR_CARTAS). Aditiva: nada se borra ni se renombra.
CREATE TYPE "Game" AS ENUM ('pokemon', 'lorcana', 'one_piece', 'riftbound');

ALTER TABLE "CardSet" ADD COLUMN "game" "Game" NOT NULL DEFAULT 'pokemon';
ALTER TABLE "CardSet" ADD COLUMN "tcgcsvKind" TEXT;

-- Relleno: los sets nacidos de TCGCSV antes de este lote son todos de promos.
UPDATE "CardSet" SET "tcgcsvKind" = 'promo' WHERE "externalId" LIKE 'tcgcsv:%';

CREATE INDEX "CardSet_game_idx" ON "CardSet"("game");
