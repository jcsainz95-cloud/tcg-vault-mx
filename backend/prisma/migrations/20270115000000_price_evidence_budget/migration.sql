-- §PRECIO-EVIDENCIA PE-12 (EV-S2). ADITIVA: solo CREATE TABLE (nada se borra). Contador DURABLE del presupuesto diario de PPT (día UTC):
-- reserva atómica previa a cada llamada; ningún recálculo de PriceEvidence lo borra.
CREATE TABLE "PriceEvidenceBudget" (
    "day" DATE NOT NULL,
    "creditsReserved" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PriceEvidenceBudget_pkey" PRIMARY KEY ("day")
);
