import { Prisma, PrismaClient } from '@prisma/client';
import { CARD_ORDER_BY_GLOBAL } from './card-order';

/**
 * card-search.ts — §BUSCADOR-CARTAS (docs/DECISIONES.md). UNA sola función de búsqueda de cartas por texto
 * para todos los buscadores (`searchAllCards`, `listCards`, bounties M2, sellado/graduado, supply, demand-match).
 * ⛔ Prohibido volver a escribir `contains` sobre `Card` fuera de este fichero (lo verifica card-search.spec.ts).
 *
 * Entiende (todas las palabras en Y, cualquier orden): número («078», «78/131»), código con prefijo
 * («SWSH132», «TG12», «GG05»), clave de set (`CardSet.ptcgoCode`: «PRE 078», «PRE-078», «pre78») y nombre
 * (sin acentos/símbolos); cada palabra puede además coincidir con el nombre de la colección (§BUSCADOR-COLECCION). Una sola palabra conserva la conducta anterior (nombre OR número contiene).
 * Sin regex ni comodines del usuario: las palabras quedan solo en [a-z0-9] y todo va parametrizado por Prisma.
 */

export const CARD_SEARCH_Q_MAX = 60;
export const CARD_SEARCH_MAX_WORDS = 6;
export const CARD_SEARCH_WORD_MAX = 24;
/** Tope de volcado: con `q` y sin `setId`, `page × pageSize` ≤ 1000. */
export const CARD_SEARCH_DEPTH_CAP = 1000;
export const CARD_SEARCH_IDENTITY_MAX = 200;
export const CARD_SEARCH_KEYS_TTL_MS = 10 * 60_000;

type SetKeyDb = { cardSet: Pick<PrismaClient['cardSet'], 'findMany'> };
type CardDb = SetKeyDb & { card: Pick<PrismaClient['card'], 'findMany' | 'count'> };

export interface CardSearchSetKeys {
  /** clave en minúsculas → ids de los sets que la comparten. */
  byKey: Map<string, string[]>;
  /** setId → printedTotal. */
  totals: Map<string, number | null>;
  /** setId → palabras de `CardSet.name` (`setNameWords`). */
  names: Map<string, string[]>;
}

let keysCache: { at: number; value: CardSearchSetKeys } | null = null;

/** Para pruebas / tras el sync de claves. */
export function clearCardSearchKeysCache(): void {
  keysCache = null;
}

export async function loadCardSearchSetKeys(db: SetKeyDb, now = Date.now()): Promise<CardSearchSetKeys> {
  if (keysCache && now - keysCache.at < CARD_SEARCH_KEYS_TTL_MS) return keysCache.value;
  // Todos los sets (cientos de filas): los totales impresos sirven también a los sets SIN clave («078/131»).
  const sets = await db.cardSet.findMany({ select: { id: true, name: true, ptcgoCode: true, printedTotal: true } });
  const byKey = new Map<string, string[]>();
  const totals = new Map<string, number | null>();
  const names = new Map<string, string[]>();
  for (const s of sets) {
    names.set(s.id, setNameWords(s.name ?? ''));
    totals.set(s.id, s.printedTotal ?? null);
    const k = (s.ptcgoCode ?? '').trim().toLowerCase();
    if (!/^[a-z0-9]{2,5}$/.test(k)) continue;
    byKey.set(k, [...(byKey.get(k) ?? []), s.id]);
  }
  // KEY-1: una clave que comparten dos o más sets es AMBIGUA ⇒ no se usa para buscar (el nombre y el número siguen valiendo).
  for (const [k, ids] of byKey) if (ids.length > 1) byKey.delete(k);
  const value = { byKey, totals, names };
  keysCache = { at: now, value };
  return value;
}

/** Pliega: sin acentos, minúsculas, δ→delta, ♀♂ fuera. */
export function foldCardText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[δΔ]/g, 'delta')
    .replace(/[♀♂]/g, '')
    .toLowerCase();
}

/** §BUSCADOR-COLECCION 2: palabras del nombre de una colección (sin apóstrofos, «&» ⇒ «and»). */
export function setNameWords(name: string): string[] {
  return foldCardText(name)
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** §BUSCADOR-COLECCION 4: además de las de ≤ 2 letras. Lista constante, no por set. */
const WEAK_SET_WORDS = new Set(['mega', 'set', 'the', 'and']);
const isWeakSetWord = (w: string): boolean => w.length <= 2 || WEAK_SET_WORDS.has(w);

/** §BUSCADOR-COLECCION 3: igual, o comienzo de ≥ 4 caracteres que no sean solo dígitos. */
const inSetName = (w: string, name: string[]): boolean => {
  const prefix = w.length >= 4 && !/^\d+$/.test(w);
  return name.some((n) => n === w || (prefix && n.startsWith(w)));
};

/** Sets cuya colección cumple la palabra `w` dentro de la consulta `words`. */
function collectionSetIds(w: string, words: string[], names: CardSearchSetKeys['names']): string[] {
  const ids: string[] = [];
  for (const [id, name] of names) {
    if (!inSetName(w, name)) continue;
    // Una palabra débil solo cuenta con otra NO débil de la misma colección, o con el nombre entero en `q`.
    if (isWeakSetWord(w) && !words.some((o) => !isWeakSetWord(o) && inSetName(o, name)) && !name.every((n) => words.includes(n))) continue;
    ids.push(id);
  }
  return ids;
}

export interface ParsedCardQuery {
  /** Palabras plegadas (≤ 6, ≤ 24 caracteres), sin las de 1 letra. */
  words: string[];
  /** Total impreso pedido («078/131» ⇒ 131), si lo hubo. */
  total: number | null;
  /** `q` tenía contenido pero ninguna palabra útil («%%%»). */
  noUsableWords: boolean;
}

export function parseCardQuery(raw: string | undefined | null): ParsedCardQuery | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  let text = foldCardText(trimmed.slice(0, CARD_SEARCH_Q_MAX));
  let total: number | null = null;
  // «TG12/TG30», «GG05/GG70»: código con prefijo + total de la galería ⇒ solo el código (el total de galería no es el del set).
  text = text.replace(/([a-z]{1,5})(\d{1,3})\s*\/\s*(?:[a-z]{1,5})?\d{1,3}(?!\d)/, (_m, l: string, n: string) => ` ${l}${n} `);
  text = text.replace(/(\d{1,3})\s*\/\s*(\d{1,3})(?!\d)/, (_m, n: string, t: string) => {
    total = parseInt(t, 10);
    return ` ${n} `;
  });
  const all = text
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.slice(0, CARD_SEARCH_WORD_MAX));
  const words = all.filter((w) => !/^[a-z]$/.test(w)).slice(0, CARD_SEARCH_MAX_WORDS);
  if (words.length === 0 && all.length > 0) {
    // Solo palabras de 1 letra («a»): se trata como una sola palabra (conducta de hoy).
    return { words: [all[0]], total, noUsableWords: false };
  }
  return { words, total, noUsableWords: words.length === 0 };
}

const stripZeros = (d: string): string => d.replace(/^0+(?=\d)/, '');

function nameVariants(w: string): string[] {
  const v = new Set<string>([w]);
  if (w.includes('e')) v.add(w.replace(/e/g, 'é'));
  if (w.includes('delta')) v.add(w.replace(/delta/g, 'δ'));
  return [...v];
}

const nameCond = (w: string): Prisma.CardWhereInput => ({
  OR: nameVariants(w).map((x) => ({ name: { contains: x, mode: 'insensitive' as const } })),
});

const numberEq = (n: string): Prisma.CardWhereInput => ({ number: { equals: n, mode: 'insensitive' } });

function numberVariants(letters: string, digits: string): string[] {
  const s = stripZeros(digits);
  return [...new Set([letters + digits, letters + s, letters + s.padStart(2, '0'), letters + s.padStart(3, '0')])];
}

export interface CardSearchPlan {
  /** Filtro completo (todas las palabras). */
  where: Prisma.CardWhereInput;
  /** Niveles de identidad en orden (solo se usan sin `setId`); vacío ⇒ no hay nivel 1. */
  identityTiers: Prisma.CardWhereInput[];
  /** `q` sin ninguna palabra útil ⇒ no coincide nada. */
  matchesNothing: boolean;
  /** El filtro nuevo equivale EXACTAMENTE al de production (una palabra sin acentos/clave): una sola consulta. */
  sameAsLegacy?: boolean;
  /** Alguna palabra coincidió con el nombre de alguna colección. */
  usesCollection?: boolean;
}

/** Puro (recibe las claves ya cargadas): arma `where` e identidad. */
export function buildCardSearchPlan(
  raw: string | undefined | null,
  keys: CardSearchSetKeys,
  opts: { allowFolio?: boolean } = {},
): CardSearchPlan | null {
  const parsed = parseCardQuery(raw);
  if (!parsed) return null;
  // Folio de pieza («INV-001306»): devuelve la carta de ESA pieza (o nada), no busca por nombre.
  // BUSC-1: SOLO en buscadores del panel (`allowFolio`); en los públicos «INV-…» es texto.
  const folio = opts.allowFolio ? /^\s*(inv)-(\d{1,12})\s*$/i.exec(raw ?? '') : null;
  if (folio) {
    const where: Prisma.CardWhereInput = { inventoryItems: { some: { folio: { equals: `INV-${folio[2]}`, mode: 'insensitive' } } } };
    return { where, identityTiers: [], matchesNothing: false };
  }
  if (parsed.noUsableWords) return { where: { id: { in: [] } }, identityTiers: [], matchesNothing: true };
  const { words, total } = parsed;
  const keyIds = (k: string): string[] => keys.byKey.get(k) ?? [];
  const single = words.length === 1;

  const soft: Prisma.CardWhereInput[] = [];
  const strict: Prisma.CardWhereInput[] = [];
  let hasIdentityWord = false;
  let usesCollection = false;

  const wordConds = (w: string): { soft: Prisma.CardWhereInput; strict: Prisma.CardWhereInput; identity: boolean } | null => {
    const isNum = /^\d{1,3}$/.test(w);
    const code = /^([a-z]{1,5})(\d{1,3})$/.exec(w);
    const keyMatch = keyIds(w);
    // §BUSCADOR-COLECCION: suma por nombre de colección; no da identidad ni la quita.
    const setIds = collectionSetIds(w, words, keys.names);
    const bySet: Prisma.CardWhereInput[] = setIds.length > 0 ? [{ setId: { in: setIds } }] : [];
    if (setIds.length > 0) usesCollection = true;
    const orSet = (c: Prisma.CardWhereInput): Prisma.CardWhereInput => (bySet.length > 0 ? { OR: [c, ...bySet] } : c);
    if (isNum) {
      const s0 = stripZeros(w);
      if (single) {
        // Una sola palabra = hoy (nombre OR número contiene), sin ceros a la izquierda.
        const sc: Prisma.CardWhereInput = { OR: [{ name: { contains: s0, mode: 'insensitive' } }, { number: { contains: s0, mode: 'insensitive' } }] };
        const identity = s0 !== w || total !== null;
        return { soft: orSet(sc), strict: identity ? { OR: [numberEq(s0), numberEq(w)] } : sc, identity };
      }
      const c: Prisma.CardWhereInput = { OR: [numberEq(s0), ...(w !== s0 ? [numberEq(w)] : [])] };
      return { soft: orSet(c), strict: orSet(c), identity: true };
    }
    const alts: Prisma.CardWhereInput[] = [];
    const altsStrict: Prisma.CardWhereInput[] = [];
    let identity = false;
    if (code) {
      const [, letters, digits] = code;
      const codeConds: Prisma.CardWhereInput[] = numberVariants(letters, digits).map(numberEq);
      if (keyIds(letters).length > 0) {
        codeConds.push({ AND: [{ setId: { in: keyIds(letters) } }, numberEq(stripZeros(digits))] });
      }
      alts.push(...codeConds);
      altsStrict.push(...codeConds);
      identity = true;
    }
    if (keyMatch.length > 0) {
      alts.push({ setId: { in: keyMatch } });
      altsStrict.push({ setId: { in: keyMatch } });
      if (!single) identity = true;
    }
    if (single) {
      alts.push(nameCond(w), { number: { contains: w, mode: 'insensitive' } });
      // Identidad de una sola palabra: solo código exacto (no clave sola ni nombre).
      return { soft: { OR: [...alts, ...bySet] }, strict: code ? { OR: altsStrict } : { OR: alts }, identity: !!code };
    }
    alts.push(nameCond(w), ...bySet);
    const strictAlts = altsStrict.length > 0 ? altsStrict : [nameCond(w)];
    const strictBase: Prisma.CardWhereInput = altsStrict.length > 0 ? { OR: altsStrict } : nameCond(w);
    return { soft: alts.length === 1 ? alts[0] : { OR: alts }, strict: bySet.length > 0 ? { OR: [...strictAlts, ...bySet] } : strictBase, identity };
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const nxt = words[i + 1];
    if (!single && /^[a-z]{1,5}$/.test(w) && nxt && /^\d{1,3}$/.test(nxt)) {
      // «swsh 132», «pre 078»: letras + número adyacentes ⇒ también valen como código unido («swsh132»).
      const joined = wordConds(w + nxt);
      const a1 = wordConds(w);
      const a2 = wordConds(nxt);
      if (joined && a1 && a2) {
        soft.push({ OR: [joined.soft, { AND: [a1.soft, a2.soft] }] });
        strict.push({ OR: [joined.strict, { AND: [a1.strict, a2.strict] }] });
        hasIdentityWord = true;
        i += 1;
        continue;
      }
    }
    const c = wordConds(w);
    if (!c) continue;
    soft.push(c.soft);
    strict.push(c.strict);
    if (c.identity) hasIdentityWord = true;
  }

  const where: Prisma.CardWhereInput = soft.length === 1 ? soft[0] : { AND: soft };
  const tiers: Prisma.CardWhereInput[] = [];
  if (hasIdentityWord && strict.length > 0) {
    const identity: Prisma.CardWhereInput = strict.length === 1 ? strict[0] : { AND: strict };
    if (total !== null) {
      const sets = [...keys.totals.entries()].filter(([, t]) => t === total).map(([id]) => id);
      if (sets.length > 0) tiers.push({ AND: [identity, { setId: { in: sets } }] });
    }
    tiers.push(identity);
  }
  const w0 = words[0];
  const sameAsLegacy =
    single &&
    (raw ?? '').trim().toLowerCase() === w0 &&
    !w0.includes('e') &&
    !w0.includes('delta') &&
    keyIds(w0).length === 0 &&
    !usesCollection &&
    !/^[a-z]{1,5}\d{1,3}$/.test(w0) &&
    (!/^\d{1,3}$/.test(w0) || stripZeros(w0) === w0) &&
    total === null;
  return { where, identityTiers: tiers, matchesNothing: false, sameAsLegacy, usesCollection };
}

/** «Lo que production encontraba»: `contains` del texto completo (sin plegar) en nombre (y número). */
export function legacyCardWhere(raw: string, fields: 'name' | 'name_number'): Prisma.CardWhereInput {
  const q = raw.slice(0, CARD_SEARCH_Q_MAX);
  // `contains` de Prisma NO escapa `%`/`_`/`\\`: con ellos la búsqueda coincidiría con todo (comodines) ⇒ ese bloque no aplica.
  if (/[%_\\]/.test(q)) return { id: { in: [] } };
  return fields === 'name'
    ? { name: { contains: q, mode: 'insensitive' } }
    : { OR: [{ name: { contains: q, mode: 'insensitive' } }, { number: { contains: q, mode: 'insensitive' } }] };
}

/**
 * Solo el filtro (para buscadores que ya tienen su propio orden/paginación). `null` ⇒ sin `q`.
 * Regla general: lo que production encontraba SE SIGUE encontrando (unión con `legacyCardWhere`); la búsqueda nueva suma.
 */
export async function buildCardSearchWhere(
  db: SetKeyDb,
  q: string | undefined | null,
  opts: { allowFolio?: boolean; legacy?: 'name' | 'name_number' } = {},
): Promise<Prisma.CardWhereInput | null> {
  if (!parseCardQuery(q)) return null;
  const keys = await loadCardSearchSetKeys(db);
  const plan = buildCardSearchPlan(q, keys, { allowFolio: opts.allowFolio });
  if (!plan) return null;
  return { OR: [legacyCardWhere(q as string, opts.legacy ?? 'name_number'), plan.where] };
}

/**
 * Página de cartas con el orden de §2: con `setId` el orden dado tal cual; sin `setId` y con identidad,
 * nivel 1 (≤ 200 ids, orden global) y después el resto, todo ANTES de paginar. `total` = count del conjunto.
 */
export async function searchCardsPage<I extends Prisma.CardInclude>(
  db: CardDb,
  params: {
    q?: string | null;
    baseWhere?: Prisma.CardWhereInput;
    hasSetId: boolean;
    orderBy: Prisma.CardOrderByWithRelationInput[];
    page: number;
    pageSize: number;
    include: I;
    allowFolio?: boolean;
  },
) {
  type Row = Prisma.CardGetPayload<{ include: I }>;
  const base = params.baseWhere ?? {};
  const skip = (params.page - 1) * params.pageSize;
  const take = params.pageSize;
  const keys = parseCardQuery(params.q) ? await loadCardSearchSetKeys(db) : null;
  const plan = keys ? buildCardSearchPlan(params.q, keys, { allowFolio: params.allowFolio }) : null;
  if (!plan || plan.sameAsLegacy) {
    const w: Prisma.CardWhereInput = plan ? { AND: [base, legacyCardWhere(params.q as string, 'name_number')] } : base;
    // Tope de volcado (fila 31): con `q` y sin `setId`, `page × pageSize` ≤ 1000 SIEMPRE (también en este atajo).
    const capped = !!plan && !params.hasSetId && skip + take > CARD_SEARCH_DEPTH_CAP;
    const [rows, total] = await Promise.all([
      capped ? Promise.resolve([]) : db.card.findMany({ where: w, include: params.include, orderBy: params.orderBy, skip, take }),
      db.card.count({ where: w }),
    ]);
    return { rows: rows as Row[], total };
  }

  // Bloques, en este orden (ANTES de paginar): (0) lo que production encontraba (`contains` del texto completo), en su orden
  // normativo; (1) coincidencia de identidad nueva (clave+número, código…; ≤ 200 ids; solo sin `setId`); (2) el resto.
  // §BUSCADOR-COLECCION (BCOL-9): si alguna palabra casa con una colección, (1) y (2) salen primero SIN colecciones y
  // después se repiten con lo que solo entra por colección.
  const legacy = legacyCardWhere(params.q as string, 'name_number');
  const where: Prisma.CardWhereInput = { AND: [base, { OR: [legacy, plan.where] }] };
  const legacyWhere: Prisma.CardWhereInput = { AND: [base, legacy] };
  const noCollection = plan.usesCollection
    ? buildCardSearchPlan(params.q, { ...(keys as CardSearchSetKeys), names: new Map() }, { allowFolio: params.allowFolio })
    : null;
  const passes: { plan: CardSearchPlan; not: Prisma.CardWhereInput[] }[] = noCollection
    ? [
        { plan: noCollection, not: [{ NOT: legacy }] },
        { plan, not: [{ NOT: legacy }, { NOT: noCollection.where }] },
      ]
    : [{ plan, not: [{ NOT: legacy }] }];

  const identityIds = async (): Promise<string[][]> => {
    const byPass: string[][] = passes.map(() => []);
    if (params.hasSetId) return byPass;
    let found = 0;
    for (const [i, pass] of passes.entries()) {
      const ids = byPass[i];
      for (const tier of pass.plan.identityTiers) {
        if (found >= CARD_SEARCH_IDENTITY_MAX) break;
        const got = await db.card.findMany({
          where: { AND: [base, pass.plan.where, tier, ...pass.not, ...(ids.length ? [{ id: { notIn: ids } }] : [])] },
          select: { id: true },
          orderBy: CARD_ORDER_BY_GLOBAL,
          take: CARD_SEARCH_IDENTITY_MAX - found,
        });
        ids.push(...got.map((g) => g.id));
        found += got.length;
      }
    }
    return byPass;
  };
  // Tope de volcado: pasado `page × pageSize` > 1000 solo se cuenta (ni siquiera se consulta la página).
  if (!params.hasSetId && skip + take > CARD_SEARCH_DEPTH_CAP) return { rows: [] as Row[], total: await db.card.count({ where }) };
  // `count` y búsquedas en paralelo (I-4).
  const [total, n0, idsByPass, n1] = await Promise.all([
    db.card.count({ where }),
    db.card.count({ where: legacyWhere }),
    identityIds(),
    noCollection ? db.card.count({ where: { AND: [base, noCollection.where, ...passes[0].not] } }) : Promise.resolve(0),
  ]);

  let rows: Row[] = [];
  let remaining = take;
  const from0 = Math.min(Math.max(n0 - skip, 0), take);
  if (from0 > 0) {
    rows = (await db.card.findMany({ where: legacyWhere, include: params.include, orderBy: params.orderBy, skip, take: from0 })) as Row[];
    remaining -= rows.length;
  }
  let offset = Math.max(0, skip - n0);
  for (const [i, pass] of passes.entries()) {
    const ids = idsByPass[i];
    if (remaining > 0 && offset < ids.length) {
      const head = ids.slice(offset, offset + remaining);
      const found = (await db.card.findMany({ where: { id: { in: head } }, include: params.include })) as Row[];
      const byId = new Map(found.map((r) => [r.id, r]));
      const got = head.map((id) => byId.get(id)).filter((r): r is Row => !!r);
      rows = rows.concat(got);
      remaining -= got.length;
    }
    if (remaining > 0) {
      const rest = (await db.card.findMany({
        where: { AND: [base, pass.plan.where, ...pass.not, ...(ids.length ? [{ id: { notIn: ids } }] : [])] },
        include: params.include,
        orderBy: params.orderBy,
        skip: Math.max(0, offset - ids.length),
        take: remaining,
      })) as Row[];
      rows = rows.concat(rest);
      remaining -= rest.length;
    }
    // Solo hay una pasada siguiente tras la de sin-colecciones, que tiene `n1` cartas.
    offset = Math.max(0, offset - n1);
  }
  return { rows, total };
}
