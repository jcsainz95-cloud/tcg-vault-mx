-- §PISO-COSTO F1: estado aditivo `held` de ListingPrice (oculta por el freno de costo). Sin backfill.
ALTER TYPE "ListingPriceStatus" ADD VALUE IF NOT EXISTS 'held';
