-- §CARDSHOW-BOLETOS (docs/API_CONTRACT_CARDSHOW_BOLETOS.md §7). Migración SOLO ADITIVA: enums y tablas nuevos,
-- columnas nulas o con DEFAULT, CHECK, índices, llaves foráneas y una secuencia. No reescribe filas.
-- Trae COMPLETO el §7, incluidas las tablas que usan etapas posteriores (pase, usos y reembolsos).
-- Reversa: quitar lo añadido (DROP de tablas, columnas, enums y secuencia nuevos).

-- CreateEnum
CREATE TYPE "CardShowPriceTier" AS ENUM ('early', 'day');

-- CreateEnum
CREATE TYPE "CardShowOrderKind" AS ENUM ('day', 'pass');

-- CreateEnum
CREATE TYPE "CardShowPassCancelRule" AS ENUM ('share', 'all', 'none');

-- CreateEnum
CREATE TYPE "CardShowRefundSource" AS ENUM ('cancel', 'yearend', 'manual', 'dispute', 'auto');

-- AlterTable
ALTER TABLE "CardShowEvent" ADD COLUMN     "earlyLastDay" DATE,
ADD COLUMN     "earlyPriceCents" INTEGER,
ADD COLUMN     "onlineSalesEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passEligible" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "CardShowEventDay" ADD COLUMN     "backupListSentAt" TIMESTAMP(3),
ADD COLUMN     "earlyPriceCents" INTEGER,
ADD COLUMN     "entryPriceCents" INTEGER;

-- AlterTable
ALTER TABLE "CardShowTicketOrder" ADD COLUMN     "kind" "CardShowOrderKind" NOT NULL DEFAULT 'day',
ADD COLUMN     "mailAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mailNextAttemptAt" TIMESTAMP(3),
ADD COLUMN     "requestHash" TEXT;

-- AlterTable
ALTER TABLE "CardShowTicket" ADD COLUMN     "dayId" TEXT,
ADD COLUMN     "priceTier" "CardShowPriceTier";

-- CreateTable
CREATE TABLE "CardShowPassSeason" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL,
    "entries" INTEGER NOT NULL DEFAULT 3,
    "earlyMinutes" INTEGER NOT NULL DEFAULT 30,
    "salesOpenAt" TIMESTAMP(3),
    "salesLastDay" DATE,
    "timezone" TEXT NOT NULL DEFAULT 'America/Mexico_City',
    "onlineSalesEnabled" BOOLEAN NOT NULL DEFAULT false,
    "onCancel" "CardShowPassCancelRule" NOT NULL DEFAULT 'share',

    CONSTRAINT "CardShowPassSeason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowPass" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "nameNorm" TEXT NOT NULL,
    "isMinor" BOOLEAN NOT NULL DEFAULT false,
    "guardianConsentAt" TIMESTAMP(3),
    "priceCents" INTEGER NOT NULL,
    "onCancel" "CardShowPassCancelRule" NOT NULL,
    "status" "CardShowTicketStatus" NOT NULL DEFAULT 'reserved',
    "codeHash" TEXT NOT NULL,

    CONSTRAINT "CardShowPass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowPassEntry" (
    "id" TEXT NOT NULL,
    "passId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "arrivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardShowPassEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowRefund" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "passId" TEXT,
    "eventId" TEXT,
    "amountCents" INTEGER NOT NULL,
    "source" "CardShowRefundSource" NOT NULL,
    "stripeRefundId" TEXT NOT NULL,
    "refundedAt" TIMESTAMP(3) NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "noticeSentAt" TIMESTAMP(3),
    "noticeAttempts" INTEGER NOT NULL DEFAULT 0,
    "noticeNextAttemptAt" TIMESTAMP(3),

    CONSTRAINT "CardShowRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CardShowPassSeason_year_key" ON "CardShowPassSeason"("year");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowPass_codeHash_key" ON "CardShowPass"("codeHash");

-- CreateIndex
CREATE INDEX "CardShowPass_orderId_idx" ON "CardShowPass"("orderId");

-- CreateIndex
CREATE INDEX "CardShowPass_seasonId_status_idx" ON "CardShowPass"("seasonId", "status");

-- CreateIndex
CREATE INDEX "CardShowPassEntry_eventId_idx" ON "CardShowPassEntry"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowPassEntry_passId_eventId_key" ON "CardShowPassEntry"("passId", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowRefund_stripeRefundId_key" ON "CardShowRefund"("stripeRefundId");

-- CreateIndex
CREATE INDEX "CardShowRefund_orderId_idx" ON "CardShowRefund"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowRefund_passId_eventId_key" ON "CardShowRefund"("passId", "eventId");

-- CreateIndex
CREATE INDEX "CardShowTicket_dayId_status_idx" ON "CardShowTicket"("dayId", "status");

-- AddForeignKey
ALTER TABLE "CardShowTicket" ADD CONSTRAINT "CardShowTicket_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "CardShowEventDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowPass" ADD CONSTRAINT "CardShowPass_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "CardShowTicketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowPass" ADD CONSTRAINT "CardShowPass_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "CardShowPassSeason"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowPassEntry" ADD CONSTRAINT "CardShowPassEntry_passId_fkey" FOREIGN KEY ("passId") REFERENCES "CardShowPass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowPassEntry" ADD CONSTRAINT "CardShowPassEntry_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowPassEntry" ADD CONSTRAINT "CardShowPassEntry_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "CardShowEventDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowRefund" ADD CONSTRAINT "CardShowRefund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "CardShowTicketOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowRefund" ADD CONSTRAINT "CardShowRefund_passId_fkey" FOREIGN KEY ("passId") REFERENCES "CardShowPass"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowRefund" ADD CONSTRAINT "CardShowRefund_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Secuencia del número de compra (`CS-000001`). Arranca tras el mayor `number` que ya exista (no se esperan filas).
CREATE SEQUENCE "card_show_order_number_seq" AS bigint START WITH 1;
SELECT setval(
  'card_show_order_number_seq',
  COALESCE((SELECT MAX((substring("number" FROM '^CS-([0-9]{1,18})$'))::bigint) FROM "CardShowTicketOrder"), 0) + 1,
  false
);

-- ── CHECK de forma (defensa en profundidad; el servicio valida antes) ───────────────────────────────────────────────
ALTER TABLE "CardShowEvent"
  ADD CONSTRAINT "CardShowEvent_early_price_chk" CHECK ("earlyPriceCents" IS NULL OR "earlyPriceCents" BETWEEN 1000 AND 100000000);
ALTER TABLE "CardShowEventDay"
  ADD CONSTRAINT "CardShowEventDay_early_price_chk" CHECK ("earlyPriceCents" IS NULL OR "earlyPriceCents" BETWEEN 1000 AND 100000000),
  ADD CONSTRAINT "CardShowEventDay_entry_price_chk" CHECK ("entryPriceCents" IS NULL OR "entryPriceCents" BETWEEN 1000 AND 100000000);
ALTER TABLE "CardShowTicketOrder"
  ADD CONSTRAINT "CardShowTicketOrder_mail_attempts_chk" CHECK ("mailAttempts" >= 0);
ALTER TABLE "CardShowPassSeason"
  ADD CONSTRAINT "CardShowPassSeason_price_chk" CHECK ("priceCents" BETWEEN 1000 AND 100000000),
  ADD CONSTRAINT "CardShowPassSeason_capacity_chk" CHECK ("capacity" >= 1),
  ADD CONSTRAINT "CardShowPassSeason_entries_chk" CHECK ("entries" >= 1),
  ADD CONSTRAINT "CardShowPassSeason_early_minutes_chk" CHECK ("earlyMinutes" >= 0);
ALTER TABLE "CardShowPass"
  ADD CONSTRAINT "CardShowPass_minor_chk" CHECK (("guardianConsentAt" IS NOT NULL) = "isMinor"),
  ADD CONSTRAINT "CardShowPass_price_chk" CHECK ("priceCents" >= 0);
ALTER TABLE "CardShowRefund"
  ADD CONSTRAINT "CardShowRefund_amount_chk" CHECK ("amountCents" > 0),
  ADD CONSTRAINT "CardShowRefund_notice_attempts_chk" CHECK ("noticeAttempts" >= 0);
