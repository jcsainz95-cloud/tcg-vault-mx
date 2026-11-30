-- §PISO-COSTO F1: tabla del freno por SKU y CHECK de ListingPrice que admite `held`. Aditivo, sin backfill.
CREATE TYPE "CostFloorStatus" AS ENUM ('blocked', 'released');

CREATE TABLE "CostFloorSku" (
  "skuKey" TEXT NOT NULL,
  "status" "CostFloorStatus" NOT NULL,
  "avgCostNetCents" INTEGER NOT NULL,
  "minCostCents" INTEGER NOT NULL,
  "maxCostCents" INTEGER NOT NULL,
  "zeroCostPieces" INTEGER NOT NULL DEFAULT 0,
  "marketPriceCents" INTEGER NOT NULL,
  "marketNetCents" INTEGER NOT NULL,
  "estLossPerPieceCents" INTEGER NOT NULL,
  "piecesCount" INTEGER NOT NULL,
  "minPriceCents" INTEGER,
  "belowCost" BOOLEAN NOT NULL DEFAULT false,
  "blockedSince" TIMESTAMP(3) NOT NULL,
  "releasedBy" TEXT,
  "releasedAt" TIMESTAMP(3),
  "evaluatedAt" TIMESTAMP(3) NOT NULL,
  "lastStockAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CostFloorSku_pkey" PRIMARY KEY ("skuKey")
);
CREATE INDEX "CostFloorSku_status_idx" ON "CostFloorSku"("status");

-- `held` = sin P ni L, igual que `pending` (el CHECK «priced ⇔ P≥1» no cambia; solo admite el tercer estado).
ALTER TABLE "ListingPrice" DROP CONSTRAINT IF EXISTS "ListingPrice_status_price_check";
ALTER TABLE "ListingPrice" ADD CONSTRAINT "ListingPrice_status_price_check" CHECK (
  ("status" = 'priced' AND "unitPriceCents" IS NOT NULL AND "unitPriceCents" >= 1 AND "listPriceCents" IS NOT NULL AND "listPriceCents" >= 1)
  OR ("status" IN ('pending', 'held') AND "unitPriceCents" IS NULL AND "listPriceCents" IS NULL)
);
