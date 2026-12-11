-- §LAK + §SPEI (API_CONTRACT_LAK_SPEI). SOLO ADITIVA: 2 enums + 6 columnas en "Order" (todas con default o nullable, sin backfill) + 2 tablas nuevas + 3 índices.
-- REVERSA: DROP TABLE "OrderNotice"; DROP TABLE "SpeiBalanceReturn"; DROP INDEX "Order_spei_expiry_idx"; DROP INDEX "Order_stripeCustomerId_idx";
--          ALTER TABLE "Order" DROP COLUMN "fulfillment", DROP COLUMN "paymentMethod", DROP COLUMN "paymentExpiresAt", DROP COLUMN "speiReceivedCents",
--            DROP COLUMN "stripeCustomerId", DROP COLUMN "speiRequestIpHash"; DROP TYPE "OrderFulfillment"; DROP TYPE "PaymentMethodKind";
--          (y DELETE FROM "_prisma_migrations" WHERE migration_name = '20261230000000_lak_spei')
CREATE TYPE "OrderFulfillment" AS ENUM ('ship', 'pickup_lak');
CREATE TYPE "PaymentMethodKind" AS ENUM ('card', 'spei');

ALTER TABLE "Order"
  ADD COLUMN "fulfillment" "OrderFulfillment" NOT NULL DEFAULT 'ship',
  ADD COLUMN "paymentMethod" "PaymentMethodKind" NOT NULL DEFAULT 'card',
  ADD COLUMN "paymentExpiresAt" TIMESTAMP(3),
  ADD COLUMN "speiReceivedCents" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "stripeCustomerId" TEXT,
  ADD COLUMN "speiRequestIpHash" TEXT;

ALTER TABLE "Order" ADD CONSTRAINT "Order_spei_received_check" CHECK ("speiReceivedCents" >= 0);

-- Índice parcial del barrido por `paymentExpiresAt` (solo pedidos SPEI esperando la transferencia).
CREATE INDEX "Order_spei_expiry_idx" ON "Order" ("paymentExpiresAt") WHERE "paymentMethod" = 'spei' AND "status" = 'pending';
CREATE INDEX "Order_stripeCustomerId_idx" ON "Order" ("stripeCustomerId") WHERE "stripeCustomerId" IS NOT NULL;

CREATE TABLE "SpeiBalanceReturn" (
    "id" TEXT NOT NULL,
    "stripeCustomerId" TEXT NOT NULL,
    "stripeTxnId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stripeRefundId" TEXT,
    "orderId" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpeiBalanceReturn_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SpeiBalanceReturn_status_check" CHECK ("status" IN ('pending','returned','quarantine')),
    CONSTRAINT "SpeiBalanceReturn_amount_check" CHECK ("amountCents" > 0 AND "attempts" >= 0)
);
CREATE UNIQUE INDEX "SpeiBalanceReturn_stripeTxnId_key" ON "SpeiBalanceReturn"("stripeTxnId");
CREATE UNIQUE INDEX "SpeiBalanceReturn_stripeRefundId_key" ON "SpeiBalanceReturn"("stripeRefundId");
CREATE INDEX "SpeiBalanceReturn_status_nextAttemptAt_idx" ON "SpeiBalanceReturn"("status", "nextAttemptAt");
CREATE INDEX "SpeiBalanceReturn_stripeCustomerId_idx" ON "SpeiBalanceReturn"("stripeCustomerId");

CREATE TABLE "OrderNotice" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ref" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderNotice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OrderNotice_orderId_kind_ref_key" ON "OrderNotice"("orderId", "kind", "ref");
CREATE INDEX "OrderNotice_kind_createdAt_idx" ON "OrderNotice"("kind", "createdAt");
