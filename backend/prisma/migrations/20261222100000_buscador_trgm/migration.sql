-- §BUSCADOR (API_CONTRACT_BUSCADOR §6, BUS-13) — aditiva. Reversión:
--   DROP INDEX IF EXISTS "Card_name_fold_trgm_idx"; DROP FUNCTION IF EXISTS tcg_fold(text);
--   ALTER TABLE "DemandTermMatch" DROP COLUMN "matchedName";   (las extensiones se pueden dejar)
-- pg_trgm y unaccent son extensiones «trusted» (PG ≥ 13): las crea el dueño de la BD sin superusuario. Si el rol NO puede
-- (insufficient_privilege) o la extensión no está instalada en el servidor, la migración NO falla: se omiten la función y el
-- índice y la app arranca (el endpoint search-assist responde `none`).

ALTER TABLE "DemandTermMatch" ADD COLUMN "matchedName" TEXT;

DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN insufficient_privilege OR undefined_file OR feature_not_supported THEN
    RAISE NOTICE 'buscador: no se pudo crear pg_trgm (%)', SQLERRM;
  END;
  BEGIN
    CREATE EXTENSION IF NOT EXISTS unaccent;
  EXCEPTION WHEN insufficient_privilege OR undefined_file OR feature_not_supported THEN
    RAISE NOTICE 'buscador: no se pudo crear unaccent (%)', SQLERRM;
  END;
END
$$;

-- Función de plegado INMUTABLE (unaccent solo es STABLE; no se puede indexar directo). El esquema de la extensión se resuelve
-- en la migración (queda calificado dentro del cuerpo: no depende del search_path de quien la ejecute, ni de pg_dump/restore).
DO $do$
DECLARE
  ns_unaccent text;
  ns_trgm text;
BEGIN
  SELECT n.nspname INTO ns_unaccent FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'unaccent';
  SELECT n.nspname INTO ns_trgm FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm';
  IF ns_unaccent IS NULL OR ns_trgm IS NULL THEN
    RAISE NOTICE 'buscador: sin pg_trgm/unaccent; se omiten tcg_fold() y el índice trigram (el difuso responde none)';
    RETURN;
  END IF;
  EXECUTE format(
    $f$CREATE OR REPLACE FUNCTION tcg_fold(text) RETURNS text
       LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
       AS $body$ SELECT btrim(regexp_replace(lower(%1$I.unaccent('%1$I.unaccent'::regdictionary, $1)), '\s+', ' ', 'g')) $body$$f$,
    ns_unaccent);
  EXECUTE format(
    'CREATE INDEX IF NOT EXISTS "Card_name_fold_trgm_idx" ON "Card" USING gin (tcg_fold("name") %I.gin_trgm_ops)',
    ns_trgm);
EXCEPTION WHEN insufficient_privilege OR feature_not_supported OR undefined_function OR undefined_object OR undefined_file THEN
  RAISE NOTICE 'buscador: no se pudo crear tcg_fold()/índice trigram (%); el difuso responde none', SQLERRM;
END
$do$;
