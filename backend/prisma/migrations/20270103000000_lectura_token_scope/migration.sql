-- §LECTURA (API_CONTRACT_LECTURA §3, LEC-17): alcance del token de máquina. SOLO ADITIVA: 1 columna con DEFAULT constante
-- ('marketing-reader'), 0 filas reescritas con lógica propia (PG16 la añade sin reescribir la tabla); los tokens existentes quedan válidos.
-- REVERSA: ALTER TABLE "MarketingApiToken" DROP CONSTRAINT "MarketingApiToken_scope_check"; ALTER TABLE "MarketingApiToken" DROP COLUMN "scope"; DELETE FROM "_prisma_migrations" WHERE migration_name = '20270103000000_lectura_token_scope'
ALTER TABLE "MarketingApiToken" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'marketing-reader';
ALTER TABLE "MarketingApiToken" ADD CONSTRAINT "MarketingApiToken_scope_check" CHECK ("scope" IN ('marketing-reader', 'finance-reader')) NOT VALID;
ALTER TABLE "MarketingApiToken" VALIDATE CONSTRAINT "MarketingApiToken_scope_check";
