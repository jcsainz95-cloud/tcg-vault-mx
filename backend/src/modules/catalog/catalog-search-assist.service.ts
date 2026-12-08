/**
 * catalog-search-assist.service.ts — §BUSCADOR (API_CONTRACT_BUSCADOR §2). `GET /catalog/search-assist?q=`: «¿Quisiste decir?» y cartas del
 * Pokémon que hoy no vendemos. El front lo llama UNA vez cuando `/catalog/cards?q` dio 0. Público, solo lectura.
 *
 * ⛔ Lista blanca: `suggestion {name, inStockCount, catalogCount}`, `alternatives` (nombres) y `notForSale` (sin precio, sin disponibilidad,
 * sin `inventoryItemId`). ⛔ Sin eco de `q` (ni en la respuesta ni en los logs). Todo fallo ⇒ `none` (nunca 5xx).
 * «Con stock» = `CatalogService.cardIdsWithSellable` (la misma regla que el listado). Caché en proceso 60 s, ≤ 500 llaves.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Finish } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from './catalog.service';
import { CardNameMatcherService, nameWordsOf } from './card-name-matcher.service';
import { BusinessException } from '../../common/business.exception';

export const SEARCH_ASSIST_Q_MAX = 200;
export const SEARCH_ASSIST_CACHE_TTL_MS = 60_000;
export const SEARCH_ASSIST_CACHE_MAX = 500;
export const SEARCH_ASSIST_NOT_FOR_SALE_MAX = 12;
export const SEARCH_ASSIST_ALTERNATIVES_MAX = 3;
const STOCK_CHUNK = 1000;
// BUS-S2: cada cálculo en frío de una especie popular cuesta ~25-30 ms de proceso (precios en JS). Tope de cálculos simultáneos, cola acotada
// con espera corta y cubo GLOBAL por minuto; al pasarse ⇒ 503 BUSY_TRY_AGAIN + Retry-After (el front lo trata como 429).
export const SEARCH_ASSIST_MAX_CONCURRENT = 4;
export const SEARCH_ASSIST_MAX_QUEUE = 16;
export const SEARCH_ASSIST_QUEUE_WAIT_MS = 1000;
export const SEARCH_ASSIST_GLOBAL_PER_MIN = 600;

export interface NotForSaleCard {
  cardId: string;
  name: string;
  setName: string;
  number: string;
  imageSmallUrl: string | null;
  finishes: Finish[];
}
export interface SearchAssistResponse {
  state: 'none' | 'did_you_mean' | 'out_of_stock' | 'in_stock';
  suggestion: { name: string; inStockCount: number; catalogCount: number } | null;
  alternatives: string[];
  notForSale: NotForSaleCard[];
}

const none = (): SearchAssistResponse => ({ state: 'none', suggestion: null, alternatives: [], notForSale: [] });

/** `q` obligatoria, texto, no vacía y ≤ 200 caracteres (`400 VALIDATION_ERROR {field:'q'}`). Devuelve el texto recortado. */
export function parseSearchAssistQ(q: unknown): string {
  if (typeof q !== 'string' || q.trim() === '' || q.length > SEARCH_ASSIST_Q_MAX) {
    throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid q', { field: 'q', max: SEARCH_ASSIST_Q_MAX });
  }
  return q;
}

@Injectable()
export class CatalogSearchAssistService {
  private readonly logger = new Logger(CatalogSearchAssistService.name);
  private readonly cache = new Map<string, { at: number; value: SearchAssistResponse }>();
  private readonly inflight = new Map<string, Promise<SearchAssistResponse>>();
  private active = 0;
  private readonly waiters: Array<{ go: () => void; timer: NodeJS.Timeout }> = [];
  private bucket: { start: number; n: number } = { start: 0, n: 0 };

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly matcher: CardNameMatcherService,
  ) {}

  async assist(rawQ: unknown, now = Date.now()): Promise<SearchAssistResponse> {
    const q = parseSearchAssistQ(rawQ);
    const words = nameWordsOf(q);
    if (!words) return none();
    const key = words.join(' ');
    const hit = this.cache.get(key);
    if (hit && now - hit.at < SEARCH_ASSIST_CACHE_TTL_MS) return hit.value;
    // Single-flight: las peticiones simultáneas de la misma clave comparten UN cálculo (y un solo cupo).
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const p = this.computeGuarded(q, key, now);
    this.inflight.set(key, p);
    try {
      return await p;
    } finally {
      this.inflight.delete(key);
    }
  }

  private busy(): BusinessException {
    return BusinessException.retriable('BUSY_TRY_AGAIN', 'search-assist busy; try again', { retryAfterSeconds: 1 });
  }

  /** Cubo global (por minuto) + tope de simultáneos + cola acotada con espera corta. */
  private async acquire(): Promise<void> {
    const t = Date.now();
    if (t - this.bucket.start >= 60_000) this.bucket = { start: t, n: 0 };
    if (this.bucket.n >= SEARCH_ASSIST_GLOBAL_PER_MIN) throw this.busy();
    this.bucket.n += 1;
    if (this.active < SEARCH_ASSIST_MAX_CONCURRENT) {
      this.active += 1;
      return;
    }
    if (this.waiters.length >= SEARCH_ASSIST_MAX_QUEUE) throw this.busy();
    await new Promise<void>((resolve, reject) => {
      const w = {
        go: () => {
          clearTimeout(w.timer);
          resolve();
        },
        timer: setTimeout(() => {
          this.waiters.splice(this.waiters.indexOf(w), 1);
          reject(this.busy());
        }, SEARCH_ASSIST_QUEUE_WAIT_MS),
      };
      this.waiters.push(w);
    });
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next) next.go(); // el cupo pasa directo al siguiente (active no cambia)
    else this.active -= 1;
  }

  private async computeGuarded(q: string, key: string, now: number): Promise<SearchAssistResponse> {
    await this.acquire();
    let value: SearchAssistResponse;
    try {
      try {
        value = await this.compute(q);
      } catch (e) {
        // BUS-8: sin pg_trgm/unaccent, timeout o BD caída ⇒ none (no se cachea: la siguiente petición reintenta). El texto buscado NO se loguea.
        this.logger.warn(`search-assist degradado a none (${e instanceof Error ? e.constructor.name : 'error'})`);
        return none();
      }
    } finally {
      this.release();
    }
    this.remember(key, value, now);
    return value;
  }

  private remember(key: string, value: SearchAssistResponse, now: number): void {
    if (this.cache.size >= SEARCH_ASSIST_CACHE_MAX) {
      for (const [k, v] of this.cache) if (now - v.at >= SEARCH_ASSIST_CACHE_TTL_MS) this.cache.delete(k);
      while (this.cache.size >= SEARCH_ASSIST_CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    }
    this.cache.set(key, { at: now, value });
  }

  /** Solo pruebas: reinicia el cubo global por minuto. */
  resetGlobalBucket(): void {
    this.bucket = { start: 0, n: 0 };
  }

  /** Solo pruebas. */
  cacheSize(): number {
    return this.cache.size;
  }

  private async stockedIds(ids: string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (let i = 0; i < ids.length; i += STOCK_CHUNK) {
      for (const id of await this.catalog.cardIdsWithSellable(ids.slice(i, i + STOCK_CHUNK))) out.add(id);
    }
    return out;
  }

  private async compute(q: string): Promise<SearchAssistResponse> {
    const res = await this.matcher.resolve(q);
    if (res.kind === 'none') return none();
    if (res.kind === 'ambiguous') {
      // Chips: con stock primero, luego orden alfabético (el empate por distancia ya no distingue); nunca `suggestion`.
      const byName = await this.matcher.cardsByNames(res.alternatives);
      const withStock = new Map<string, number>();
      for (const name of res.alternatives) withStock.set(name, (await this.stockedIds(byName.get(name) ?? [])).size);
      const alternatives = [...res.alternatives]
        .sort((a, b) => Number((withStock.get(b) ?? 0) > 0) - Number((withStock.get(a) ?? 0) > 0) || (a < b ? -1 : a > b ? 1 : 0))
        .slice(0, SEARCH_ASSIST_ALTERNATIVES_MAX);
      return { state: 'none', suggestion: null, alternatives, notForSale: [] };
    }
    const name = res.name as string;
    const ids = (await this.matcher.cardsByNames([name])).get(name) ?? [];
    if (ids.length === 0) return none();
    // B-4: lo ESCRITO manda para el «none» y para las cartas sin stock; la familia (especie) solo da la sugerencia y sus conteos.
    // «dark gengar» / «zeraora vmax» bien escritos: cartas de ESE nombre; con stock en ellas el listado vacío vino de otros filtros.
    let typedIds = ids;
    let typedHasStock = false;
    if (res.kind === 'exact') {
      const typed = (nameWordsOf(q) ?? []).join(' ');
      typedIds = typed ? ((await this.matcher.cardsByNames([typed])).get(typed) ?? ids) : ids;
      if (typedIds.length === 0) typedIds = ids;
      typedHasStock = (await this.stockedIds(typedIds)).size > 0;
    }
    const stocked = await this.stockedIds(ids);
    const suggestion = { name, inStockCount: stocked.size, catalogCount: ids.length };
    // Diseño unificado: `notForSale` (②) también en did_you_mean; lo escrito/corregido primero, luego el resto de la especie SIN stock.
    const notForSale = await this.notForSale(typedIds, ids, stocked);
    // §BUSCADOR in_stock: lo escrito bien y con stock ⇒ sugerencia con conteos + lo que NO vendemos (mismo `stocked` que did_you_mean).
    if (typedHasStock) return { state: 'in_stock', suggestion, alternatives: [], notForSale };
    if (res.kind === 'fuzzy' && stocked.size > 0) return { state: 'did_you_mean', suggestion, alternatives: [], notForSale };
    return { state: 'out_of_stock', suggestion, alternatives: [], notForSale };
  }

  /**
   * Hasta 12 cartas SIN stock (sets más nuevos primero): primero las del nombre escrito/corregido (`typedIds`), luego las demás de la especie.
   * Jamás una carta con stock. LISTA BLANCA: ni precio, ni disponibilidad, ni `inventoryItemId`.
   */
  private async notForSale(typedIds: string[], speciesIds: string[], stocked: Set<string>): Promise<NotForSaleCard[]> {
    const typed = new Set(typedIds);
    const cards = await this.prisma.card.findMany({
      where: { id: { in: [...new Set([...typedIds, ...speciesIds])].filter((id) => !stocked.has(id)) } },
      select: { id: true, name: true, number: true, imageSmallUrl: true, availableFinishes: true, set: { select: { name: true } } },
      orderBy: [{ set: { releaseDate: { sort: 'desc', nulls: 'last' } } }, { number: 'asc' }, { id: 'asc' }],
      take: 500,
    });
    const ordered = [...cards.filter((c) => typed.has(c.id)), ...cards.filter((c) => !typed.has(c.id))].slice(0, SEARCH_ASSIST_NOT_FOR_SALE_MAX);
    return ordered.map((c) => ({
      cardId: c.id,
      name: c.name,
      setName: c.set.name,
      number: c.number,
      imageSmallUrl: c.imageSmallUrl ?? null,
      finishes: c.availableFinishes,
    }));
  }
}
