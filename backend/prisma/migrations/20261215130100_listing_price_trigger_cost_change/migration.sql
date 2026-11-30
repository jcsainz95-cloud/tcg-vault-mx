-- §PISO-COSTO F0b: disparador aditivo `cost_change` (captura de costo). Sin backfill.
ALTER TYPE "ListingPriceRunTrigger" ADD VALUE IF NOT EXISTS 'cost_change';
