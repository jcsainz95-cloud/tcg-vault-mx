-- §PEDIDOS-FALLIDOS (PF-1): motivo del pedido fallido + reserva del correo de recuperación. Solo aditiva, sin backfill:
-- los pedidos `failed` anteriores quedan con `failureReason` NULL («Sin motivo registrado»).
-- Reversa: DROP INDEX "Order_recovery_email_eligible_idx"; ALTER TABLE "Order" DROP COLUMN "failureReason", DROP COLUMN "failureDetail",
--   DROP COLUMN "failedAt", DROP COLUMN "recoveryEmailSentAt"; DROP TYPE "OrderFailureReason";
--   (el código previo ignora las columnas).
CREATE TYPE "OrderFailureReason" AS ENUM ('expired', 'bank_declined', 'canceled', 'superseded', 'internal_error', 'other');
ALTER TABLE "Order"
  ADD COLUMN "failureReason" "OrderFailureReason",
  ADD COLUMN "failureDetail" VARCHAR(40),
  ADD COLUMN "failedAt" TIMESTAMP(3),
  ADD COLUMN "recoveryEmailSentAt" TIMESTAMP(3);
-- Índice parcial del job de recuperación (§4): solo lo elegible, sin tocar el resto de la tabla.
CREATE INDEX "Order_recovery_email_eligible_idx" ON "Order"("failedAt")
  WHERE "status" = 'failed' AND "recoveryEmailSentAt" IS NULL AND "failureReason" IN ('expired', 'bank_declined');
