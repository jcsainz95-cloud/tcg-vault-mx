-- §CARDSHOW-EVENTOS entrega 2 (página pública y avisos). SOLO ADITIVA: 2 columnas con default en CardShowNoticeSend y 1 tabla nueva.
ALTER TABLE "CardShowNoticeSend" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CardShowNoticeSend" ADD COLUMN "nextAttemptAt" TIMESTAMP(3);

CREATE TABLE "CardShowImage" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "webp" BYTEA NOT NULL,
    "bytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardShowImage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CardShowImage_kind_check" CHECK ("kind" IN ('hero', 'logo'))
);
CREATE UNIQUE INDEX "CardShowImage_key_key" ON "CardShowImage"("key");
CREATE INDEX "CardShowImage_eventId_idx" ON "CardShowImage"("eventId");
