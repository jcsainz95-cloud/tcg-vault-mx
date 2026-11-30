-- §PISO-COSTO (2026-11-30): pieza con precio del dueño frenada/liberada por costo. Aditivo, sin backfill (caché del panel; la verdad es `decide`).
CREATE TYPE "CostFloorPieceStatus" AS ENUM ('held', 'released');
CREATE TYPE "CostFloorPieceSource" AS ENUM ('piece', 'override', 'bounty');

CREATE TABLE "CostFloorPiece" (
  "pieceId" TEXT NOT NULL,
  "skuKey" TEXT NOT NULL,
  "source" "CostFloorPieceSource" NOT NULL,
  "ownPriceCents" INTEGER NOT NULL,
  "avgCostNetCents" INTEGER NOT NULL,
  "netCents" INTEGER NOT NULL,
  "lossCents" INTEGER NOT NULL,
  "status" "CostFloorPieceStatus" NOT NULL,
  "releasedPriceCents" INTEGER,
  "releasedAt" TIMESTAMP(3),
  "evaluatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CostFloorPiece_pkey" PRIMARY KEY ("pieceId")
);
CREATE INDEX "CostFloorPiece_skuKey_idx" ON "CostFloorPiece"("skuKey");
CREATE INDEX "CostFloorPiece_status_idx" ON "CostFloorPiece"("status");
