-- §CARDSHOW-EVENTOS entrega 1, cierre de gate (SOLO ADITIVA): identidad estable del contacto, campos borrados por el panel,
-- origen del consentimiento por fila fuente (CSE-S1) y candado de BD: el evento legado nunca recibe avisos de anuncio (CSE-S2).
ALTER TABLE "CardShowContact" ADD COLUMN "mailboxAliases" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "CardShowContact" ADD COLUMN "panelClearedFields" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "CardShowContact" ADD COLUMN "consentOrigins" JSONB NOT NULL DEFAULT '[]';

CREATE INDEX "CardShowContact_mailboxAliases_idx" ON "CardShowContact" USING GIN ("mailboxAliases");

-- Relleno desde las filas del legado dic-2026: un elemento por fila fuente confirmada (leads y preinscripciones de adultos).
UPDATE "CardShowContact" c SET "consentOrigins" = COALESCE((
  SELECT jsonb_agg(x.o ORDER BY x.o->>'consentAt', x.o->>'source', x.o->>'privacyVersion') FROM (
    SELECT DISTINCT jsonb_build_object('source', 'lead', 'type', l."type"::text, 'consentAt', to_char(l."consentAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'privacyVersion', l."privacyVersion") AS o
      FROM "CardShowLead" l WHERE l."mailboxHmac" = c."mailboxHmac" AND l."confirmedAt" IS NOT NULL AND l."utmContent" IS DISTINCT FROM 'menor_con_tutor'
    UNION
    SELECT DISTINCT jsonb_build_object('source', 'signup', 'consentAt', to_char(s."consentAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'privacyVersion', s."privacyVersion")
      FROM "CardShowPlayerSignup" s WHERE s."mailboxHmac" = c."mailboxHmac" AND s."confirmedAt" IS NOT NULL AND s."isMinor" = false
  ) x), '[]'::jsonb);

-- CSE-S2: ningún envío de «anuncio» puede apuntar al evento legado (ni por el trabajo de la entrega 2, ni a mano).
CREATE FUNCTION "card_show_notice_send_not_legacy"() RETURNS trigger AS $$
BEGIN
  IF NEW."kind" = 'announce' AND EXISTS (SELECT 1 FROM "CardShowEvent" e WHERE e."id" = NEW."eventId" AND e."isLegacy") THEN
    RAISE EXCEPTION 'CS_EVENT_LEGACY: el evento legado no recibe avisos de anuncio' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "CardShowNoticeSend_not_legacy" BEFORE INSERT OR UPDATE ON "CardShowNoticeSend"
  FOR EACH ROW EXECUTE FUNCTION "card_show_notice_send_not_legacy"();
