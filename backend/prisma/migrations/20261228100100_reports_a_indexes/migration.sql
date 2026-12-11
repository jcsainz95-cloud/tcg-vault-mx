-- §REPORTES-A (RA-13). SOLO ADITIVA: 4 índices, sin backfill ni datos.
-- Medido (2026-12-10): `OrderItem.inventoryItemId` no tenía índice (solo `orderId`); `buylist/profit` enlaza pieza -> renglón por esa columna.
-- Sin CONCURRENTLY (Prisma corre cada migración en una transacción; mismo patrón que `Order_settledAt_idx`).
-- REVERSA: DROP INDEX "OrderItem_inventoryItemId_idx"; DROP INDEX "SellRequest_paidAt_idx"; DROP INDEX "ShipmentRequest_requestedAt_idx"; DROP INDEX "ShipmentRequest_shippedAt_idx";
CREATE INDEX "OrderItem_inventoryItemId_idx" ON "OrderItem"("inventoryItemId");
CREATE INDEX "SellRequest_paidAt_idx" ON "SellRequest"("paidAt");
CREATE INDEX "ShipmentRequest_requestedAt_idx" ON "ShipmentRequest"("requestedAt");
CREATE INDEX "ShipmentRequest_shippedAt_idx" ON "ShipmentRequest"("shippedAt");
