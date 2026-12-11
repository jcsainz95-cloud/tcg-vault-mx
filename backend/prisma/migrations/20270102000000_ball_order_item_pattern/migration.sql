-- §BALL CB-5/CB-6 (API_CONTRACT_BALL §1, BALL-12/BALL-24): el patrón de reverse se CONGELA en la línea de pedido (como stampType/stampLabel) y el índice del NOT EXISTS de la lista de revisión.
-- SOLO ADITIVA: 2 columnas nulas + 1 índice; 0 filas modificadas, sin backfill (nulas = sin patrón).
-- REVERSA: DROP INDEX IF EXISTS "AuditLog_entityId_action_idx"; ALTER TABLE "OrderItem" DROP CONSTRAINT "OrderItem_pattern_check"; ALTER TABLE "OrderItem" DROP COLUMN "patternLabel"; ALTER TABLE "OrderItem" DROP COLUMN "patternCode"; DELETE FROM "_prisma_migrations" WHERE migration_name = '20270102000000_ball_order_item_pattern'
ALTER TABLE "OrderItem" ADD COLUMN "patternCode" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "patternLabel" TEXT;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_pattern_check" CHECK (
  ("patternCode" IS NULL OR "patternCode" ~ '^[a-z][a-z0-9_]{0,39}$')
  AND ("patternCode" IS NOT NULL OR "patternLabel" IS NULL)
);
CREATE INDEX IF NOT EXISTS "AuditLog_entityId_action_idx" ON "AuditLog"("entityId", "action");
