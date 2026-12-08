-- §CARDSHOW-EVENTOS entrega 1 (docs/API_CONTRACT_CARDSHOW_EVENTOS.md §1). Migración SOLO ADITIVA: tablas/enums nuevos,
-- CHECK/índices sobre tablas NUEVAS y un INSERT del evento legado dic-2026. Ninguna fila existente
-- (CardShowLead, CardShowPlayerSignup, ...) se modifica ni se borra. Los contactos los crea el trabajo
-- `card-show-contacts-sync` (repetible), no esta migración. Reversa: DROP de las tablas/enums nuevos.
-- (`CardShowLeadSource.notify_next` NO entra aquí: lo agrega la entrega 2 junto con la actualización de paridad del contrato.)

-- CreateEnum
CREATE TYPE "CardShowMinorsPolicy" AS ENUM ('with_guardian', 'adults_only');

-- CreateEnum
CREATE TYPE "CardShowPaymentMethod" AS ENUM ('transfer', 'cash', 'card', 'other');

-- CreateEnum
CREATE TYPE "CardShowExpenseCategory" AS ENUM ('venue', 'prizes', 'staff', 'advertising', 'other');

-- CreateEnum
CREATE TYPE "CardShowUnsubBy" AS ENUM ('self', 'panel');

-- CreateEnum
CREATE TYPE "CardShowOrderStatus" AS ENUM ('pending', 'paid', 'expired', 'cancelled', 'refunded', 'disputed');

-- CreateEnum
CREATE TYPE "CardShowOrderChannel" AS ENUM ('online', 'door');

-- CreateEnum
CREATE TYPE "CardShowOrderPayMethod" AS ENUM ('card', 'cash');

-- CreateEnum
CREATE TYPE "CardShowTicketStatus" AS ENUM ('reserved', 'valid', 'expired', 'cancelled', 'refunded');

-- CreateEnum
CREATE TYPE "CardShowNoticeKind" AS ENUM ('announce');

-- CreateEnum
CREATE TYPE "CardShowNoticeStatus" AS ENUM ('queued', 'sent', 'skipped');

-- CreateTable
CREATE TABLE "CardShowEvent" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "venueName" TEXT NOT NULL,
    "venueArea" TEXT,
    "venueAddress" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Mexico_City',
    "announceAt" TIMESTAMP(3),
    "salesOpenAt" TIMESTAMP(3),
    "salesCloseAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "entryName" TEXT NOT NULL DEFAULT 'Entrada general',
    "entryNote" TEXT,
    "entryPriceCents" INTEGER,
    "entryCapacity" INTEGER,
    "maxPerOrder" INTEGER NOT NULL DEFAULT 10,
    "doorCardEnabled" BOOLEAN NOT NULL DEFAULT false,
    "cashEnabled" BOOLEAN NOT NULL DEFAULT true,
    "tablePriceCents" INTEGER,
    "rulesJson" JSONB NOT NULL DEFAULT '[]',
    "pageDraftJson" JSONB NOT NULL DEFAULT '{}',
    "pageJson" JSONB NOT NULL DEFAULT '{}',
    "pagePublishedAt" TIMESTAMP(3),
    "recapJson" JSONB,
    "heroImageKey" TEXT,
    "isLegacy" BOOLEAN NOT NULL DEFAULT false,
    "privacyVersion" TEXT NOT NULL DEFAULT 'provisional',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardShowEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowEventDay" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "opensAt" TEXT NOT NULL,
    "closesAt" TEXT NOT NULL,

    CONSTRAINT "CardShowEventDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowTournament" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "dayId" TEXT,
    "game" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "format" TEXT,
    "startsAt" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "capacity" INTEGER,
    "requiresPlayerId" BOOLEAN NOT NULL DEFAULT false,
    "minorsPolicy" "CardShowMinorsPolicy" NOT NULL DEFAULT 'with_guardian',
    "prizesText" TEXT,
    "prizePlannedCostCents" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CardShowTournament_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowTable" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "contactId" TEXT,
    "paidAt" TIMESTAMP(3),
    "paymentMethod" "CardShowPaymentMethod",

    CONSTRAINT "CardShowTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowSponsorship" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "label" TEXT,
    "amountCents" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3),
    "paymentMethod" "CardShowPaymentMethod",
    "logoKey" TEXT,
    "showOnPage" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CardShowSponsorship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowExpense" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "category" "CardShowExpenseCategory" NOT NULL,
    "detail" TEXT NOT NULL,
    "plannedCents" INTEGER NOT NULL,
    "paidCents" INTEGER,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "CardShowExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowContact" (
    "id" TEXT NOT NULL,
    "mailboxHmac" TEXT,
    "email" TEXT,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT,
    "nameNorm" TEXT NOT NULL,
    "phone" TEXT,
    "brand" TEXT,
    "isMerchant" BOOLEAN NOT NULL DEFAULT false,
    "isSponsor" BOOLEAN NOT NULL DEFAULT false,
    "noticesUnsubscribedAt" TIMESTAMP(3),
    "noticesUnsubscribedBy" "CardShowUnsubBy",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardShowContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowContactNote" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "followUpOn" DATE,
    "authorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardShowContactNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowTicketOrder" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "contactId" TEXT,
    "userId" TEXT,
    "buyerFirstName" TEXT NOT NULL,
    "buyerLastName" TEXT NOT NULL,
    "buyerPhone" TEXT NOT NULL,
    "buyerEmail" TEXT NOT NULL,
    "mailboxHmac" TEXT NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "status" "CardShowOrderStatus" NOT NULL DEFAULT 'pending',
    "reservedUntil" TIMESTAMP(3),
    "channel" "CardShowOrderChannel" NOT NULL DEFAULT 'online',
    "paymentMethod" "CardShowOrderPayMethod",
    "stripePaymentIntentId" TEXT,
    "paidAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "refundId" TEXT,
    "refundedAt" TIMESTAMP(3),
    "ivaCents" INTEGER,
    "stripeFeeCents" INTEGER,
    "cashCutId" TEXT,
    "deviceLabel" TEXT,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "privacyVersion" TEXT NOT NULL,
    "clientKey" TEXT NOT NULL,
    "accessTokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardShowTicketOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowTicket" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "nameNorm" TEXT NOT NULL,
    "isMinor" BOOLEAN NOT NULL DEFAULT false,
    "guardianConsentAt" TIMESTAMP(3),
    "entryPriceCents" INTEGER NOT NULL,
    "status" "CardShowTicketStatus" NOT NULL DEFAULT 'reserved',
    "codeHash" TEXT NOT NULL,
    "emailSentAt" TIMESTAMP(3),

    CONSTRAINT "CardShowTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowTournamentEntry" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "playerId" TEXT,
    "unitPriceCents" INTEGER NOT NULL,
    "status" "CardShowTicketStatus" NOT NULL DEFAULT 'reserved',

    CONSTRAINT "CardShowTournamentEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowArrival" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "arrivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardShowArrival_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowCashCut" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "expectedCents" INTEGER NOT NULL,
    "countedCents" INTEGER NOT NULL,
    "note" TEXT,
    "closedByName" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailSentAt" TIMESTAMP(3),

    CONSTRAINT "CardShowCashCut_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardShowNoticeSend" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "kind" "CardShowNoticeKind" NOT NULL DEFAULT 'announce',
    "status" "CardShowNoticeStatus" NOT NULL DEFAULT 'queued',
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "CardShowNoticeSend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CardShowEvent_slug_key" ON "CardShowEvent"("slug");

-- CreateIndex
CREATE INDEX "CardShowEvent_announceAt_idx" ON "CardShowEvent"("announceAt");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowEventDay_eventId_date_key" ON "CardShowEventDay"("eventId", "date");

-- CreateIndex
CREATE INDEX "CardShowTournament_eventId_sortOrder_idx" ON "CardShowTournament"("eventId", "sortOrder");

-- CreateIndex
CREATE INDEX "CardShowTable_contactId_idx" ON "CardShowTable"("contactId");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowTable_eventId_number_key" ON "CardShowTable"("eventId", "number");

-- CreateIndex
CREATE INDEX "CardShowSponsorship_eventId_idx" ON "CardShowSponsorship"("eventId");

-- CreateIndex
CREATE INDEX "CardShowSponsorship_contactId_idx" ON "CardShowSponsorship"("contactId");

-- CreateIndex
CREATE INDEX "CardShowExpense_eventId_idx" ON "CardShowExpense"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowContact_mailboxHmac_key" ON "CardShowContact"("mailboxHmac");

-- CreateIndex
CREATE INDEX "CardShowContact_nameNorm_idx" ON "CardShowContact"("nameNorm");

-- CreateIndex
CREATE INDEX "CardShowContactNote_contactId_eventId_createdAt_idx" ON "CardShowContactNote"("contactId", "eventId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowTicketOrder_number_key" ON "CardShowTicketOrder"("number");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowTicketOrder_stripePaymentIntentId_key" ON "CardShowTicketOrder"("stripePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowTicketOrder_clientKey_key" ON "CardShowTicketOrder"("clientKey");

-- CreateIndex
CREATE INDEX "CardShowTicketOrder_eventId_status_idx" ON "CardShowTicketOrder"("eventId", "status");

-- CreateIndex
CREATE INDEX "CardShowTicketOrder_contactId_idx" ON "CardShowTicketOrder"("contactId");

-- CreateIndex
CREATE INDEX "CardShowTicketOrder_mailboxHmac_idx" ON "CardShowTicketOrder"("mailboxHmac");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowTicket_codeHash_key" ON "CardShowTicket"("codeHash");

-- CreateIndex
CREATE INDEX "CardShowTicket_orderId_idx" ON "CardShowTicket"("orderId");

-- CreateIndex
CREATE INDEX "CardShowTicket_eventId_status_idx" ON "CardShowTicket"("eventId", "status");

-- CreateIndex
CREATE INDEX "CardShowTournamentEntry_tournamentId_status_idx" ON "CardShowTournamentEntry"("tournamentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowTournamentEntry_ticketId_tournamentId_key" ON "CardShowTournamentEntry"("ticketId", "tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowArrival_ticketId_dayId_key" ON "CardShowArrival"("ticketId", "dayId");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowCashCut_eventId_dayId_seq_key" ON "CardShowCashCut"("eventId", "dayId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "CardShowNoticeSend_eventId_contactId_kind_key" ON "CardShowNoticeSend"("eventId", "contactId", "kind");

-- AddForeignKey
ALTER TABLE "CardShowEventDay" ADD CONSTRAINT "CardShowEventDay_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTournament" ADD CONSTRAINT "CardShowTournament_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTournament" ADD CONSTRAINT "CardShowTournament_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "CardShowEventDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTable" ADD CONSTRAINT "CardShowTable_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTable" ADD CONSTRAINT "CardShowTable_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CardShowContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowSponsorship" ADD CONSTRAINT "CardShowSponsorship_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowSponsorship" ADD CONSTRAINT "CardShowSponsorship_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CardShowContact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowExpense" ADD CONSTRAINT "CardShowExpense_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowContactNote" ADD CONSTRAINT "CardShowContactNote_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CardShowContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowContactNote" ADD CONSTRAINT "CardShowContactNote_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTicketOrder" ADD CONSTRAINT "CardShowTicketOrder_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTicketOrder" ADD CONSTRAINT "CardShowTicketOrder_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CardShowContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTicketOrder" ADD CONSTRAINT "CardShowTicketOrder_cashCutId_fkey" FOREIGN KEY ("cashCutId") REFERENCES "CardShowCashCut"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTicket" ADD CONSTRAINT "CardShowTicket_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "CardShowTicketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTicket" ADD CONSTRAINT "CardShowTicket_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTournamentEntry" ADD CONSTRAINT "CardShowTournamentEntry_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "CardShowTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTournamentEntry" ADD CONSTRAINT "CardShowTournamentEntry_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "CardShowTournament"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowTournamentEntry" ADD CONSTRAINT "CardShowTournamentEntry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "CardShowTicketOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowArrival" ADD CONSTRAINT "CardShowArrival_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "CardShowTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowArrival" ADD CONSTRAINT "CardShowArrival_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "CardShowEventDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowCashCut" ADD CONSTRAINT "CardShowCashCut_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowCashCut" ADD CONSTRAINT "CardShowCashCut_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "CardShowEventDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowNoticeSend" ADD CONSTRAINT "CardShowNoticeSend_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CardShowEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardShowNoticeSend" ADD CONSTRAINT "CardShowNoticeSend_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CardShowContact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── CHECK de forma (defensa en profundidad; el servicio valida antes) ───────────────────────────────────────────────
ALTER TABLE "CardShowEvent"
  ADD CONSTRAINT "CardShowEvent_entry_price_chk" CHECK ("entryPriceCents" IS NULL OR "entryPriceCents" BETWEEN 1000 AND 100000000),
  ADD CONSTRAINT "CardShowEvent_table_price_chk" CHECK ("tablePriceCents" IS NULL OR "tablePriceCents" BETWEEN 0 AND 100000000),
  ADD CONSTRAINT "CardShowEvent_entry_cap_chk" CHECK ("entryCapacity" IS NULL OR "entryCapacity" > 0),
  ADD CONSTRAINT "CardShowEvent_max_per_order_chk" CHECK ("maxPerOrder" BETWEEN 1 AND 10);
ALTER TABLE "CardShowTournament"
  ADD CONSTRAINT "CardShowTournament_price_chk" CHECK ("priceCents" BETWEEN 1000 AND 100000000),
  ADD CONSTRAINT "CardShowTournament_cap_chk" CHECK ("capacity" IS NULL OR "capacity" > 0),
  ADD CONSTRAINT "CardShowTournament_prize_chk" CHECK ("prizePlannedCostCents" IS NULL OR "prizePlannedCostCents" BETWEEN 0 AND 100000000);
ALTER TABLE "CardShowTable"
  ADD CONSTRAINT "CardShowTable_price_chk" CHECK ("priceCents" BETWEEN 0 AND 100000000),
  ADD CONSTRAINT "CardShowTable_number_chk" CHECK ("number" >= 1);
ALTER TABLE "CardShowSponsorship"
  ADD CONSTRAINT "CardShowSponsorship_amount_chk" CHECK ("amountCents" BETWEEN 0 AND 100000000);
ALTER TABLE "CardShowExpense"
  ADD CONSTRAINT "CardShowExpense_planned_chk" CHECK ("plannedCents" BETWEEN 0 AND 100000000),
  ADD CONSTRAINT "CardShowExpense_paid_chk" CHECK ("paidCents" IS NULL OR "paidCents" BETWEEN 0 AND 100000000),
  ADD CONSTRAINT "CardShowExpense_paid_pair_chk" CHECK (("paidCents" IS NULL) = ("paidAt" IS NULL));
ALTER TABLE "CardShowContactNote"
  ADD CONSTRAINT "CardShowContactNote_text_chk" CHECK (char_length("text") BETWEEN 1 AND 1000);
ALTER TABLE "CardShowTicketOrder"
  ADD CONSTRAINT "CardShowTicketOrder_total_chk" CHECK ("totalCents" >= 0);
ALTER TABLE "CardShowTicket"
  ADD CONSTRAINT "CardShowTicket_minor_chk" CHECK (("guardianConsentAt" IS NOT NULL) = "isMinor"),
  ADD CONSTRAINT "CardShowTicket_price_chk" CHECK ("entryPriceCents" >= 0);
ALTER TABLE "CardShowCashCut"
  ADD CONSTRAINT "CardShowCashCut_amounts_chk" CHECK ("expectedCents" >= 0 AND "countedCents" >= 0);

-- Un Player ID solo puede estar una vez en un torneo mientras la inscripción esté viva (§1, índice único parcial).
CREATE UNIQUE INDEX "CardShowTournamentEntry_live_player_key"
  ON "CardShowTournamentEntry" ("tournamentId", "playerId")
  WHERE "playerId" IS NOT NULL AND "status" IN ('reserved', 'valid');

-- ── Único dato que inserta la migración: el evento LEGADO dic-2026 (solo lectura; fuera de Finanzas) ───────────────────
-- `announceAt` = un día antes del primer registro (así todo registro viejo cae en la ventana de este evento); si no hay
-- registros, la fecha de la landing. Horario de los dos días = día completo (no se inventan horas del evento real).
INSERT INTO "CardShowEvent" ("id", "slug", "name", "shortName", "venueName", "isLegacy", "announceAt", "doorCardEnabled", "cashEnabled", "updatedAt")
VALUES (
  'cs-event-2026-12', '2026-12', 'Card Show CDMX diciembre 2026', 'Dic 2026', 'Ciudad de México', true,
  COALESCE(
    (SELECT LEAST(
        (SELECT MIN("createdAt") FROM "CardShowLead"),
        (SELECT MIN("createdAt") FROM "CardShowPlayerSignup")
      ) - INTERVAL '1 day'),
    TIMESTAMP '2026-10-16 00:00:00'),
  false, false, CURRENT_TIMESTAMP
)
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "CardShowEventDay" ("id", "eventId", "date", "opensAt", "closesAt") VALUES
  ('cs-day-2026-12-05', 'cs-event-2026-12', DATE '2026-12-05', '00:00', '23:59'),
  ('cs-day-2026-12-06', 'cs-event-2026-12', DATE '2026-12-06', '00:00', '23:59')
ON CONFLICT ("eventId", "date") DO NOTHING;
