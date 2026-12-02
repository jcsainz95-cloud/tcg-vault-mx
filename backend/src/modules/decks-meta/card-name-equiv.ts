/**
 * §DECKS-NOMBRE (docs/DECISIONES.md) — equivalencia por NOMBRE normalizado para entrenadores y energías ESPECIALES.
 * Todo aquí es PURO (sin BD): `normalizeCardName`, las guardas y `buildEquivalentOffer`. El matcher NO se toca y
 * `MetaDeckCard.matchedCardId` nunca cambia: la equivalencia existe solo al armar la oferta de una lectura.
 */

/** Dial en `ConfigSetting` (default `true`, leído fail-open; `false` ⇒ comportamiento anterior). */
export const DIAL_NAME_EQUIV = 'decks_name_equiv_enabled';

/**
 * Nombres YA normalizados (`normalizeCardName`) que nunca se igualan por nombre. Arranca vacía (§DECKS-NOMBRE.10:
 * la legalidad de torneo no se pudo verificar). Se llena aquí si el reglamento resulta más estricto.
 */
export const NAME_EQUIV_EXCLUDED: ReadonlySet<string> = new Set<string>();

/** Subtipos que definen la FUNCIÓN de la carta (guarda 3: mismo conjunto, sin orden). */
const FUNCTIONAL_SUBTYPES: ReadonlySet<string> = new Set([
  'Item',
  'Supporter',
  'Stadium',
  'Pokémon Tool',
  'ACE SPEC',
  'Technical Machine',
  'Special',
  'Basic',
]);

/** §DECKS-NOMBRE.2 — única normalización: NFKD sin marcas, minúsculas, comillas/guiones tipográficos, espacios. */
export function normalizeCardName(name: string): string {
  return (name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’‘´`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[\s ]+/g, ' ')
    .trim();
}

/** Forma mínima de carta que necesitan las guardas. */
export interface EquivCard {
  id: string;
  name: string;
  number: string | null;
  supertype: string | null;
  subtypes: unknown;
  set: { ptcgoCode: string | null; name: string } | null;
}

function subtypeList(c: Pick<EquivCard, 'subtypes'>): string[] {
  return Array.isArray(c.subtypes) ? c.subtypes.filter((s): s is string => typeof s === 'string') : [];
}

/** Subtipos funcionales de la carta, ordenados (clave comparable). */
function functionalKey(c: Pick<EquivCard, 'subtypes'>): string {
  return [...new Set(subtypeList(c).filter((s) => FUNCTIONAL_SUBTYPES.has(s)))].sort().join('|');
}

/**
 * §DECKS-NOMBRE.1 — ¿la carta casada admite equivalentes? Entrenador, o energía con subtipo «Special». El supertype nulo,
 * los subtipos vacíos o una energía sin «Special» ⇒ no (dato dudoso ⇒ no se adivina).
 */
export function isNameEquivEligible(c: EquivCard): boolean {
  if (!c.supertype || functionalKey(c) === '') return false;
  if (NAME_EQUIV_EXCLUDED.has(normalizeCardName(c.name))) return false;
  if (c.supertype === 'Trainer') return true;
  return c.supertype === 'Energy' && subtypeList(c).includes('Special');
}

/** §DECKS-NOMBRE.3 — guardas de la carta candidata frente a la exacta (nombre, supertype, función, distinta). */
export function isNameEquivalent(exact: EquivCard, cand: EquivCard): boolean {
  if (cand.id === exact.id) return false;
  if (!cand.supertype || cand.supertype !== exact.supertype) return false;
  if (normalizeCardName(cand.name) !== normalizeCardName(exact.name)) return false;
  const fk = functionalKey(cand);
  return fk !== '' && fk === functionalKey(exact);
}

/**
 * Variantes literales de un nombre para la consulta `Card.name IN (...)` (la BD no normaliza): original, apóstrofe
 * recto/tipográfico y con/sin acento en «Pokémon». La igualdad real se decide después con `normalizeCardName`.
 */
export function nameLookupVariants(name: string): string[] {
  const base = new Set<string>([name]);
  for (const n of [...base]) {
    base.add(n.replace(/[’‘´`]/g, "'"));
    base.add(n.replace(/'/g, '’'));
  }
  for (const n of [...base]) {
    base.add(n.replace(/Pokémon/g, 'Pokemon'));
    base.add(n.replace(/Pokemon/g, 'Pokémon'));
  }
  return [...base];
}

/** Pieza ofrecible (proyección neutra del catálogo) con la versión para el filtro de sello. */
export interface OfferUnit {
  inventoryItemId: string;
  priceMxnCents: number | null;
  version?: { key: string; language: string; stamp: unknown };
  folio?: string;
  /** Solo en piezas de una edición alterna (aditivo, §DECKS-NOMBRE.7). */
  cardId?: string;
}

export interface AlternateBlock {
  cardId: string;
  name: string;
  setCode: string | null;
  number: string | null;
  setName: string;
  qty: number;
  unitPriceMxnCents: number | null;
  inventoryItemIds: string[];
}

export interface EquivalentOffer {
  /** exactas primero, luego alternas; `length = min(quantity, exactas + alternas)`. */
  offered: OfferUnit[];
  /** `undefined` (no `[]`) si no se usó ninguna alterna. */
  alternates?: AlternateBlock[];
}

/**
 * §DECKS-NOMBRE.4-5 — la oferta de una línea. Exactas en su orden vigente; si faltan, alternas SIN sello, en inglés o
 * español, por precio ascendente (empate `en` antes que `es`, luego folio). `equivalents` = cartas que ya pasaron
 * `isNameEquivalent`; `unitsByCard` = piezas raw NM publicadas por carta (misma fuente de precio que la edición exacta).
 */
export function buildEquivalentOffer(
  quantity: number,
  exactUnits: readonly OfferUnit[],
  equivalents: readonly EquivCard[],
  unitsByCard: ReadonlyMap<string, readonly OfferUnit[]>,
): EquivalentOffer {
  const exact = exactUnits.slice(0, quantity);
  const missing = quantity - exact.length;
  if (missing <= 0 || equivalents.length === 0) return { offered: [...exact] };

  const pool: { unit: OfferUnit; card: EquivCard }[] = [];
  for (const card of equivalents) {
    for (const u of unitsByCard.get(card.id) ?? []) {
      const v = u.version;
      if (v && v.stamp != null) continue; // sello/liga: no es una copia de juego equivalente
      if (v && v.language !== 'en' && v.language !== 'es') continue;
      pool.push({ unit: u, card });
    }
  }
  const lang = (u: OfferUnit) => (u.version?.language === 'es' ? 1 : 0);
  pool.sort((a, b) => {
    const pa = a.unit.priceMxnCents ?? Number.MAX_SAFE_INTEGER;
    const pb = b.unit.priceMxnCents ?? Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    if (lang(a.unit) !== lang(b.unit)) return lang(a.unit) - lang(b.unit);
    const f = (a.unit.folio ?? '').localeCompare(b.unit.folio ?? '');
    return f !== 0 ? f : a.unit.inventoryItemId.localeCompare(b.unit.inventoryItemId);
  });
  const taken = pool.slice(0, missing);
  if (taken.length === 0) return { offered: [...exact] };

  const blocks = new Map<string, AlternateBlock>();
  const alt: OfferUnit[] = [];
  for (const { unit, card } of taken) {
    alt.push({ ...unit, cardId: card.id });
    const b = blocks.get(card.id);
    if (b) {
      b.qty += 1;
      b.inventoryItemIds.push(unit.inventoryItemId);
    } else {
      blocks.set(card.id, {
        cardId: card.id,
        name: card.name,
        setCode: card.set?.ptcgoCode ?? null,
        number: card.number ?? null,
        setName: card.set?.name ?? '',
        qty: 1,
        unitPriceMxnCents: unit.priceMxnCents,
        inventoryItemIds: [unit.inventoryItemId],
      });
    }
  }
  return { offered: [...exact, ...alt], alternates: [...blocks.values()] };
}

/** Línea mínima que entra a la oferta (la misma forma para detalle, paste y listado). */
export interface OfferLine {
  quantity: number;
  matchStatus: string;
  matchedCard: (EquivCard & { id: string }) | null;
}

export interface OfferContext {
  unitsByCard: ReadonlyMap<string, readonly OfferUnit[]>;
  /** Cartas equivalentes ya filtradas por guardas, por id de la carta EXACTA. Vacío si el dial está apagado. */
  equivByCard: ReadonlyMap<string, readonly EquivCard[]>;
}

/**
 * ÚNICA fuente de la oferta por línea (detalle, paste y listado: §DECKS-NOMBRE.8). Dos pasadas: (1) toda línea toma sus
 * piezas exactas; (2) las que faltan completan con alternas que NO estén ya tomadas por otra línea del mismo deck
 * (una pieza nunca se ofrece dos veces). Línea no casada ⇒ oferta vacía, sin alternas.
 */
export function computeLineOffers(lines: readonly OfferLine[], ctx: OfferContext): EquivalentOffer[] {
  const used = new Set<string>();
  const exacts: OfferUnit[][] = lines.map((l) => {
    const card = l.matchStatus === 'matched' ? l.matchedCard : null;
    if (!card) return [];
    const taken = (ctx.unitsByCard.get(card.id) ?? []).slice(0, Math.max(0, l.quantity));
    for (const u of taken) used.add(u.inventoryItemId);
    return [...taken];
  });
  return lines.map((l, i) => {
    const card = l.matchStatus === 'matched' ? l.matchedCard : null;
    const equivs = card ? (ctx.equivByCard.get(card.id) ?? []) : [];
    if (!card || equivs.length === 0 || exacts[i].length >= l.quantity) return { offered: exacts[i] };
    const free = new Map<string, readonly OfferUnit[]>();
    for (const c of equivs) free.set(c.id, (ctx.unitsByCard.get(c.id) ?? []).filter((u) => !used.has(u.inventoryItemId)));
    const res = buildEquivalentOffer(l.quantity, exacts[i], equivs, free);
    for (const u of res.offered) used.add(u.inventoryItemId);
    return res;
  });
}
