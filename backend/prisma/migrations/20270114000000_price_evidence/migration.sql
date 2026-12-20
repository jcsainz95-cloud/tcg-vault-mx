-- §PRECIO-EVIDENCIA (API_CONTRACT_PRECIO_EVIDENCIA §2). ADITIVA: solo CREATE TABLE (nada se borra), sin backfill, sin tocar PriceReference.
-- Una fila VIGENTE por (cardProductId, finish) con low/mid/high/market del feed TCGCSV (centavos USD) y el veredicto del día.
CREATE TABLE "PriceEvidence" (
    "id" TEXT NOT NULL,
    "cardProductId" TEXT NOT NULL,
    "finish" "Finish" NOT NULL,
    "lowUsdCents" INTEGER,
    "midUsdCents" INTEGER,
    "highUsdCents" INTEGER,
    "marketUsdCents" INTEGER NOT NULL,
    "verdict" TEXT NOT NULL,
    "verdictSince" TIMESTAMP(3) NOT NULL,
    "nmSales90" INTEGER,
    "salesMedianUsdCents" INTEGER,
    "salesMaxUsdCents" INTEGER,
    "buyAnchorUsdCents" INTEGER,
    "sellOwnAnchorUsdCents" INTEGER,
    "verifiedMarketUsdCents" INTEGER,
    "pptCheckedAt" TIMESTAMP(3),
    "capturedDate" DATE NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PriceEvidence_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PriceEvidence_verdict_check" CHECK ("verdict" IN ('coherente', 'sospechosa', 'respaldada', 'sin_respaldo', 'sin_verificar', 'mercado_bajo')),
    CONSTRAINT "PriceEvidence_cents_check" CHECK ("marketUsdCents" > 0)
);

CREATE UNIQUE INDEX "PriceEvidence_cardProductId_finish_key" ON "PriceEvidence"("cardProductId", "finish");
CREATE INDEX "PriceEvidence_capturedDate_idx" ON "PriceEvidence"("capturedDate");
CREATE INDEX "PriceEvidence_verdict_idx" ON "PriceEvidence"("verdict");

ALTER TABLE "PriceEvidence" ADD CONSTRAINT "PriceEvidence_cardProductId_fkey" FOREIGN KEY ("cardProductId") REFERENCES "CardProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
