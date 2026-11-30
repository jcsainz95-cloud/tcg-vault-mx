-- §PISO-COSTO F0b: marca aditiva «el costo (incluido 0) lo tecleó alguien a propósito». Sin backfill de costos:
-- el DEFAULT false deja las piezas históricas con costo NULL/0 como «costo desconocido».
ALTER TABLE "InventoryItem" ADD COLUMN "costExplicit" BOOLEAN NOT NULL DEFAULT false;
