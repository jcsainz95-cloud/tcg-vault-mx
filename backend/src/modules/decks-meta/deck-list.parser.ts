/**
 * DECKS-META §3.2/§4 (Fase 1) — PARSER del formato de exportación Limitless / TCG Live.
 *
 * Diseño: `docs/specs/DECKS_META_ARCH.md §3.2`. Es PURO (sin I/O): come texto y devuelve líneas
 * crudas. NO empareja a `Card` (eso es `DeckMatcherService`, que usa `ptcgoCode`+`número`, NUNCA el
 * nombre). Un solo motor sirve las tres bocas: pegar-lista (H3), traído semanal (Fase 2) y curaduría
 * manual (Fase 1). §PEGAR-LISTA (`docs/API_CONTRACT_DECKS_META.md` §4): toda línea no vacía que no produjo carta
 * ni energía y no es encabezado o pie sale en `skipped`; `paste` la devuelve al visitante (la curaduría manual aún
 * la omite). El caller decide `422` si NO hay líneas de carta.
 *
 * Formato de una línea de carta (Limitless / TCG Live):
 *   `4 Dragapult ex TWM 130`  →  {qty:4, name:"Dragapult ex", setCode:"TWM", number:"130"}
 * El `número` admite prefijo/sufijo alfabético (`TG12`, `SV107`, `H31`), que `Card.numberPrefix` ya
 * modela (§4.22b). El `setCode` es el `ptcgoCode` del set (`TWM`, `30C`, `N1`, `PR-SV`: ver `CARD_LINE`).
 *
 * Encabezados de sección (`Pokémon: 12`, `Trainer: 20`, `Energy: 8`) fijan la SECCIÓN ACTIVA de la que
 * se deriva `group`; el pie (`Total Cards: 60`) y las líneas en blanco se ignoran. Una energía BÁSICA
 * sin set/número (`8 Basic Fire Energy`) sale con `group='energy'`, `isBasicEnergy=true` y sin
 * set/número: se MARCA, no se inventa una pieza (el matcher la deja `unmatched_basic_energy`).
 */

export type ParsedGroup = 'pokemon' | 'trainer' | 'energy';

export interface ParsedLine {
  quantity: number;
  name: string;
  /** `ptcgoCode` crudo del set; `null` sólo en energía básica sin identidad. */
  setCode: string | null;
  /** número crudo dentro del set; `null` sólo en energía básica sin identidad. */
  number: string | null;
  /** Provisional, derivado de la sección activa; el matcher lo refina con `supertype` al casar. */
  group: ParsedGroup;
  /** `true` = energía básica sin set/número ⇒ siempre legal, pero se marca, no se vende como línea. */
  isBasicEnergy: boolean;
}

export interface ParseResult {
  lines: ParsedLine[];
}

/** §PEGAR-LISTA 4.3: línea del texto pegado que no produjo nada. */
export interface SkippedLine {
  /** desde 1, contando las vacías. */
  line: number;
  /** recortada, máx. `SKIPPED_TEXT_MAX` caracteres. */
  text: string;
}

/** Resultado del parser de TEXTO (el de HTML, `parseDeckListHtml`, sigue devolviendo solo `ParseResult`). */
export interface TextParseResult extends ParseResult {
  /** TODAS las descartadas; el tope de las que se devuelven lo pone el caller. */
  skipped: SkippedLine[];
}

const SKIPPED_TEXT_MAX = 120;

// ⚠️ Estas regex corren sobre texto público de hasta 20 000 caracteres (una sola línea posible): ninguna puede tener
// dos tramos que se repartan la misma corrida de caracteres. Por eso `\s+(?!\s)` y `(?<!\s)\s+` (cada corrida de
// espacios se consume entera, desde un solo punto).

// Línea de carta con identidad: `<qty> <name> <SETCODE> <número alfanumérico>`, sobre la línea ya recortada.
// SETCODE (§PEGAR-LISTA 4.1): 2 a 5 letras o dígitos con al menos una letra, o con guion (`PR-SV`).
// `name` es no-greedy y se ancla contra el setCode+número finales, así absorbe nombres con espacios,
// apóstrofes y sufijos como "ex"/"V"/"VMAX".
const CARD_LINE =
  /^(\d+)\s+(?!\s)(.+?)(?<!\s)\s+((?=\d*[A-Za-z])[A-Za-z0-9]{2,5}|[A-Za-z]{1,4}-[A-Za-z0-9]{1,4})\s+([A-Za-z]*\d+[A-Za-z]*)$/;

// Energía (básica o cualquiera) sin set/número: `<qty> <...> Energy`. Sólo se prueba DESPUÉS de que
// `CARD_LINE` falla, así que una energía especial con set+número (`3 Reversal Energy PAL 192`) ya se
// llevó por la rama con identidad y NO cae aquí.
const BASIC_ENERGY_LINE = /^(\d+)\s+(?!\s)(.*\bEnergy)$/i;

// Encabezado de sección: empieza por el nombre de la sección (NO por un dígito) y fija `group`.
const SECTION_HEADER = /^\s*(Pok[eé]mon|Trainer|Energy)\b/i;

// §PEGAR-LISTA 4.3: encabezados y pies que NO se reportan (línea ENTERA). `\s*(?:[:\-]\s*)?` es el `\s*[:\-]?\s*`
// del contrato sin los dos `\s*` contiguos.
const KNOWN_HEADER =
  /^#{0,2}\s*(?:Pok[eé]mon|Trainers?(?: Cards)?|Entrenador(?:es)?|Energy(?: Cards)?|Energ[ií]as?)\s*(?:[:\-]\s*)?\(?\d*\)?$/i;
const KNOWN_FOOTER = /^(?:Total(?: Cards)?|Total de cartas|Cartas totales)\s*(?:[:\-]\s*)?\d+$/i;

/** El `^\*{3,}.*\*{3,}$` del contrato, sin regex (como regex retrocede en cuadrático o peor). */
function isBannerLine(line: string): boolean {
  return line.length >= 6 && line.startsWith('***') && line.endsWith('***');
}

function toSkipped(line: string, index: number): SkippedLine {
  const text = line.length > SKIPPED_TEXT_MAX ? `${line.slice(0, SKIPPED_TEXT_MAX - 1)}…` : line;
  return { line: index + 1, text };
}

function sectionToGroup(raw: string): ParsedGroup {
  const s = raw.toLowerCase();
  if (s.startsWith('trainer')) return 'trainer';
  if (s.startsWith('energy')) return 'energy';
  return 'pokemon'; // "Pokémon" / "pokemon"
}

/**
 * Parsea el texto de una lista a líneas crudas. No lanza: un texto sin líneas válidas devuelve
 * `lines: []` y el caller (p. ej. `POST /decks-meta/paste`) responde `422 DECK_LIST_UNPARSEABLE`.
 */
export function parseDeckList(text: string): TextParseResult {
  const lines: ParsedLine[] = [];
  const skipped: SkippedLine[] = [];
  if (!text) return { lines, skipped };

  // Sin encabezado visto aún, las cartas con identidad caen a 'pokemon' (default conservador).
  let activeGroup: ParsedGroup = 'pokemon';

  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line === '') continue;

    // Una línea de carta SIEMPRE empieza por un dígito (la cantidad). Si no, sólo puede ser un
    // encabezado de sección (que fija `group`), un pie, o una línea que no sabemos leer (se reporta).
    if (!/^\d/.test(line)) {
      const header = SECTION_HEADER.exec(line);
      if (header) activeGroup = sectionToGroup(header[1]);
      if (!KNOWN_HEADER.test(line) && !KNOWN_FOOTER.test(line) && !isBannerLine(line)) {
        skipped.push(toSkipped(line, index));
      }
      continue;
    }

    const card = CARD_LINE.exec(line);
    if (card) {
      lines.push({
        quantity: Number(card[1]),
        name: card[2].trim(),
        setCode: card[3],
        number: card[4],
        group: activeGroup,
        isBasicEnergy: false,
      });
      continue;
    }

    // No casó como carta con identidad: ¿energía básica sin set/número?
    const energy = BASIC_ENERGY_LINE.exec(line);
    if (energy) {
      lines.push({
        quantity: Number(energy[1]),
        name: energy[2].trim(),
        setCode: null,
        number: null,
        group: 'energy', // una básica es energía aunque no haya encabezado de sección
        isBasicEnergy: true,
      });
      continue;
    }

    skipped.push(toSkipped(line, index));
  }

  return { lines, skipped };
}
