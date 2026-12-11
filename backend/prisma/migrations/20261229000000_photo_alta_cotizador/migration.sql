-- §FOTO (API_CONTRACT_FOTO §8). SOLO ADITIVA: 1 columna nullable (sin backfill) + 3 tablas nuevas + 2 índices.
-- REVERSA: DROP TABLE "SealedBarcode"; DROP TABLE "PhotoRecognition"; DROP TABLE "PhotoCounter"; ALTER TABLE "InventoryItem" DROP COLUMN "source";
--          (y DELETE FROM "_prisma_migrations" WHERE migration_name = '20261229000000_photo_alta_cotizador')
ALTER TABLE "InventoryItem" ADD COLUMN "source" TEXT;

CREATE TABLE "PhotoRecognition" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientShotId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "model" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "costCentsMxn" INTEGER NOT NULL DEFAULT 0,
    "resultJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoRecognition_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PhotoRecognition_mode_check" CHECK ("mode" IN ('alta','quote')),
    CONSTRAINT "PhotoRecognition_status_check" CHECK ("status" IN ('processing','matched','choose','retake','not_found')),
    CONSTRAINT "PhotoRecognition_costs_check" CHECK ("inputTokens" >= 0 AND "outputTokens" >= 0 AND "costMicroUsd" >= 0 AND "costCentsMxn" >= 0)
);

CREATE TABLE "SealedBarcode" (
    "id" TEXT NOT NULL,
    "upc" TEXT NOT NULL,
    "sealedProductId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "quarantined" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SealedBarcode_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SealedBarcode_source_check" CHECK ("source" IN ('tcgcsv','learned'))
);

CREATE TABLE "PhotoCounter" (
    "key" TEXT NOT NULL,
    "n" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoCounter_pkey" PRIMARY KEY ("key")
);

CREATE UNIQUE INDEX "PhotoRecognition_userId_clientShotId_key" ON "PhotoRecognition"("userId", "clientShotId");
CREATE INDEX "PhotoRecognition_createdAt_idx" ON "PhotoRecognition"("createdAt");
CREATE INDEX "SealedBarcode_upc_idx" ON "SealedBarcode"("upc");
CREATE INDEX "SealedBarcode_sealedProductId_idx" ON "SealedBarcode"("sealedProductId");
-- FT-8: el UPC es único ENTRE las filas que no están en cuarentena (la fila en conflicto se guarda en cuarentena y no se usa).
CREATE UNIQUE INDEX "SealedBarcode_upc_active_key" ON "SealedBarcode"("upc") WHERE NOT "quarantined";

ALTER TABLE "SealedBarcode" ADD CONSTRAINT "SealedBarcode_sealedProductId_fkey" FOREIGN KEY ("sealedProductId") REFERENCES "SealedProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
