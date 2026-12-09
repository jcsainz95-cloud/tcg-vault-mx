-- §CARDSHOW-EVENTOS entrega 2: «Avísame del próximo» deja su origen en CardShowLead. Aditiva (solo agrega un valor; ninguna fila cambia).
-- Archivo aparte: `ALTER TYPE … ADD VALUE` no puede usarse en la misma transacción en que se agrega.
ALTER TYPE "CardShowLeadSource" ADD VALUE IF NOT EXISTS 'notify_next';
