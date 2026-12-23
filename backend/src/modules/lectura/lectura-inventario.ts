/**
 * lectura-inventario.ts — 🔒💰 §LECTURA-2 lote A (API_CONTRACT_LECTURA_2 §2-§5): la parte PURA de `inventario`. Qué pieza
 * cuenta, cómo se agrupa, filtra, ordena y pagina, y cómo se suma. ⛔ No calcula precios ni valores: los recibe ya resueltos
 * por las puertas únicas (`salesFor`, `valuePieces`, renglón del pedido). Cero datos personales: ni ids de pieza/pedido/cliente,
 * ni folio, certificado o ubicación salen de aquí. Dinero en centavos enteros; `null` = no se sabe (⛔ nunca un 0 inventado).
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { CardLanguage, Finish, InventoryStatus, OwnershipStatus, OwnerType, Prisma, ProductType } from '@prisma/client';
import { toMexicoCityDateKey } from '../../common/business-days';
import { BusinessException } from '../../common/business.exception';
import { parseEnumFilter } from '../../common/enum-filter';
import { versionInternalLineOf } from '../../common/card-version';
import { tcgFold } from '../../common/card-fuzzy';
import { pieceDisplayIdentityOf } from '../../common/piece-display-identity';
import { daysBetween } from '../sales-analytics/sales-period';

export const INVENTARIO_TIPOS = ['todo', 'cartas', 'sellado'] as const;
export const INVENTARIO_ORDENES = ['dias', 'disponibles', 'costo', 'nombre'] as const;
export type InventarioOrden = (typeof INVENTARIO_ORDENES)[number];
export const INVENTARIO_SIN_COSTO = ['true', 'false'] as const;
export const INVENTARIO_TEXTO_MAX = 80;
export const INVENTARIO_CURSOR_MAX = 500;
export const INVENTARIO_LIMIT_DEFAULT = 50;
export const INVENTARIO_LIMIT_MAX = 100;
/** §6: precio y mercado se piden en lotes de a lo más estas piezas. */
export const INVENTARIO_BATCH = 500;
const NOMBRE_CURSOR_CHARS = 60;
/** Tope del nombre YA escapado como JSON dentro del cursor: con él, ningún nombre lleva el cursor más allá de `INVENTARIO_CURSOR_MAX`. */
const NOMBRE_CURSOR_BYTES = 200;

// ── Universo (§2) ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type Bucket = 'disponible' | 'apartada';

/** La ÚNICA definición del universo. Lo de un cliente NO es inventario, salvo la compra a bóveda aún SIN pagar. */
export function bucketOf(p: { ownerType: OwnerType; status: InventoryStatus; ownershipStatus: OwnershipStatus | null }): Bucket | null {
  if (p.ownerType === 'platform' && (p.status === 'in_stock' || p.status === 'listed')) return 'disponible';
  if (p.status === 'reserved' && (p.ownerType === 'platform' || (p.ownerType === 'customer' && p.ownershipStatus === 'pending'))) return 'apartada';
  return null;
}

/** El mismo universo como `where` (se lee SOLO por los tres estados: índice `status`, nunca el histórico vendido). */
export const INVENTARIO_WHERE: Prisma.InventoryItemWhereInput = {
  status: { in: ['in_stock', 'listed', 'reserved'] },
  OR: [{ ownerType: 'platform' }, { ownerType: 'customer', ownershipStatus: 'pending', status: 'reserved' }],
};

/** Lectura LIGERA para agrupar, filtrar y ordenar. ⛔ Ni folio, certificado, ubicación ni dueño. */
export const LIGHT_SELECT = {
  id: true,
  cardId: true,
  productType: true,
  finish: true,
  rawCondition: true,
  gradingCompany: true,
  gradeValue: true,
  language: true,
  cardProductId: true,
  sealedProductId: true,
  tcgplayerProductId: true,
  sealedProductName: true,
  sealedCondition: true,
  status: true,
  ownerType: true,
  ownershipStatus: true,
  acquisitionCostCents: true,
  acquisitionCostIvaCents: true,
  costExplicit: true,
  createdAt: true,
  reservedByOrderId: true,
  card: { select: { name: true, number: true, set: { select: { name: true } } } },
  sealedProduct: { select: { name: true, set: { select: { name: true } } } },
  cardProduct: { select: { kind: true, name: true, stampType: true, stampLabel: true, pattern: true, patternLabel: true } },
} as const satisfies Prisma.InventoryItemSelect;

export type LightPiece = Prisma.InventoryItemGetPayload<{ select: typeof LIGHT_SELECT }>;

// ── Entrada (§4) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface InventarioRawQuery {
  tipo?: string;
  texto?: string;
  sinCosto?: string;
  diasMin?: string;
  disponiblesMax?: string;
  orden?: string;
  limit?: string;
  cursor?: string;
}

export interface InventarioQuery {
  tipo: (typeof INVENTARIO_TIPOS)[number];
  texto: string | null;
  sinCosto: boolean;
  diasMin: number | null;
  disponiblesMax: number | null;
  orden: InventarioOrden;
  limit: number;
  cursor: string | null;
}

export const bad = (field: string, message: string) => BusinessException.badRequest('VALIDATION_ERROR', message, { field });
export const blank = (v: unknown): boolean => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

export function intParam(field: string, raw: unknown, min: number, max: number): number | null {
  if (blank(raw)) return null;
  const s = typeof raw === 'string' ? raw.trim() : '';
  const n = /^\d{1,6}$/.test(s) ? Number(s) : NaN;
  if (!(n >= min && n <= max)) throw bad(field, `${field} must be an integer between ${min} and ${max}`);
  return n;
}

/** `texto` (§4): recortado, ≤ 80 caracteres; en blanco ⇒ sin filtro. */
export function parseTexto(raw: unknown): string | null {
  if (blank(raw)) return null;
  if (typeof raw !== 'string' || [...raw].length > INVENTARIO_TEXTO_MAX) throw bad('texto', `texto must be at most ${INVENTARIO_TEXTO_MAX} characters`);
  return raw.trim();
}

/** UN solo punto de validación para REST y MCP. ⛔ Los mensajes nunca repiten lo que escribió el usuario en `texto`/`cursor`. */
export function parseInventarioQuery(q: InventarioRawQuery): InventarioQuery {
  const tipo = parseEnumFilter('tipo', q.tipo, INVENTARIO_TIPOS) ?? 'todo';
  const orden = parseEnumFilter('orden', q.orden, INVENTARIO_ORDENES) ?? 'dias';
  const texto = parseTexto(q.texto);
  const sinCosto = parseEnumFilter('sinCosto', q.sinCosto, INVENTARIO_SIN_COSTO) === 'true';
  let cursor: string | null = null;
  if (!blank(q.cursor)) {
    if (typeof q.cursor !== 'string' || q.cursor.length > INVENTARIO_CURSOR_MAX) throw bad('cursor', 'invalid cursor');
    cursor = q.cursor;
  }
  return {
    tipo,
    texto,
    sinCosto,
    diasMin: intParam('diasMin', q.diasMin, 0, 3650),
    disponiblesMax: intParam('disponiblesMax', q.disponiblesMax, 0, 10000),
    orden,
    limit: intParam('limit', q.limit, 1, INVENTARIO_LIMIT_MAX) ?? INVENTARIO_LIMIT_DEFAULT,
    cursor,
  };
}

// ── Grano (§3) ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * §3: el `cardProductId` distingue versión solo si es liga, patrón, promo o Deck Exclusive; otro (set base, «other», alterno sin
 * patrón) es la MISMA carta que sin él. `version` es legible y nunca un código.
 */
function versionOf(p: IdentityPiece): { productId: number | null; label: string | null } {
  const c = p.cardProduct;
  if (c != null) {
    const productId = p.cardProductId;
    if (c.kind === 'stamped') return { productId, label: versionInternalLineOf({ language: 'en', stampType: c.stampType, stampLabel: c.stampLabel })!.replace(/^EN · /, '') };
    if (c.kind === 'variant' && c.pattern != null) return { productId, label: c.patternLabel ?? c.name };
    if (c.kind === 'promo') return { productId, label: `Promo · ${c.name}` };
    if (c.kind === 'deck_exclusive') return { productId, label: `Deck Exclusive · ${c.name}` };
  }
  return { productId: null, label: null };
}

export function groupKeyOf(p: LightPiece): string {
  if (p.productType === 'sealed') {
    const product = p.sealedProductId != null ? `p:${p.sealedProductId}` : p.tcgplayerProductId != null ? `t:${p.tcgplayerProductId}` : JSON.stringify(['n', p.cardId, p.sealedProductName]);
    return JSON.stringify(['sealed', product, p.sealedCondition, p.language]);
  }
  if (p.productType === 'graded') return JSON.stringify(['graded', p.cardId, p.finish, p.gradingCompany, p.gradeValue, p.language, versionOf(p).productId]);
  return JSON.stringify(['raw', p.cardId, p.finish, p.rawCondition, p.language, versionOf(p).productId]);
}

/** «Sin costo» (§5): `NULL`, o `0` que nadie confirmó. Un regalo (`0` con `costExplicit`) es costo conocido 0. */
export function hasKnownCost(p: { acquisitionCostCents: number | null; costExplicit: boolean }): boolean {
  return p.acquisitionCostCents != null && !(p.acquisitionCostCents === 0 && !p.costExplicit);
}

export interface CostBlock {
  totalCents: number | null;
  netoCents: number | null;
  minCents: number | null;
  maxCents: number | null;
  promedioCents: number | null;
  piezasSinCosto: number;
}

export function costBlockOf(pieces: readonly LightPiece[]): CostBlock {
  let n = 0;
  let total = 0;
  let neto = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const p of pieces) {
    if (!hasKnownCost(p)) continue;
    const c = p.acquisitionCostCents!;
    n += 1;
    total += c;
    neto += c - p.acquisitionCostIvaCents;
    min = Math.min(min, c);
    max = Math.max(max, c);
  }
  const piezasSinCosto = pieces.length - n;
  if (n === 0) return { totalCents: null, netoCents: null, minCents: null, maxCents: null, promedioCents: null, piezasSinCosto };
  // Promedio entero, mitad hacia arriba, sin coma flotante intermedia.
  return { totalCents: total, netoCents: neto, minCents: min, maxCents: max, promedioCents: Math.floor((2 * total + n) / (2 * n)), piezasSinCosto };
}

export interface Group {
  /** Huella de la clave del grupo: desempate del orden y del cursor (no revela ids). */
  keyHash: string;
  /** Piezas de la más vieja a la más nueva. */
  pieces: LightPiece[];
  nombre: string;
  numero: string | null;
  set: string;
  version: string | null;
  disponibles: number;
  disponiblesPublicadas: number;
  apartadas: number;
  apartadasPorPagarBoveda: number;
  costo: CostBlock;
  dias: { max: number; min: number; altaMasAntigua: string; altaMasReciente: string };
}

export const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 32);

/** Lo que define la identidad de un artículo (una pieza entera, o lo que sabe de él una cola o un SKU: `alertas`). */
export type IdentityPiece = Pick<
  LightPiece,
  'productType' | 'cardId' | 'card' | 'sealedProduct' | 'sealedProductName' | 'finish' | 'rawCondition' | 'sealedCondition' | 'gradingCompany' | 'gradeValue' | 'language' | 'cardProductId' | 'cardProduct'
>;

/** §5 identidad de un artículo (la de la fila de `inventario` y de `ventas_detalle`), tomada de su pieza representante. */
export function articleIdentityOf(rep: IdentityPiece) {
  const tipo: ProductType = rep.productType;
  const sealed = tipo === 'sealed';
  return {
    tipo,
    cardId: sealed ? null : rep.cardId,
    nombre: pieceDisplayIdentityOf(rep).name,
    numero: sealed ? null : rep.card.number,
    set: (sealed ? rep.sealedProduct?.set.name : undefined) ?? rep.card.set.name,
    acabado: sealed ? null : (rep.finish as Finish),
    condicion: tipo === 'raw' ? rep.rawCondition : sealed ? rep.sealedCondition : null,
    gradeadora: tipo === 'graded' ? rep.gradingCompany : null,
    grado: tipo === 'graded' ? rep.gradeValue : null,
    idioma: rep.language as CardLanguage,
    version: sealed ? null : versionOf(rep).label,
  };
}

export function buildGroups(pieces: readonly LightPiece[], today: string): Group[] {
  const byKey = new Map<string, LightPiece[]>();
  for (const p of pieces) {
    if (bucketOf(p) == null) continue;
    const k = groupKeyOf(p);
    const arr = byKey.get(k);
    if (arr) arr.push(p);
    else byKey.set(k, [p]);
  }
  const out: Group[] = [];
  for (const [key, list] of byKey) {
    list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
    const rep = list[0];
    const identity = articleIdentityOf(rep);
    const altaMasAntigua = toMexicoCityDateKey(rep.createdAt);
    const altaMasReciente = toMexicoCityDateKey(list[list.length - 1].createdAt);
    const age = (ymd: string) => Math.max(0, daysBetween(ymd, today));
    let disponibles = 0;
    let publicadas = 0;
    let apartadas = 0;
    let porPagar = 0;
    for (const p of list) {
      if (bucketOf(p) === 'disponible') {
        disponibles += 1;
        if (p.status === 'listed') publicadas += 1;
      } else {
        apartadas += 1;
        if (p.ownerType === 'customer') porPagar += 1;
      }
    }
    out.push({
      keyHash: sha(key),
      pieces: list,
      nombre: identity.nombre,
      numero: identity.numero,
      set: identity.set,
      version: identity.version,
      disponibles,
      disponiblesPublicadas: publicadas,
      apartadas,
      apartadasPorPagarBoveda: porPagar,
      costo: costBlockOf(list),
      dias: { max: age(altaMasAntigua), min: age(altaMasReciente), altaMasAntigua, altaMasReciente },
    });
  }
  return out;
}

const fold = (s: string) => s.normalize('NFC').toLocaleLowerCase('es');

/** `tipo` y `texto` de una fila (`needle` = `texto` ya plegado con `tcgFold`). La comparten `inventario` y `ventas_detalle`. */
export function matchesTipoTexto(
  r: { tipo: ProductType; nombre: string; set: string; numero: string | null },
  tipo: (typeof INVENTARIO_TIPOS)[number],
  needle: string | null,
): boolean {
  if (tipo === 'cartas' && r.tipo === 'sealed') return false;
  if (tipo === 'sellado' && r.tipo !== 'sealed') return false;
  // `contiene` en memoria: ni SQL ni expresión regular, así que no hay comodines que escapar.
  return needle == null || tcgFold(r.nombre).includes(needle) || tcgFold(r.set).includes(needle) || (r.numero != null && tcgFold(r.numero).includes(needle));
}

export function filterGroups(groups: readonly Group[], q: InventarioQuery): Group[] {
  // `texto` ignora mayúsculas y acentos (`tcgFold`, la misma del buscador); el orden por nombre no cambia.
  const needle = q.texto == null ? null : tcgFold(q.texto);
  return groups.filter((g) => {
    if (!matchesTipoTexto({ tipo: g.pieces[0].productType, nombre: g.nombre, set: g.set, numero: g.numero }, q.tipo, needle)) return false;
    if (q.sinCosto && g.costo.piezasSinCosto < 1) return false;
    if (q.diasMin != null && g.dias.max < q.diasMin) return false;
    if (q.disponiblesMax != null && g.disponibles > q.disponiblesMax) return false;
    return true;
  });
}

// ── Orden y cursor por llave (§4) ────────────────────────────────────────────────────────────────────────────────────────────

export type SortValue = string | number | null;
export interface SortPos {
  s: SortValue;
  k: string;
}

/** El nombre que ordena y viaja en el cursor: acotado en caracteres Y en bytes ya escapados (`\u0001` ocupa 6). */
function cursorName(nombre: string): string {
  let out = '';
  let bytes = 0;
  for (const ch of [...fold(nombre)].slice(0, NOMBRE_CURSOR_CHARS)) {
    bytes += Buffer.byteLength(JSON.stringify(ch), 'utf8') - 2;
    if (bytes > NOMBRE_CURSOR_BYTES) break;
    out += ch;
  }
  return out;
}

export function sortPosOf(g: Group, orden: InventarioOrden): SortPos {
  const s: SortValue =
    orden === 'dias' ? g.dias.altaMasAntigua : orden === 'disponibles' ? g.disponibles : orden === 'costo' ? g.costo.totalCents : cursorName(g.nombre);
  return { s, k: g.keyHash };
}

const collator = new Intl.Collator('es');

export function compareSortPos(a: SortPos, b: SortPos, orden: InventarioOrden): number {
  let d = 0;
  if (orden === 'dias') d = a.s === b.s ? 0 : (a.s as string) < (b.s as string) ? -1 : 1; // más viejo primero
  else if (orden === 'disponibles') d = (a.s as number) - (b.s as number);
  else if (orden === 'costo') {
    // mayor primero, `null` al final
    if (a.s !== b.s) d = a.s == null ? 1 : b.s == null ? -1 : (b.s as number) - (a.s as number);
  } else d = collator.compare(a.s as string, b.s as string);
  return d !== 0 ? d : a.k === b.k ? 0 : a.k < b.k ? -1 : 1;
}

/** Huella de los filtros: un cursor de otra consulta no vale. (`limit` sí puede cambiar entre páginas.) */
export function filterHashOf(q: InventarioQuery): string {
  return sha(JSON.stringify([q.tipo, q.texto, q.sinCosto, q.diasMin, q.disponiblesMax]));
}

const sign = (key: Buffer, payload: string) => createHmac('sha256', key).update(payload).digest('base64url');

export function encodeCursor(key: Buffer, q: InventarioQuery, pos: SortPos): string {
  const payload = Buffer.from(JSON.stringify({ o: q.orden, f: filterHashOf(q), s: pos.s, k: pos.k }), 'utf8').toString('base64url');
  return `${payload}.${sign(key, payload)}`;
}

/** Alterado, de otro orden o de otros filtros ⇒ 400. El cursor solo dice DESDE DÓNDE seguir: nunca qué leer ni qué devolver. */
export function decodeCursor(key: Buffer, q: InventarioQuery, cursor: string): SortPos {
  const fail = () => bad('cursor', 'invalid cursor');
  const parts = cursor.split('.');
  if (parts.length !== 2) throw fail();
  const given = Buffer.from(parts[1]);
  const expected = Buffer.from(sign(key, parts[0]));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw fail();
  const c = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { o: string; f: string; s: SortValue; k: string };
  if (c.o !== q.orden || c.f !== filterHashOf(q)) throw fail();
  return { s: c.s, k: c.k };
}

// ── Salida (§5) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Lo resuelto por pieza por las puertas únicas. */
export interface PieceFacts {
  /** Solo disponibles: la decisión de `salesFor`. `undefined` cuenta como pendiente. */
  sale?: { kind: 'priced'; decision: { unitPriceCents: number; listPriceCents: number } } | { kind: 'pending' } | { kind: 'held' };
  /** Solo apartadas: `OrderItem.unitPriceCents` del pedido que la aparta; `undefined` = sin renglón. */
  committedCents?: number;
  /** Valor de `valuePieces`; `null` = sin referencia. */
  market: { cents: number; fecha: string | null } | null;
}

export type Facts = ReadonlyMap<string, PieceFacts>;

/** Σ con «no se sabe»: sin piezas ⇒ 0 (es un hecho); con piezas y ninguna conocida ⇒ `null`. */
const sumKnown = (values: readonly (number | null)[]): number | null => {
  if (values.length === 0) return 0;
  const known = values.filter((v): v is number => v != null);
  return known.length === 0 ? null : known.reduce((a, b) => a + b, 0);
};
const minOf = (v: number[]) => (v.length ? v.reduce((a, b) => Math.min(a, b)) : null);
const maxOf = (v: number[]) => (v.length ? v.reduce((a, b) => Math.max(a, b)) : null);

export function ventaBlockOf(g: Group, facts: Facts) {
  const display: number[] = [];
  const list: number[] = [];
  const disponibles: (number | null)[] = [];
  const apartadas: (number | null)[] = [];
  let pendientes = 0;
  let frenadas = 0;
  for (const p of g.pieces) {
    const f = facts.get(p.id);
    if (bucketOf(p) === 'disponible') {
      const s = f?.sale;
      if (s?.kind === 'priced') {
        display.push(s.decision.unitPriceCents);
        list.push(s.decision.listPriceCents);
        disponibles.push(s.decision.unitPriceCents);
      } else {
        if (s?.kind === 'held') frenadas += 1;
        else pendientes += 1;
        disponibles.push(null);
      }
    } else {
      if (f?.committedCents == null) pendientes += 1;
      apartadas.push(f?.committedCents ?? null);
    }
  }
  return {
    minCents: minOf(display),
    maxCents: maxOf(display),
    precioListaMinCents: minOf(list),
    precioListaMaxCents: maxOf(list),
    disponibleCents: sumKnown(disponibles),
    apartadoCents: sumKnown(apartadas),
    piezasPrecioPendiente: pendientes,
    piezasFrenadas: frenadas,
  };
}

/**
 * §5 `mercado`: `totalCents` = Σ de las piezas CON referencia (Σ filas = `totales`); `cents` = unitario solo si todas ellas
 * coinciden; `fecha` = la de la pieza más vieja con referencia. Ninguna con referencia ⇒ los tres `null`.
 */
export function marketBlockOf(g: Group, facts: Facts) {
  const known = g.pieces.flatMap((p) => facts.get(p.id)?.market ?? []);
  const same = known.every((m) => m.cents === known[0].cents);
  return {
    cents: known.length > 0 && same ? known[0].cents : null,
    fecha: known[0]?.fecha ?? null,
    totalCents: known.length > 0 ? known.reduce((a, m) => a + m.cents, 0) : null,
    piezasSinMercado: g.pieces.length - known.length,
  };
}

export function rowOf(g: Group, facts: Facts) {
  return {
    ...articleIdentityOf(g.pieces[0]),
    disponibles: g.disponibles,
    disponiblesPublicadas: g.disponiblesPublicadas,
    apartadas: g.apartadas,
    apartadasPorPagarBoveda: g.apartadasPorPagarBoveda,
    costo: g.costo,
    venta: ventaBlockOf(g, facts),
    mercado: marketBlockOf(g, facts),
    dias: g.dias,
  };
}

function totalsBucket(pieces: readonly LightPiece[], facts: Facts) {
  const price = pieces.map((p) => {
    const f = facts.get(p.id);
    if (bucketOf(p) === 'apartada') return f?.committedCents ?? null;
    return f?.sale?.kind === 'priced' ? f.sale.decision.unitPriceCents : null;
  });
  const market = pieces.map((p) => facts.get(p.id)?.market?.cents ?? null);
  const cost = pieces.map((p) => (hasKnownCost(p) ? p.acquisitionCostCents : null));
  return {
    piezas: pieces.length,
    costoCents: sumKnown(cost),
    costoNetoCents: sumKnown(pieces.map((p) => (hasKnownCost(p) ? p.acquisitionCostCents! - p.acquisitionCostIvaCents : null))),
    ventaCents: sumKnown(price),
    mercadoCents: sumKnown(market),
    piezasSinCosto: cost.filter((v) => v == null).length,
    piezasSinPrecio: price.filter((v) => v == null).length,
    piezasSinMercado: market.filter((v) => v == null).length,
  };
}

/** §5 `totales`: TODO lo que pasa los filtros. `porPagarBoveda` es una parte de `apartado` (no se suma aparte). */
export function totalsOf(groups: readonly Group[], facts: Facts) {
  const all = groups.flatMap((g) => g.pieces);
  const apartadas = all.filter((p) => bucketOf(p) === 'apartada');
  const porPagar = totalsBucket(apartadas.filter((p) => p.ownerType === 'customer'), facts);
  return {
    disponible: totalsBucket(all.filter((p) => bucketOf(p) === 'disponible'), facts),
    apartado: {
      ...totalsBucket(apartadas, facts),
      porPagarBoveda: { piezas: porPagar.piezas, costoCents: porPagar.costoCents, mercadoCents: porPagar.mercadoCents },
    },
  };
}
