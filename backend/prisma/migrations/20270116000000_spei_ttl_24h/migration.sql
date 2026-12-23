-- §SPEI apartado de 24 h (API_CONTRACT_SPEI_EXCEDENTE §1, SPEI-23; HECHOS 2026-12-13). SOLO DATOS, idempotente.
-- La fila sembrada (72 con autor nulo o 'seed', lo que escribe `prisma/seed.ts`: nadie la guardó a mano) pasa a 24.
-- Cualquier otro valor, u otro autor (un PUT escribe el id del usuario), se respeta.
-- La 2.ª corrida no encuentra ningún 72 sembrado: 0 filas y ninguna entrada de bitácora. Sin fila no crea nada (manda el default del código).
-- Los pedidos ya creados NO se tocan: conservan su `paymentExpiresAt`.
WITH moved AS (
    UPDATE "ConfigSetting" SET "valueJson" = '24'::jsonb, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "key" = 'spei_reservation_ttl_hours' AND "valueJson" = '72'::jsonb AND ("updatedBy" IS NULL OR "updatedBy" = 'seed')
    RETURNING "key"
)
INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "before", "after")
SELECT gen_random_uuid()::text, 'settings.spei_ttl_migrated', 'ConfigSetting', m."key", '{"value":72}'::jsonb, '{"value":24}'::jsonb
FROM moved m;
