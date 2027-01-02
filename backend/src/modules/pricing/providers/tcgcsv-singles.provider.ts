import { Injectable } from '@nestjs/common';
import { CardProductKind, Finish } from '@prisma/client';
import { isVariantProductName, MAX_PRODUCT_NAME_LENGTH } from '../../../common/variant-product';
import {
  TcgcsvGroupRef,
  TcgcsvSingleProductRef,
  TcgcsvCardProductRef,
  TcgcsvPriceRow,
  TcgcsvRejectReason,
  deriveStructuralFinishes,
  tcgcsvSubTypeToFinish,
  TCGCSV_ALIAS_SUBTYPES,
} from '../pricing.types';
import { TcgcsvHttpClient } from './tcgcsv-http.client';
import { NUMBER_SORT_CLAMP } from '../../../common/card-order';

interface TcgcsvRawGroup {
  groupId?: number;
  name?: string;
  abbreviation?: string | null;
  publishedOn?: string | null;
}

interface TcgcsvRawProduct {
  productId?: number;
  name?: string;
  imageUrl?: string | null;
  extendedData?: { name?: string; displayName?: string; value?: unknown }[] | null;
}

interface TcgcsvRawPrice {
  productId?: number;
  subTypeName?: string | null;
  marketPrice?: number | null;
  lowPrice?: number | null;
  midPrice?: number | null;
  highPrice?: number | null;
}

/**
 * TcgcsvCatalogClient (v1.26, ARCHITECTURE §4.24a) — cliente TCGCSV para la fuente ESTRUCTURAL
 * autoritativa de las SINGLES (`subTypeName` por carta), HERMANO de `TcgcsvSealedBulkProvider`.
 * HEREDA de `TcgcsvHttpClient` la seguridad anti-SSRF (host fijo `https://tcgcsv.com/tcgplayer`,
 * categoría Pokémon=3 constante, `assertValidGroupId`, `redirect:'error'`, timeout) SIN duplicarla.
 *
 * Money-safe / doctrina §4.24a:
 *  - La ESTRUCTURA es la PRESENCIA del `subTypeName`, NO su `marketPrice` (que puede ser `null`).
 *  - `subTypeName` desconocido/no mapeable ⇒ se OMITE (nunca se atribuye a `normal`; anti-invención).
 *  - Los tres métodos LANZAN ante fallo remoto/parse; el RESOLVER (que los orquesta) captura y deja
 *    la estructura previa intacta (una carta no resuelta conserva su valor; falta-una-casilla nunca
 *    sobra-una-falsa). El egress a tcgcsv.com está BLOQUEADO en dev/CI: se testea contra fixtures.
 */
/** P-PROMOS (PRM-3): topes del import de cartas — respuesta upstream ≤ 5 MB y ≤ 2000 productos (si no ⇒ 502). */
export const TCGCSV_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const TCGCSV_IMPORT_MAX_PRODUCTS = 2000;
/** AUTO-S3: tope de longitud del nombre de un grupo (va a `CardSet.name`/AuditLog) y de las listas externas (grupos/productos). */
export const TCGCSV_GROUP_NAME_MAX_LENGTH = 120;
/** §MOTOR-CARTAS B6 — topes del texto de la fuente, medidos ANTES de cualquier expresión regular o normalización. */
export const TCGCSV_FIELD_MAX = 200;
export const TCGCSV_ATTACK_MAX = 2_000;
export const TCGCSV_CARD_TEXT_MAX = 8_000;
const TCGCSV_PUBLISHED_ON_MAX = 64;
const TCGCSV_IMAGE_URL_MAX = 2_048;

@Injectable()
export class TcgcsvCatalogClient extends TcgcsvHttpClient {
  /** Grupos de la categoría Pokémon (para resolver el groupId por nombre; S-D3). Lanza ante fallo. */
  async listGroups(): Promise<TcgcsvGroupRef[]> {
    const body = await this.getJson<TcgcsvRawGroup>(`/${this.pokemonCategoryId}/groups`, TCGCSV_IMPORT_MAX_BYTES);
    const groups: TcgcsvGroupRef[] = [];
    for (const g of body.results ?? []) {
      // AUTO-S3: entrada externa NO confiable ⇒ `name` debe ser string no vacio (un numero/objeto se descarta) y se acota.
      if (!isDbId(g?.groupId) || typeof g?.name !== 'string') continue;
      // §MOTOR-CARTAS B6: la longitud se mide ANTES de cualquier expresión; el byte nulo y demás controles no llegan a la BD.
      const tooLong = g.name.length > TCGCSV_FIELD_MAX;
      const invalid = tooLong || hasControlChars(g.name);
      const name = stripControlChars(g.name.slice(0, TCGCSV_FIELD_MAX)).trim();
      if (name === '') continue;
      const abbreviation = shortText(g.abbreviation, TCGCSV_FIELD_MAX);
      const publishedOn = shortText(g.publishedOn, TCGCSV_PUBLISHED_ON_MAX);
      groups.push({
        groupId: g.groupId,
        name: name.slice(0, TCGCSV_GROUP_NAME_MAX_LENGTH),
        ...(abbreviation ? { abbreviation } : {}),
        ...(publishedOn ? { publishedOn } : {}),
        ...(tooLong ? { nameTooLong: true as const } : {}),
        ...(invalid ? { nameInvalid: true as const } : {}),
      });
    }
    return groups;
  }

  /**
   * Productos del grupo con su `extendedData.Number` (== número de carta dentro del set). Devuelve
   * TODOS los productos con `productId` válido; `number = null` cuando el producto no trae `Number`
   * (sellado/otros) — el resolver los ignora al unir por número. Lanza ante fallo remoto.
   */
  async getProducts(groupId: number): Promise<TcgcsvSingleProductRef[]> {
    this.assertValidGroupId(groupId);
    const body = await this.getJson<TcgcsvRawProduct>(
      `/${this.pokemonCategoryId}/${groupId}/products`,
      TCGCSV_IMPORT_MAX_BYTES,
    );
    const out: TcgcsvSingleProductRef[] = [];
    for (const p of body.results ?? []) {
      if (!isDbId(p?.productId) || typeof p?.name !== 'string' || !p.name) continue;
      const number = extractNumber(p.extendedData);
      if (rejectReason(p.name, number, null)) continue; // §MOTOR-CARTAS B6: ninguna expresión ve un dato hostil
      out.push({ productId: p.productId, name: p.name, number });
    }
    return out;
  }

  /**
   * P-PROMOS (§5.12) — TODOS los productos del grupo con `Number`/`Rarity`/`imageUrl` para crear cartas. El filtro
   * «es carta» (tiene `Number`) lo decide el importador, que además REPORTA lo omitido. Lanza ante fallo remoto.
   */
  async getCardProducts(groupId: number): Promise<TcgcsvCardProductRef[]> {
    this.assertValidGroupId(groupId);
    const body = await this.getJson<TcgcsvRawProduct>(`/${this.pokemonCategoryId}/${groupId}/products`, TCGCSV_IMPORT_MAX_BYTES);
    if ((body.results ?? []).length > TCGCSV_IMPORT_MAX_PRODUCTS) {
      throw new Error(`tcgcsv: grupo ${groupId} trae ${(body.results ?? []).length} productos (> ${TCGCSV_IMPORT_MAX_PRODUCTS})`);
    }
    const out: TcgcsvCardProductRef[] = [];
    for (const p of body.results ?? []) {
      if (!isDbId(p?.productId) || typeof p?.name !== 'string' || !p.name) continue;
      const number = extractNumber(p.extendedData);
      const rarity = extractExtended(p.extendedData, 'Rarity');
      const reject = rejectReason(p.name, number, rarity);
      if (reject) {
        out.push({ productId: p.productId, name: '', number: null, rarity: null, imageUrl: null, reject });
        continue;
      }
      const imageUrl = shortText(p.imageUrl, TCGCSV_IMAGE_URL_MAX)?.trim();
      out.push({
        productId: p.productId,
        name: p.name,
        number,
        rarity: rarity != null && hasControlChars(rarity) ? null : rarity,
        imageUrl: imageUrl ? imageUrl : null,
        ...extractCardFields(p.extendedData),
      });
    }
    return out;
  }

  /**
   * Filas de precio del grupo, reducidas a `{ productId, subTypeName, marketPrice }` — lo único que
   * el resolver necesita. Una fila con `marketPrice: null` SE CONSERVA (estructura ≠ precio). Lanza
   * ante fallo remoto.
   */
  async getPrices(groupId: number): Promise<TcgcsvPriceRow[]> {
    this.assertValidGroupId(groupId);
    const body = await this.getJson<TcgcsvRawPrice>(
      `/${this.pokemonCategoryId}/${groupId}/prices`,
      TCGCSV_IMPORT_MAX_BYTES,
    );
    const out: TcgcsvPriceRow[] = [];
    for (const r of body.results ?? []) {
      if (!isDbId(r?.productId)) continue;
      out.push({
        productId: r.productId,
        subTypeName: shortText(r.subTypeName, TCGCSV_FIELD_MAX) ?? null,
        marketPrice: typeof r.marketPrice === 'number' ? r.marketPrice : null,
        // §PRECIO-EVIDENCIA PE-1: low/mid/high del MISMO renglón (solo números finitos; lo demás ⇒ null).
        ...(typeof r.lowPrice === 'number' && Number.isFinite(r.lowPrice) ? { lowPrice: r.lowPrice } : {}),
        ...(typeof r.midPrice === 'number' && Number.isFinite(r.midPrice) ? { midPrice: r.midPrice } : {}),
        ...(typeof r.highPrice === 'number' && Number.isFinite(r.highPrice) ? { highPrice: r.highPrice } : {}),
      });
    }
    return out;
  }
}

/** Valor de texto de una entrada de `extendedData` por nombre, o `null`. */
function extractExtended(
  ext: { name?: string; value?: unknown }[] | null | undefined,
  key: string,
): string | null {
  if (!Array.isArray(ext)) return null;
  const v = ext.find((e) => e?.name === key)?.value;
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** §MOTOR-CARTAS B6 — campos de carta de `extendedData` (texto externo). Lo que excede su tope se IGNORA (nunca se recorta). */
function extractCardFields(
  ext: { name?: string; value?: unknown }[] | null | undefined,
): Pick<TcgcsvCardProductRef, 'hp' | 'cardType' | 'stage' | 'cardText' | 'attacks' | 'textTooLong'> {
  let tooLong = false;
  const get = (key: string, max: number): string | null => {
    const v = extractExtended(ext, key);
    if (v == null) return null;
    if (v.length > max) {
      tooLong = true;
      return null;
    }
    return stripControlChars(v);
  };
  const hp = get('HP', TCGCSV_FIELD_MAX);
  const cardType = get('Card Type', TCGCSV_FIELD_MAX);
  const stage = get('Stage', TCGCSV_FIELD_MAX);
  const cardText = get('CardText', TCGCSV_CARD_TEXT_MAX);
  const attacks = [1, 2, 3, 4].map((n) => get(`Attack ${n}`, TCGCSV_ATTACK_MAX)).filter((a): a is string => a != null);
  return {
    ...(hp != null ? { hp } : {}),
    ...(cardType != null ? { cardType } : {}),
    ...(stage != null ? { stage } : {}),
    ...(cardText != null ? { cardText } : {}),
    ...(attacks.length > 0 ? { attacks } : {}),
    ...(tooLong ? { textTooLong: true as const } : {}),
  };
}

/** Entero positivo que cabe en un `INTEGER` de Postgres. */
const isDbId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 2_147_483_647;
/** C0, DEL y C1 (incluido el byte nulo, que Postgres rechaza). Clase de un solo carácter: lineal. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
const hasControlChars = (s: string): boolean => s.search(CONTROL_CHARS) >= 0;
const stripControlChars = (s: string): string => s.replace(CONTROL_CHARS, ' ');
/** Texto externo dentro de tope y sin controles; si no, ausente. */
const shortText = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v !== '' && v.length <= max && !hasControlChars(v) ? v : undefined);

/** §MOTOR-CARTAS B6: por qué un producto se descarta antes de tocarlo (`null` = sirve). */
function rejectReason(name: string, number: string | null, rarity: string | null): TcgcsvRejectReason | null {
  if (name.length > TCGCSV_FIELD_MAX || (number?.length ?? 0) > TCGCSV_FIELD_MAX || (rarity?.length ?? 0) > TCGCSV_FIELD_MAX) return 'field_too_long';
  if (hasControlChars(name) || (number != null && hasControlChars(number))) return 'invalid_text';
  // La parte de la carta (antes de «/») debe caber en las columnas de orden.
  const digits = (number ?? '').split('/')[0].replace(/\D/g, '');
  if (digits !== '' && Number(digits) > NUMBER_SORT_CLAMP) return 'number_out_of_range';
  return null;
}

/** Lee `extendedData` y devuelve el valor de la entrada `Number` como string, o `null`. */
function extractNumber(
  ext: { name?: string; value?: unknown }[] | null | undefined,
): string | null {
  if (!Array.isArray(ext)) return null;
  const entry = ext.find((e) => e?.name === 'Number');
  const value = entry?.value;
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/**
 * v1.29 (§4.27d) — Producto TCGplayer DERIVADO de la fuente: agrupado por `productId` EXACTO (NUNCA
 * por número). Es la unidad que persiste `CardProduct` (una fila por productId).
 */
export interface DerivedCardProduct {
  productId: number;
  name: string;
  /** `extendedData.Number` del producto (para enrutar a la carta local; NO funde acabados). */
  number: string | null;
  kind: CardProductKind;
  /** Acabados de ESTE producto (mapeados de SUS subTypeName; desconocidos OMITIDOS). */
  finishes: Finish[];
  /** Precio por variante: `marketPrice` de ESTE producto por su `subTypeName→Finish`. */
  pricesByFinish: { finish: Finish; marketPrice: number | null; lowPrice?: number | null; midPrice?: number | null; highPrice?: number | null }[];
}

/**
 * §PROMO-NOMBRE — el texto del nombre de producto que NO es nombre propio de la carta: lo que va dentro de `(…)`/`[…]` (un grupo sin
 * cerrar llega hasta el final) y todo lo que sigue al primer « - ». Recorrido lineal (sin regex con retroceso).
 */
function productNameMarks(name: string): string {
  let depth = 0;
  let dashed = false;
  let out = '';
  for (let i = 0; i < name.length; i += 1) {
    const c = name[i];
    if (c === '(' || c === '[') {
      depth += 1;
      out += ' ';
    } else if (c === ')' || c === ']') {
      depth = Math.max(0, depth - 1);
      out += ' ';
    } else {
      if (c === '-' && name[i - 1] === ' ' && name[i + 1] === ' ') dashed = true;
      if (depth > 0 || dashed) out += c;
    }
  }
  return out;
}

/**
 * v1.29 (§4.27d) — clasifica el `kind` del producto por su NOMBRE (heurística de STRING, no de
 * rareza), testeable con fixtures:
 *  - contiene «Deck Exclusive(s)» ⇒ `deck_exclusive` (VENDIBLE/COTIZABLE aparte, precio propio);
 *  - «Promo»/«Prerelease» en cualquier posición, o «Staff»/«League»/«Jumbo» como MARCA (fuera del nombre propio: entre paréntesis o
 *    corchetes, también sin cerrar, o tras « - ») ⇒ `promo`. §PROMO-NOMBRE: «Pokemon League Headquarters», «Jumbo Ice Cream» y
 *    «League Staff» son cartas de set, no promos;
 *  - «X (… Pattern/Ball/Energy Symbol)» (paréntesis FINAL; §PRICE-PATTERN) ⇒ `variant` (versión alterna: precio propio, fuera del precio base);
 *  - nombre vacío/degenerado ⇒ `other` (fail-safe conservador: se compone como set_base en el binder);
 *  - en cualquier otro caso ⇒ `set_base` (el caso común de un single de set; §4.27d).
 */
export function classifyCardProductKind(name: string | null | undefined, opts: { variantEnabled?: boolean } = {}): CardProductKind {
  const s = (name ?? '').toLowerCase();
  if (s.trim() === '') return 'other';
  // §PRICE-PATTERN: un nombre desmedido no se analiza (sin ReDoS) ⇒ `other`, que compone como `set_base` en lectura.
  if (s.length > MAX_PRODUCT_NAME_LENGTH) return 'other';
  if (s.includes('deck exclusive')) return 'deck_exclusive';
  if (/\b(promo|prerelease|pre-release)\b/.test(s)) return 'promo';
  if (/\b(staff|league|jumbo)\b/.test(productNameMarks(s))) return 'promo';
  // §PRICE-PATTERN: «X (… Pattern|Ball|Energy Symbol)» es una versión alterna con precio propio: NO es el producto base de la carta.
  if (opts.variantEnabled !== false && isVariantProductName(name)) return 'variant';
  return 'set_base';
}

/**
 * v1.29 (§4.27d, paso 1) — FUNCIÓN PURA que REEMPLAZA a `unionStructuralFinishesByCardNumber` (el bug
 * de tres rondas): agrupa POR `productId` (jamás por número), así el fantasma es IMPOSIBLE por
 * construcción — nunca se cruza un `subTypeName` entre `productId`s distintos.
 *
 * Para cada `productId` produce `{ productId, name, number, kind, finishes, pricesByFinish }` donde
 * `finishes = deriveStructuralFinishes(subTypeNames de ESE producto)` y `pricesByFinish` lleva el
 * `marketPrice` de ESE producto por su acabado. Money-safe:
 *  - Estructura = PRESENCIA del `subTypeName`; una fila con `marketPrice: null` SIGUE declarando el
 *    acabado (estructura ≠ precio) pero NO produce fila de precio (§4.27e).
 *  - `subTypeName` desconocido ⇒ OMITIDO (anti-invención); un producto con 0 acabados mapeables se
 *    OMITE del resultado (nada que colgar).
 */
export function deriveCardProductsFromTcgcsv(
  products: TcgcsvSingleProductRef[],
  prices: TcgcsvPriceRow[],
  opts: { variantEnabled?: boolean; /** §9.5: recibe cada `subTypeName` fuera de la tabla cerrada (se omite igual; el llamador lo cuenta). */ unknownSubtypes?: string[] } = {},
): DerivedCardProduct[] {
  // productId → filas de precio de ESE producto (subTypeName + marketPrice).
  const pricesByProduct = new Map<number, TcgcsvPriceRow[]>();
  for (const row of prices) {
    const list = pricesByProduct.get(row.productId);
    if (list) list.push(row);
    else pricesByProduct.set(row.productId, [row]);
  }

  const out: DerivedCardProduct[] = [];
  for (const p of products) {
    const priceRows = pricesByProduct.get(p.productId) ?? [];
    // Acabados de ESTE producto (nunca de otro productId): estructura = presencia del subTypeName.
    const subs = priceRows.map((r) => r.subTypeName);
    if (opts.unknownSubtypes) for (const r of priceRows) if (tcgcsvSubTypeToFinish(r.subTypeName) == null) opts.unknownSubtypes.push(String(r.subTypeName ?? ''));
    const finishes = deriveStructuralFinishes(subs);
    if (finishes.length === 0) continue; // ningún subTypeName mapeable ⇒ nada que colgar (money-safe)
    // Precio por variante: marketPrice de ESTE producto por su subTypeName→Finish.
    const pricesByFinish: DerivedCardProduct['pricesByFinish'] = [];
    const seen = new Set<Finish>();
    // Canónicos antes que alias (`Unlimited` ⇒ normal): si un producto trajera «Normal» Y «Unlimited», el precio es el de «Normal».
    const isAlias = (r: TcgcsvPriceRow): number => (TCGCSV_ALIAS_SUBTYPES.has(String(r.subTypeName ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')) ? 1 : 0);
    for (const r of [...priceRows].sort((a, b) => isAlias(a) - isAlias(b))) {
      const finish = tcgcsvSubTypeToFinish(r.subTypeName);
      if (finish == null || seen.has(finish)) continue;
      seen.add(finish);
      pricesByFinish.push({
        finish,
        marketPrice: r.marketPrice,
        ...(r.lowPrice != null ? { lowPrice: r.lowPrice } : {}),
        ...(r.midPrice != null ? { midPrice: r.midPrice } : {}),
        ...(r.highPrice != null ? { highPrice: r.highPrice } : {}),
      });
    }
    out.push({
      productId: p.productId,
      name: p.name,
      number: p.number,
      kind: classifyCardProductKind(p.name, opts),
      finishes,
      pricesByFinish,
    });
  }
  return out;
}
