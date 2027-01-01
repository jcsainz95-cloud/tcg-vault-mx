-- §USO-FUNCIONES §4 (marketing 3 de 4): contador diario ANÓNIMO de listas pegadas. Aditiva: una tabla nueva con (día, total).
-- ⛔ Sin usuario, sesión, IP, cookie, texto de la lista, cartas ni hora.
-- Revertir = dejar de escribir; la tabla puede quedarse.
CREATE TABLE "ListPasteDailyCount" (
    "day" DATE NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ListPasteDailyCount_pkey" PRIMARY KEY ("day")
);

-- Fila marca: el día CDMX en que corre la migración, en 0. Dice desde cuándo se mide («No medido» antes de ese día).
INSERT INTO "ListPasteDailyCount" ("day", "count")
VALUES ((now() AT TIME ZONE 'America/Mexico_City')::date, 0)
ON CONFLICT ("day") DO NOTHING;
