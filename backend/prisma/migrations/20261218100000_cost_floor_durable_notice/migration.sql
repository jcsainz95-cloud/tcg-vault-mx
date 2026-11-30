-- §PISO-COSTO SC-2 (PC-35): aviso durable de `cost_change`. Aditivo, sin backfill: una fila `queued` de `ListingPriceRun` se escribe en la MISMA
-- transacción que el cambio de existencias o de costo (el aviso en memoria solo agrupa) y las piezas afectadas viajan en `scopeItemIds`.
-- Reversa: ALTER TABLE "ListingPriceRun" DROP COLUMN "scopeItemIds"; DELETE FROM "ListingPriceRun" WHERE status = 'queued'; (el valor de enum `queued`
-- queda: Postgres no quita valores de un enum; ningún código lo lee sin la columna).
ALTER TYPE "ListingPriceRunStatus" ADD VALUE IF NOT EXISTS 'queued';
ALTER TABLE "ListingPriceRun" ADD COLUMN "scopeItemIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
