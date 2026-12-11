-- §SPEI re-gate QA I-1: saldo de Stripe leído al resolver «devuelto fuera de Stripe». SOLO ADITIVA: 1 columna nullable, sin backfill.
-- REVERSA: ALTER TABLE "SpeiBalanceReturn" DROP COLUMN "frozenCents"; DELETE FROM "_prisma_migrations" WHERE migration_name = '20261231000000_spei_frozen_cents'
ALTER TABLE "SpeiBalanceReturn" ADD COLUMN "frozenCents" INTEGER;
ALTER TABLE "SpeiBalanceReturn" ADD CONSTRAINT "SpeiBalanceReturn_frozen_check" CHECK ("frozenCents" IS NULL OR "frozenCents" >= 0);
