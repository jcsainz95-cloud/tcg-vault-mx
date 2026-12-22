/**
 * DECKS-META Fase 2 — PARSERS de HTML de Limitless (PUROS, sin I/O). Norma: spec §2.
 *
 * Tres parsers, tres niveles de confianza:
 *  - `parseHomeIndex`  — VERIFICADO contra `home-index.html` (§2.1). Da formatCode + bloques `.leader`.
 *  - `parseArchetypePage` — VERIFICADO contra `archetype-284.html` (§2.2). Metadata + `core-card`
 *    (~18); ⛔ NUNCA sirve para las 60 (se documenta para dejar por escrito por qué NO se usa).
 *  - `parseDeckListHtml` — DOCUMENTADO, sin fixture (§2.3, supuesto A1). Emite la MISMA `ParsedLine[]`
 *    que el parser de texto de Fase 1, así que alimenta el matcher intacto. Es la pieza que el
 *    DRY-RUN de prod valida/ajusta; por eso está AISLADA y a la DEFENSIVA (0 asunciones duras).
 *
 * Seguridad (§9): el árbol (`limitless-dom`, sobre parse5) NO ejecuta scripts, NO hace red, NO `eval`, y
 * acota profundidad, nodos y atributos del HTML ajeno (`LimitlessHtmlLimitError`). El HTML crudo jamás se
 * persiste; sólo salen campos tipados y acotados.
 */
import { Logger } from '@nestjs/common';
import { attr, findAll, findFirst, hasClass, is, parseDom, text, textWithout, type Dom, type El, type Match } from './limitless-dom';
import type { ParsedLine, ParseResult, ParsedGroup } from './deck-list.parser';
import { isValidLimitlessId, isValidFormatCode } from './limitless.config';

/** Sólo para avisos de procedencia (p. ej. discrepancia de formato h2/href, §2.1). Sin I/O de red. */
const logger = new Logger('LimitlessHtmlParser');

// ── Home index (§2.1) ─────────────────────────────────────────────────────────────────────────────

/** Un bloque `.leader` de la home. Campos `null` cuando el markup no los trae (el canary decide). */
export interface HomeLeader {
  archetypeId: string | null;
  name: string | null;
  rank: number | null;
  sharePct: number | null;
  listId: string | null;
  sourceTournament: string | null;
  /**
   * rev `decks-portada` (ARCHITECTURE §12.4.1): la PORTADA que Limitless pinta para el arquetipo, leída
   * SOLO del `alt` de `a.leader-image img` («TWM-25»). `number` CRUDO (el casado normaliza). `null` si el
   * `alt` falta o no valida. ⛔ El `src` NO se usa (arte externo, y una 2.ª fuente que puede discrepar).
   */
  cover: HomeLeaderCover | null;
}

export interface HomeLeaderCover {
  setCode: string;
  number: string;
}

export interface HomeIndexResult {
  /** Código de formato del `<h2>Top Decks (CODE)</h2>` (respaldo: enlace de ranking). Validado. */
  formatCode: string | null;
  leaders: HomeLeader[];
  /** Total de bloques `.leader` vistos (para C5: home parseable). */
  totalBlocks: number;
}

export { LimitlessHtmlLimitError } from './limitless-dom';

const RANK_NAME = /^(\d+)\.\s*(.+)$/;
const SHARE = /(?<![\d.])([\d.]+)\s*%/; // el lookbehind evita el retroceso cuadrático en rachas de dígitos
const FORMAT_IN_H2 = /Top Decks\s*\(([A-Za-z-]+)\)/;
const FORMAT_IN_HREF = /[?&]format=([A-Za-z-]+)/;
/**
 * `alt` de la portada: `SET-NÚM`. El set se separa por el ÚLTIMO guion (el grupo 1 es codicioso y
 * admite guiones internos, «SV-P-12» ⇒ SV-P / 12). El set empieza Y termina en alfanumérico: «TWM--25»
 * no se lee como set «TWM-» (QA 5). Cotas: set ≤ 10, número ≤ 8, total ≤ 20.
 */
const COVER_ALT = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,8}[A-Za-z0-9])?)-([A-Za-z0-9]{1,8})$/;
const COVER_ALT_MAX_LEN = 20;

/** Portada desde el `alt` (ya recortado). Lo que no valide ⇒ `null` (no toca el resto del bloque). */
export function parseCoverAlt(alt: string | undefined | null): HomeLeaderCover | null {
  const v = (alt ?? '').trim();
  if (!v || v.length > COVER_ALT_MAX_LEN) return null;
  const m = COVER_ALT.exec(v);
  return m ? { setCode: m[1], number: m[2] } : null;
}

export function parseHomeIndex(html: string): HomeIndexResult {
  const dom = parseDom(html);

  // formatCode: la FUENTE DE VERDAD es el <h2>Top Decks (CODE)</h2> (§2.1); el enlace de ranking
  // («/decks?format=CODE») es sólo RESPALDO. Se derivan ambos por separado para poder avisar si
  // difieren (posible cambio de markup del tercero): gana el <h2>, pero la discrepancia se loguea.
  let h2Format: string | null = null;
  for (const el of findAll(dom, null, is('h2'))) {
    const m = FORMAT_IN_H2.exec(text(dom, el));
    if (m && isValidFormatCode(m[1])) {
      h2Format = m[1];
      break;
    }
  }

  let hrefFormat: string | null = null;
  const rankingLink = findFirst(dom, null, (el) => el.tag === 'a' && (attr(el, 'href') ?? '').includes('/decks?format='));
  const hm = FORMAT_IN_HREF.exec(attr(rankingLink, 'href') ?? '');
  if (hm && isValidFormatCode(hm[1])) hrefFormat = hm[1];

  if (h2Format && hrefFormat && h2Format !== hrefFormat) {
    logger.warn(`formatCode discrepancia: <h2>=${h2Format} vs href=${hrefFormat}; gana el <h2> (§2.1).`);
  }
  const formatCode: string | null = h2Format ?? hrefFormat;

  // Bloques: `div.top-leaders > div.leader` (§2.1). Descendiente (superset tolerante); respaldo `.leader`.
  let blocks = findAll(dom, null, is('', 'top-leaders'), is('', 'leader'));
  if (blocks.length === 0) blocks = findAll(dom, null, is('', 'leader'));

  const leaders: HomeLeader[] = blocks.map((el) => parseLeaderBlock(dom, el));

  // Aviso operativo (§12.4.1): hay bloques pero NINGUNA portada válida ⇒ posible cambio de markup del
  // tercero. NO es un check del canario: la portada nunca bloquea (la teja cae a la regla por nombre).
  if (blocks.length > 0 && leaders.every((l) => l.cover === null)) {
    logger.warn(`portada: ${blocks.length} bloques .leader y ninguna portada válida en a.leader-image img[alt] (¿cambió el markup?).`);
  }

  return { formatCode, leaders, totalBlocks: blocks.length };
}

function parseLeaderBlock(dom: Dom, block: El): HomeLeader {
  // archetypeId: a.leader-details (o a.leader-image) href → /decks/<id>
  const detailsHref = attr(findFirst(dom, block, is('a', 'leader-details')), 'href') ?? '';
  const imageHref = attr(findFirst(dom, block, is('a', 'leader-image')), 'href') ?? '';
  const archetypeId = matchId(detailsHref, /^\/decks\/(\d+)\/?$/) ?? matchId(imageHref, /^\/decks\/(\d+)\/?$/);

  // rank + nombre: a.leader-details div.text-lg.font-bold → "1. Dragapult"
  const nameRaw = text(dom, findFirst(dom, block, is('a', 'leader-details'), is('div', 'text-lg', 'font-bold'))).slice(0, NAME_MAX * 8);
  let rank: number | null = null;
  let name: string | null = null;
  const rn = RANK_NAME.exec(nameRaw);
  if (rn) {
    rank = Number(rn[1]);
    name = cleanText(rn[2], NAME_MAX) || null;
  } else if (nameRaw) {
    name = cleanText(nameRaw, NAME_MAX) || null;
  }

  // share %: el div dentro de leader-details cuyo texto trae un porcentaje.
  let sharePct: number | null = null;
  for (const d of findAll(dom, block, is('a', 'leader-details'), is('div'))) {
    const m = SHARE.exec(text(dom, d));
    if (m) sharePct = sanitizeSharePct(Number(m[1]));
    if (sharePct != null) break;
  }

  // listId: a.leader-decklist href → /decks/list/<id>
  const decklistAnchor = findFirst(dom, block, is('a', 'leader-decklist'));
  const listId = matchId(attr(decklistAnchor, 'href') ?? '', /^\/decks\/list\/(\d+)\/?$/);

  // Descripción de la lista: el div de leader-decklist SIN `.text-sm` (el `.text-sm` es "Featured Decklist").
  const divs = decklistAnchor ? findAll(dom, decklistAnchor, (el) => el.tag === 'div' && !hasClass(el, 'text-sm')) : [];
  const tournamentDiv = divs[divs.length - 1];
  const sourceTournament = tournamentDiv ? cleanText(text(dom, tournamentDiv), SOURCE_TOURNAMENT_MAX) || null : null;

  // Portada: fuente ÚNICA = `alt` del img de a.leader-image (§12.4.1).
  const cover = parseCoverAlt(attr(findFirst(dom, block, is('a', 'leader-image'), is('img')), 'alt'));

  return { archetypeId, name, rank, sharePct, listId, sourceTournament, cover };
}

/** §DECKS-TOP-FUENTE.14: topes de los campos que salen del HTML de un tercero. */
export const NAME_MAX = 80;
export const SOURCE_TOURNAMENT_MAX = 120;

/** Texto limpio: sin control/HTML residual, espacios colapsados, recortado a `max`. El recorte va ANTES de normalizar (entrada de 200 KB). */
export function cleanText(raw: string, max: number): string {
  return raw
    .slice(0, max * 8)
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** `sharePct` finito y en 0..100; si no ⇒ `null`. */
export function sanitizeSharePct(v: number): number | null {
  return Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
}

function matchId(value: string, re: RegExp): string | null {
  const m = re.exec(value.trim());
  return m && isValidLimitlessId(m[1]) ? m[1] : null;
}

// ── Página de arquetipo (§2.2) — metadata + core-card (NUNCA las 60) ──────────────────────────────

export interface ArchetypePageResult {
  name: string | null;
  /** Cartas núcleo `div.deck-core > div.core-card img.card[data-set][data-number]` (~18; insuficiente). */
  coreCards: { setCode: string; number: string }[];
}

export function parseArchetypePage(html: string): ArchetypePageResult {
  const dom = parseDom(html);
  const name = text(dom, findFirst(dom, null, is('h1', 'name'))) || null;
  const coreCards: { setCode: string; number: string }[] = [];
  const coreImg: Match = (el) => is('img', 'card')(el) && attr(el, 'data-set') != null && attr(el, 'data-number') != null;
  for (const el of findAll(dom, null, is('div', 'deck-core'), is('div', 'core-card'), coreImg)) {
    const setCode = (attr(el, 'data-set') ?? '').trim();
    const number = (attr(el, 'data-number') ?? '').trim();
    if (setCode && number) coreCards.push({ setCode, number });
  }
  return { name, coreCards };
}

// ── Página de lista completa (§2.3) — las 60. DOCUMENTADO, sin fixture (A1). ──────────────────────

const GROUP_HEADER = /^\s*(Pok[eé]mon|Trainer|Energy)\b/i;

function sectionToGroup(raw: string): ParsedGroup {
  const s = raw.toLowerCase();
  if (s.startsWith('trainer')) return 'trainer';
  if (s.startsWith('energy')) return 'energy';
  return 'pokemon';
}

/**
 * Parsea la lista completa a `ParsedLine[]`. DEFENSIVO por diseño (§2.3 es estructura DOCUMENTADA, no
 * verificada): recorre el árbol en orden de documento; una `.decklist-card` es una HOJA (no se
 * desciende a sus spans, para que un `card-name` como «Energy Search» no se confunda con un
 * encabezado de sección); el `group` lo fija el encabezado de columna «Pokémon (N) / Trainer (N) /
 * Energy (N)». El `group` es PROVISIONAL: el matcher de Fase 1 lo refina con el `supertype` de la
 * carta casada, así que un fallo de detección de columna sólo afecta el display de líneas NO casadas.
 * Una energía básica (`data-basic-energy`, o sin `data-set`/`data-number`) sale `isBasicEnergy=true`
 * y cuenta para las 60 por su `quantity` (nunca casa, y eso es correcto).
 */
export function parseDeckListHtml(html: string): ParseResult {
  const dom = parseDom(html);
  const lines: ParsedLine[] = [];
  let activeGroup: ParsedGroup = 'pokemon';
  const isCard = is('', 'decklist-card');

  // Elementos con alguna carta DENTRO (se marca subiendo desde cada carta, una sola vez por elemento).
  const holdsCard = new Set<El>();
  for (const el of dom.all) {
    if (!isCard(el)) continue;
    for (let p = el.parent; p && !holdsCard.has(p); p = p.parent) holdsCard.add(p);
  }

  // Recorrido en orden de documento con pila propia (⛔ sin recursión).
  const stack: El[] = [...dom.roots].reverse();
  for (let el = stack.pop(); el; el = stack.pop()) {
    if (el.tag === 'script' || el.tag === 'style') continue;

    if (isCard(el)) {
      const line = cardToLine(dom, el);
      if (line) lines.push({ ...line, group: line.isBasicEnergy ? 'energy' : activeGroup });
      continue; // HOJA: no descender a los spans internos de la carta.
    }

    // Encabezado de columna: SÓLO si su texto empieza por la sección Y NO contiene cartas dentro
    // (así el <div> contenedor de toda la columna no se toma por encabezado; sí su título).
    if (!holdsCard.has(el)) {
      const m = GROUP_HEADER.exec(text(dom, el));
      if (m) activeGroup = sectionToGroup(m[1]);
    }

    for (let i = el.children.length - 1; i >= 0; i--) stack.push(el.children[i]);
  }

  return { lines };
}

/** Una `.decklist-card` → `ParsedLine` (o `null` si no trae cantidad válida ⇒ ruido). */
function cardToLine(dom: Dom, el: El): ParsedLine | null {
  const dataSet = (attr(el, 'data-set') ?? '').trim();
  const dataNumber = (attr(el, 'data-number') ?? '').trim();
  const basicEnergy = attr(el, 'data-basic-energy');

  const countText = text(dom, findFirst(dom, el, is('span', 'card-count')));
  const quantity = Number(countText);
  if (!Number.isInteger(quantity) || quantity <= 0) return null;

  const name = text(dom, findFirst(dom, el, is('span', 'card-name')));

  // Energía básica: sin set/número (o marcada `data-basic-energy`). Se marca, no se inventa.
  if (basicEnergy != null || !dataSet || !dataNumber) {
    return {
      quantity,
      name: name || 'Basic Energy',
      setCode: null,
      number: null,
      group: 'energy',
      isBasicEnergy: true,
    };
  }

  return { quantity, name, setCode: dataSet, number: dataNumber, group: 'pokemon', isBasicEnergy: false };
}

// ── Índice de arquetipos `/decks` (§DECKS-TOP-FUENTE) ─────────────────────────────────────────────

/** Una fila de la tabla de `/decks`. */
export interface DecksIndexRow {
  archetypeId: string;
  rank: number;
  name: string;
  sharePct: number | null;
}

export interface DecksIndexResult {
  /** `Format: <CODE>` del filtro activo, sólo si valida como código («TEF-PBL»); si no ⇒ `null` (etiqueta genérica). */
  formatCode: string | null;
  /** Filas en orden de rank. */
  rows: DecksIndexRow[];
}

/**
 * Parsea la tabla `/decks` (`#`, sprite, `Deck`, `Points`, `Share`). Nombre = texto del enlace SIN la
 * anotación (`span.annotation`), igual que la portada («Dragapult», no «Dragapult ex»), para que el slug
 * de un deck ya publicado no cambie. Fila sin id válido, rank entero o nombre ⇒ se descarta.
 */
export function parseDecksIndex(html: string): DecksIndexResult {
  const dom = parseDom(html);
  const rows: DecksIndexRow[] = [];
  for (const tr of findAll(dom, null, is('table', 'data-table'), is('tr'))) {
    const tds = tr.children.filter(is('td'));
    if (tds.length < 3) continue;
    const a = findFirst(dom, tds[2], (el) => el.tag === 'a' && attr(el, 'href') != null);
    const archetypeId = matchId(attr(a, 'href') ?? '', /^\/decks\/(\d+)\/?$/);
    const rank = Number(text(dom, tds[0]));
    const name = a ? cleanText(textWithout(dom, a, is('', 'annotation')), NAME_MAX) : '';
    if (!archetypeId || !Number.isInteger(rank) || rank < 1 || !name) continue;
    const m = SHARE.exec(text(dom, tds[tds.length - 1]).slice(0, 200));
    rows.push({ archetypeId, rank, name, sharePct: m ? sanitizeSharePct(Number(m[1])) : null });
  }

  let formatCode: string | null = null;
  for (const li of findAll(dom, null, is('', 'active-options'), is('li'))) {
    const m = /Format:\s*([A-Za-z0-9-]+)/.exec(text(dom, li));
    if (m && isValidFormatCode(m[1])) {
      formatCode = m[1];
      break;
    }
  }
  return { formatCode, rows };
}

/**
 * De `/decks/<id>`: id de la PRIMERA lista de la tabla de torneos (+ el torneo del encabezado previo).
 * `null` ⇒ sin lista (el deck se salta, sin abortar la corrida).
 */
export function parseArchetypeFirstList(html: string): { listId: string; sourceTournament: string | null } | null {
  const dom = parseDom(html);
  let tournament: string | null = null;
  const listLink: Match = (el) => el.tag === 'a' && (attr(el, 'href') ?? '').startsWith('/decks/list/');
  for (const tr of findAll(dom, null, is('table', 'data-table'), is('tr'))) {
    const head = findFirst(dom, tr, is('th', 'sub-heading'));
    if (head) {
      tournament = cleanText(text(dom, head), SOURCE_TOURNAMENT_MAX) || null;
      continue;
    }
    const href = attr(findFirst(dom, tr, listLink), 'href') ?? '';
    const listId = matchId(href, /^\/decks\/list\/(\d+)\/?$/);
    if (listId) return { listId, sourceTournament: tournament };
  }
  return null;
}

/**
 * §DECKS-TOP-FUENTE.11: portada de `/decks/<id>` = `.picture img.card`, atributo `data-src` (respaldo `src`) con forma
 * `…/tpci/SET/SET_NUM[_R_EN].png`. Se reduce a `SET-NUM` y pasa por el MISMO validador que el `alt` de la home
 * (`parseCoverAlt`). Nunca se guarda la URL. Sin imagen o forma distinta ⇒ `null` (el llamante hereda la portada vigente).
 */
const TPCI_COVER = /\/tpci\/([A-Za-z0-9-]{1,10})\/([A-Za-z0-9-]{1,10})_([A-Za-z0-9]{1,8})(?:_|\.)/;

export function parseArchetypeCover(html: string): HomeLeaderCover | null {
  const dom = parseDom(html);
  const img = findFirst(dom, null, is('', 'picture'), is('img', 'card'));
  if (!img) return null;
  for (const key of ['data-src', 'src']) {
    const v = (attr(img, key) ?? '').trim().slice(0, 500);
    const m = TPCI_COVER.exec(v);
    if (m && m[1] === m[2]) {
      const c = parseCoverAlt(`${m[2]}-${m[3]}`);
      if (c) return c;
    }
  }
  return null;
}
