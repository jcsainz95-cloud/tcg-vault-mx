-- §SPEI-NADA-SALE-SOLO (API_CONTRACT_SPEI_EXCEDENTE §3/§3b). ADITIVA, idempotente y SIN llamadas a Stripe.
-- 1) SpeiBalanceReturn.approvedBy (actor humano que aprobó la devolución; nulo = legado/no aprobada).
-- 2) Tabla SpeiExcess (saldo a favor marcado al dueño) + una `open` por Customer.
-- 3) Paso de datos: cada `pending` SIN stripeRefundId (nunca llegó a Stripe) pasa a `superseded` y se marca como SpeiExcess abierta.
ALTER TABLE "SpeiBalanceReturn" ADD COLUMN IF NOT EXISTS "approvedBy" TEXT;
-- Estados nuevos: `superseded` (una `pending` que nunca llegó a Stripe y pasó a ser marca abierta) y `processing` (fila creada y confirmada ANTES de llamar a Stripe, SPEI-LOCK-1).
ALTER TABLE "SpeiBalanceReturn" DROP CONSTRAINT IF EXISTS "SpeiBalanceReturn_status_check";
ALTER TABLE "SpeiBalanceReturn" ADD CONSTRAINT "SpeiBalanceReturn_status_check" CHECK ("status" IN ('pending','returned','quarantine','superseded','processing'));

CREATE TABLE IF NOT EXISTS "SpeiExcess" (
    "id" TEXT NOT NULL,
    "orderId" TEXT,
    "reason" TEXT NOT NULL,
    "stripeCustomerId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "returnFailed" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "balanceCentsAtResolve" INTEGER,
    "lastNoticeDays" INTEGER NOT NULL DEFAULT -1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpeiExcess_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SpeiExcess_reason_check" CHECK ("reason" IN ('excess','partial_expired','late','orphan')),
    CONSTRAINT "SpeiExcess_status_check" CHECK ("status" IN ('open','resolved','returned','transferred')),
    CONSTRAINT "SpeiExcess_amount_check" CHECK ("amountCents" > 0)
);
CREATE INDEX IF NOT EXISTS "SpeiExcess_status_createdAt_idx" ON "SpeiExcess"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "SpeiExcess_stripeCustomerId_idx" ON "SpeiExcess"("stripeCustomerId");
CREATE INDEX IF NOT EXISTS "SpeiExcess_orderId_idx" ON "SpeiExcess"("orderId");
-- Una fila ABIERTA por Customer (N eventos paralelos ⇒ 1 fila).
CREATE UNIQUE INDEX IF NOT EXISTS "SpeiExcess_open_customer_key" ON "SpeiExcess"("stripeCustomerId") WHERE "status" = 'open';

-- Paso de datos (§3b). Idempotente: la 2.ª corrida no encuentra `pending` sin stripeRefundId (ya son `superseded`).
-- Monto provisional: el primer ciclo del job lo recalcula con el saldo leído.
WITH moved AS (
    UPDATE "SpeiBalanceReturn" SET "status" = 'superseded', "updatedAt" = CURRENT_TIMESTAMP
    WHERE "status" = 'pending' AND "stripeRefundId" IS NULL
    RETURNING "id", "stripeCustomerId", "orderId", "amountCents", "reason"
), ins AS (
    INSERT INTO "SpeiExcess" ("id", "orderId", "reason", "stripeCustomerId", "amountCents", "status")
    SELECT gen_random_uuid()::text, m."orderId", CASE WHEN m."reason" IN ('excess','partial_expired','late','orphan') THEN m."reason" ELSE 'orphan' END, m."stripeCustomerId", m."amountCents", 'open'
    FROM (SELECT DISTINCT ON ("stripeCustomerId") * FROM moved WHERE "amountCents" > 0 ORDER BY "stripeCustomerId", "amountCents" DESC) m
    ON CONFLICT DO NOTHING
    RETURNING "id"
)
INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "after")
SELECT gen_random_uuid()::text, 'spei.pending_to_mark', 'SpeiBalanceReturn', m."id",
       jsonb_build_object('stripeCustomerId', m."stripeCustomerId", 'amountCents', m."amountCents", 'reason', m."reason", 'orderId', m."orderId")
FROM moved m;
