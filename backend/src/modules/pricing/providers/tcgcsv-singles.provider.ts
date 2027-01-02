import { Injectable } from '@nestjs/common';
import { CardProductKind, Finish } from '@prisma/client';
import { isVariantProductName, MAX_PRODUCT_NAME_LENGTH } from '../../../common/variant-product';
import {
  TcgcsvGroupRef,
  TcgcsvSingleProductRef,
  TcgcsvCardProductRef,
  TcgcsvPriceRow,
  deriveStructuralFinishes,
  tcgcsvSubTypeToFinish,
  TCGCSV_ALIAS_SUBTYPES,
} from '../pricing.types';
import { TcgcsvHttpClient } from './tcgcsv-http.client';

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

@Injectable()
export class TcgcsvCatalogClient extends TcgcsvHttpClient {
  /** Grupos de la categoría Pokémon (para resolver el groupId por nombre; S-D3). Lanza ante fallo. */
  async listGroups(): Promise<TcgcsvGroupRef[]> {
    const body = await this.getJson<TcgcsvRawGroup>(`/${this.pokemonCategoryId}/groups`, TCGCSV_IMPORT_MAX_BYTES);
    const groups: TcgcsvGroupRef[] = [];
    for (const g of body.results ?? []) {
      // AUTO-S3: entrada externa NO confiable ⇒ `name` debe ser string no vacio (un numero/objeto se descarta) y se acota.
      if (typeof g?.groupId !== 'number' || !Number.isInteger(g.groupId) || typeof g?.name !== 'string' || g.name.trim() === '') continue;
      groups.push({
        groupId: g.groupId,
        name: g.name.trim().slice(0, TCGCSV_GROUP_NAME_MAX_LENGTH),
        ...(g.abbreviation ? { abbreviation: g.abbreviation } : {}),
        ...(g.publishedOn ? { publishedOn: g.publishedOn } : {}),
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
      if (typeof p?.productId !== 'number' || !Number.isInteger(p.productId) || !p?.name) continue;
      out.push({ productId: p.productId, name: p.name, number: extractNumber(p.extendedData) });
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
      if (typeof p?.productId !== 'number' || !Number.isInteger(p.productId) || !p?.name) continue;
      out.push({
        productId: p.productId,
        name: p.name,
        number: extractNumber(p.extendedData),
        rarity: extractExtended(p.extendedData, 'Rarity'),
        imageUrl: typeof p.imageUrl === 'string' && p.imageUrl.trim() !== '' ? p.imageUrl.trim() : null,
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
      if (typeof r?.productId !== 'number' || !Number.isInteger(r.productId)) continue;
      out.push({
        productId: r.productId,
        subTypeName: r.subTypeName ?? null,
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

/** §MOTOR-CARTAS B6 — campos de carta de `extendedData` (texto externo, acotado). Solo viajan los presentes. */
function extractCardFields(
  ext: { name?: string; value?: unknown }[] | null | undefined,
): Pick<TcgcsvCardProductRef, 'hp' | 'cardType' | 'stage' | 'cardText' | 'attacks'> {
  const get = (key: string): string | null => extractExtended(ext, key)?.slice(0, CARD_FIELD_MAX_LENGTH) ?? null;
  const hp = get('HP');
  const cardType = get('Card Type');
  const stage = get('Stage');
  const cardText = get('CardText');
  const attacks = [1, 2, 3, 4].map((n) => get(`Attack ${n}`)).filter((a): a is string => a != null);
  return {
    ...(hp != null ? { hp } : {}),
    ...(cardType != null ? { cardType } : {}),
    ...(stage != null ? { stage } : {}),
    ...(cardText != null ? { cardText } : {}),
    ...(attacks.length > 0 ? { attacks } : {}),
  };
}

const CARD_FIELD_MAX_LENGTH = 4_000;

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
