-- §REPORTES-A (RA-9; API_CONTRACT_REPORTES_A §6.4). SOLO ADITIVA: 2 tablas nuevas + lista precargada de conceptos SIN montos.
-- REVERSA: DROP TABLE "FixedCostAmount"; DROP TABLE "FixedCostConcept";   (y DELETE FROM "_prisma_migrations" WHERE migration_name = '20261228100000_reports_a_fixed_costs')
CREATE TABLE "FixedCostConcept" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "presetKey" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "FixedCostConcept_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FixedCostAmount" (
    "id" TEXT NOT NULL,
    "conceptId" TEXT NOT NULL,
    "effectiveMonth" DATE NOT NULL,
    "monthlyCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "FixedCostAmount_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FixedCostAmount_monthlyCents_check" CHECK ("monthlyCents" >= 0),
    CONSTRAINT "FixedCostAmount_effectiveMonth_day1_check" CHECK (EXTRACT(DAY FROM "effectiveMonth") = 1)
);

CREATE UNIQUE INDEX "FixedCostConcept_nameKey_key" ON "FixedCostConcept"("nameKey");
CREATE UNIQUE INDEX "FixedCostConcept_presetKey_key" ON "FixedCostConcept"("presetKey");
CREATE INDEX "FixedCostAmount_effectiveMonth_idx" ON "FixedCostAmount"("effectiveMonth");
CREATE UNIQUE INDEX "FixedCostAmount_conceptId_effectiveMonth_key" ON "FixedCostAmount"("conceptId", "effectiveMonth");

ALTER TABLE "FixedCostAmount" ADD CONSTRAINT "FixedCostAmount_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "FixedCostConcept"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Lista precargada (API_CONTRACT_REPORTES §4), SIN montos (estado «por capturar»). Idempotente por `presetKey`.
INSERT INTO "FixedCostConcept" ("id", "name", "nameKey", "presetKey") VALUES
  (gen_random_uuid()::text, 'Vercel (página)', 'vercel (página)', 'vercel'),
  (gen_random_uuid()::text, 'Railway (servidor)', 'railway (servidor)', 'railway_server'),
  (gen_random_uuid()::text, 'Railway (base de datos Postgres)', 'railway (base de datos postgres)', 'railway_postgres'),
  (gen_random_uuid()::text, 'Railway (Redis)', 'railway (redis)', 'railway_redis'),
  (gen_random_uuid()::text, 'Cloudflare R2 (archivos y fotos)', 'cloudflare r2 (archivos y fotos)', 'cloudflare_r2'),
  (gen_random_uuid()::text, 'Resend (correos)', 'resend (correos)', 'resend'),
  (gen_random_uuid()::text, 'PokemonPriceTracker (precios)', 'pokemonpricetracker (precios)', 'pokemonpricetracker'),
  (gen_random_uuid()::text, 'PokeTrace (precios)', 'poketrace (precios)', 'poketrace'),
  (gen_random_uuid()::text, 'Sentry (errores; uso por confirmar)', 'sentry (errores; uso por confirmar)', 'sentry'),
  (gen_random_uuid()::text, 'Dominio', 'dominio', 'domain'),
  (gen_random_uuid()::text, 'Google Workspace', 'google workspace', 'google_workspace'),
  (gen_random_uuid()::text, 'Contabilidad', 'contabilidad', 'accounting'),
  (gen_random_uuid()::text, 'Claude', 'claude', 'claude')
ON CONFLICT ("presetKey") DO NOTHING;
