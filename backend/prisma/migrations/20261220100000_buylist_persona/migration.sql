-- §BUYLIST-PERSONA: entrega en persona marcada desde el panel. Solo aditiva, sin backfill (`ship` = conducta de siempre).
-- Reversa: ALTER TABLE "SellRequest" DROP COLUMN "deliveryMode", DROP COLUMN "personaMarkedAt", DROP COLUMN "personaMarkedBy",
--   DROP COLUMN "receivedVia", DROP COLUMN "idCheckedBy", DROP COLUMN "idCheckedAt"; DROP TYPE "SellDeliveryMode";
--   (el código previo ignora las columnas; quitar las marcas = DELETE /admin/buylist/:id/in-person).
CREATE TYPE "SellDeliveryMode" AS ENUM ('ship', 'in_person');
ALTER TABLE "SellRequest"
  ADD COLUMN "deliveryMode" "SellDeliveryMode" NOT NULL DEFAULT 'ship',
  ADD COLUMN "personaMarkedAt" TIMESTAMP(3),
  ADD COLUMN "personaMarkedBy" TEXT,
  ADD COLUMN "receivedVia" TEXT,
  ADD COLUMN "idCheckedBy" TEXT,
  ADD COLUMN "idCheckedAt" TIMESTAMP(3);
