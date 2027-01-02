-- §CREDITO-TIENDA (docs/API_CONTRACT_CREDITO_TIENDA.md §5). Aditiva; única excepción declarada: se recrea MÁS AMPLIO
-- el CHECK "PaymentRefund_submitted_has_stripe_id_chk" (m61) para la fila cuya parte por tarjeta es 0.

-- CreateEnum
CREATE TYPE "StoreCreditEntryKind" AS ENUM ('abono', 'apartado', 'consumo', 'liberacion', 'devolucion', 'ajuste');

-- CreateEnum
CREATE TYPE "StoreCreditHoldStatus" AS ENUM ('reserved', 'consumed', 'released');

-- CreateEnum
CREATE TYPE "SellPayoutMethod" AS ENUM ('spei', 'store_credit');

-- AlterTable
ALTER TABLE "ManualRefund" ADD COLUMN     "creditCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "creditAppliedCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PaymentRefund" ADD COLUMN     "creditCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SellRequest" ADD COLUMN     "creditNoticeSentAt" TIMESTAMP(3),
ADD COLUMN     "payoutCashEquivalentNetCents" INTEGER,
ADD COLUMN     "payoutCreditGrossCents" INTEGER,
ADD COLUMN     "payoutCreditNetCents" INTEGER,
ADD COLUMN     "payoutLockedAt" TIMESTAMP(3),
ADD COLUMN     "payoutMethod" "SellPayoutMethod" NOT NULL DEFAULT 'spei',
ADD COLUMN     "storeCreditBonusPct" INTEGER;

-- AlterTable
ALTER TABLE "SellRequestItem" ADD COLUMN     "creditCapMarketCents" INTEGER;

-- CreateTable
CREATE TABLE "StoreCreditAccount" (
    "userId" TEXT NOT NULL,
    "balanceCents" INTEGER NOT NULL DEFAULT 0,
    "frozenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreCreditAccount_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "StoreCreditEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "StoreCreditEntryKind" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "balanceAfterCents" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "orderId" TEXT,
    "sellRequestId" TEXT,
    "paymentRefundId" TEXT,
    "manualRefundId" TEXT,
    "reason" TEXT,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreCreditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreCreditHold" (
    "orderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "StoreCreditHoldStatus" NOT NULL DEFAULT 'reserved',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "StoreCreditHold_pkey" PRIMARY KEY ("orderId")
);

-- CreateIndex
CREATE UNIQUE INDEX "StoreCreditEntry_idempotencyKey_key" ON "StoreCreditEntry"("idempotencyKey");

-- CreateIndex
CREATE INDEX "StoreCreditEntry_userId_createdAt_idx" ON "StoreCreditEntry"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "StoreCreditEntry_orderId_idx" ON "StoreCreditEntry"("orderId");

-- CreateIndex
CREATE INDEX "StoreCreditHold_userId_status_idx" ON "StoreCreditHold"("userId", "status");

-- AddForeignKey
ALTER TABLE "StoreCreditAccount" ADD CONSTRAINT "StoreCreditAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreCreditEntry" ADD CONSTRAINT "StoreCreditEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreCreditEntry" ADD CONSTRAINT "StoreCreditEntry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreCreditEntry" ADD CONSTRAINT "StoreCreditEntry_sellRequestId_fkey" FOREIGN KEY ("sellRequestId") REFERENCES "SellRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreCreditHold" ADD CONSTRAINT "StoreCreditHold_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Invariantes de dinero (Prisma no expresa CHECK).
ALTER TABLE "StoreCreditAccount" ADD CONSTRAINT "StoreCreditAccount_balance_nonneg_chk" CHECK ("balanceCents" >= 0);
ALTER TABLE "StoreCreditEntry" ADD CONSTRAINT "StoreCreditEntry_balance_after_nonneg_chk" CHECK ("balanceAfterCents" >= 0);
ALTER TABLE "StoreCreditHold" ADD CONSTRAINT "StoreCreditHold_amount_positive_chk" CHECK ("amountCents" > 0);
ALTER TABLE "Order" ADD CONSTRAINT "Order_credit_applied_range_chk"
  CHECK ("creditAppliedCents" >= 0 AND "creditAppliedCents" <= "totalCents");
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_credit_range_chk"
  CHECK ("creditCents" >= 0 AND "creditCents" <= "amountCents");
ALTER TABLE "ManualRefund" ADD CONSTRAINT "ManualRefund_credit_range_chk"
  CHECK ("creditCents" >= 0 AND "creditCents" <= "amountCents");

ALTER TABLE "PaymentRefund" DROP CONSTRAINT "PaymentRefund_submitted_has_stripe_id_chk";
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_submitted_has_stripe_id_chk"
  CHECK ("status" NOT IN ('submitted', 'succeeded') OR "stripeRefundId" IS NOT NULL OR "creditCents" = "amountCents");

-- El libro solo se agrega: ni UPDATE ni DELETE (§5, criterio 27).
CREATE FUNCTION "StoreCreditEntry_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'StoreCreditEntry is append-only (% rejected)', TG_OP USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER "StoreCreditEntry_append_only" BEFORE UPDATE OR DELETE ON "StoreCreditEntry"
  FOR EACH ROW EXECUTE FUNCTION "StoreCreditEntry_append_only"();
