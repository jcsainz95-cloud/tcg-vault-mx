-- §CS-RECUPERA (CSR-5, CSR-9). SOLO ADITIVA: 1 enum, 2 columnas NULL en CardShowContact (sin backfill: los contactos anteriores quedan «Sin tipo»)
-- y 1 tabla nueva (cola con reintento de los correos de vendedor/patrocinador).
CREATE TYPE "CardShowContactKind" AS ENUM ('attendee', 'vendor', 'sponsor');
ALTER TABLE "CardShowContact" ADD COLUMN "kind" "CardShowContactKind";
ALTER TABLE "CardShowContact" ADD COLUMN "vendorGame" TEXT;

CREATE TABLE "CardShowSignupMail" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "kind" "CardShowContactKind" NOT NULL,
    "mailType" TEXT NOT NULL,
    "status" "CardShowNoticeStatus" NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardShowSignupMail_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CardShowSignupMail_mailType_check" CHECK ("mailType" IN ('internal', 'confirm'))
);
CREATE UNIQUE INDEX "CardShowSignupMail_contactId_kind_mailType_key" ON "CardShowSignupMail"("contactId", "kind", "mailType");
CREATE INDEX "CardShowSignupMail_status_nextAttemptAt_idx" ON "CardShowSignupMail"("status", "nextAttemptAt");
ALTER TABLE "CardShowSignupMail" ADD CONSTRAINT "CardShowSignupMail_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CardShowContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
