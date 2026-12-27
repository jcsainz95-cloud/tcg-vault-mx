import { Injectable, Logger } from '@nestjs/common';
import { Finish } from '@prisma/client';
import { PricingService } from '../pricing/pricing.service';
import { PriceEvidenceService, type EvidenceReader } from '../pricing/price-evidence.service';
import { BusinessException } from '../../common/business.exception';
import { usdToMxnCents } from '../../common/money';
import { variantKey } from '../../common/variant-key';

/** `market` = mercado del día; `checked` = precio comprobado (menor); `unchecked` = sin precio comprobado (pausa). */
export type PriceBasis = 'market' | 'checked' | 'unchecked';

/** §PROVEEDORES-ANCLA §1: `ref` = base del %; `cap` = tope. `raw` = el mercado crudo de hoy (no sale en ninguna respuesta). */
export interface SupplyPrice {
  ref: number | null;
  cap: number | null;
  basis: PriceBasis;
  raw: number | null;
}

/** La evidencia de UNA petición ya leída: convierte el mercado crudo en `{ref, cap, basis}`. */
export interface SupplyLens {
  /** `false` fuera de «Activa»: todo es `market` y no hay nada que comparar. */
  active: boolean;
  apply(cardId: string, finish: Finish, raw: number | null): SupplyPrice;
}

type Item = { cardId: string; finish: Finish };

const asMarket = (raw: number | null): SupplyPrice => ({ ref: raw, cap: raw, basis: 'market', raw });
/** Solo baja: sin crudo no hay ni `ref` ni `cap` (precio fijo, como hoy), aunque haya ancla. */
const paused = (raw: number | null): SupplyPrice => (raw == null ? asMarket(null) : { ref: null, cap: raw, basis: 'unchecked', raw });

/** Precio (MXN centavos) de una carta/acabado en NM para «Proveedores». Lo usa el TOPE DURO 100 %. */
@Injectable()
export class SupplyPricingService {
  private readonly logger = new Logger(SupplyPricingService.name);

  constructor(
    private readonly pricing: PricingService,
    // Sin `@Optional`: en la app la DI la exige. El `?` es solo para las pruebas que construyen el servicio a mano.
    private readonly evidence?: PriceEvidenceService,
  ) {}

  /** §PPT-22: día de corte de frescura PPT (para lectores del historial, p. ej. la cuarentena de salto). */
  pptCutoffDay(now: Date): string {
    return this.pricing.pptCutoffDay(now);
  }

  async marketCents(cardId: string, finish: Finish): Promise<number | null> {
    const info = await this.pricing.getReference(cardId, 'raw', 'raw:NM', finish);
    if (info.status === 'priced' && typeof info.referenceMxnCents === 'number' && info.referenceMxnCents > 0) {
      return info.referenceMxnCents;
    }
    return null;
  }

  /** Mercado de muchas (carta, acabado) en UNA lectura: `Map` clave `cardId|finish` → centavos o null. */
  async marketCentsBatch(items: Item[]): Promise<Map<string, number | null>> {
    const out = new Map<string, number | null>();
    if (items.length === 0) return out;
    const refs = await this.pricing.getReferencesBatch(items.map((i) => ({ cardId: i.cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: i.finish })));
    for (const i of items) {
      const info = refs.get(variantKey({ cardId: i.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: i.finish }));
      out.set(`${i.cardId}|${i.finish}`, info && info.status === 'priced' && typeof info.referenceMxnCents === 'number' && info.referenceMxnCents > 0 ? info.referenceMxnCents : null);
    }
    return out;
  }

  /**
   * UNA lectura de evidencia para todas las (carta, acabado) de la petición. Fuera de «Activa» no lee `PriceEvidence`. Evidencia ilegible o sin tipo de
   * cambio ⇒ `unchecked` con señal (nunca el crudo como base, nunca un 500).
   */
  async lensFor(items: Item[]): Promise<SupplyLens> {
    const inactive: SupplyLens = { active: false, apply: (_c, _f, raw) => asMarket(raw) };
    if (items.length === 0 || !this.evidence) return inactive;
    let reader: EvidenceReader | null;
    try {
      reader = await this.evidence.readerForCards(items.map((i) => i.cardId));
    } catch (e) {
      await this.signal(e);
      return { active: true, apply: (_c, _f, raw) => paused(raw) };
    }
    if (!reader) return inactive;
    const read = reader;
    const anchored = items.some((i) => read.variant(i.cardId, i.finish)?.buyAnchorUsdCents != null);
    const fx = anchored ? await this.pricing.fxSnapshotSafe() : null;
    if (anchored && !fx) await this.signal(new Error('sin tipo de cambio'));
    return {
      active: true,
      apply: (cardId, finish, raw) => {
        const info = read.variant(cardId, finish);
        if (!info || raw == null) return asMarket(raw);
        if (info.buyAnchorUsdCents == null || !fx) return paused(raw);
        const anchor = usdToMxnCents(info.buyAnchorUsdCents, fx.rate, fx.bufferPct);
        return anchor < raw ? { ref: anchor, cap: anchor, basis: 'checked', raw } : asMarket(raw);
      },
    };
  }

  private async signal(e: unknown): Promise<void> {
    this.logger.warn(`supply: evidencia de precios no disponible (${e instanceof Error ? e.message : String(e)})`);
    await this.evidence?.signalUnreadable('compra', e);
  }

  /** `{ref, cap, basis}` de UNA (carta, acabado). */
  async quote(cardId: string, finish: Finish): Promise<SupplyPrice> {
    const raw = await this.marketCents(cardId, finish);
    return (await this.lensFor([{ cardId, finish }])).apply(cardId, finish, raw);
  }

  /** Lista: el crudo por fila como siempre (`getReference`) y UNA sola lectura de evidencia. Devuelve el precio de cada `cardId|finish`. */
  async quoteRows(items: Item[]): Promise<(i: Item) => SupplyPrice> {
    const uniq = [...new Map(items.map((i) => [`${i.cardId}|${i.finish}`, i])).values()];
    const lens = await this.lensFor(uniq);
    const out = new Map<string, SupplyPrice>();
    for (const i of uniq) out.set(`${i.cardId}|${i.finish}`, lens.apply(i.cardId, i.finish, await this.marketCents(i.cardId, i.finish)));
    return (i) => out.get(`${i.cardId}|${i.finish}`) ?? asMarket(null);
  }

  /** Muchas (carta, acabado) con el crudo en lote y UNA lectura de evidencia (sugeridas y cupo abierto). */
  async quoteBatch(items: Item[]): Promise<Map<string, SupplyPrice>> {
    return this.priced(await this.lensFor(items), items);
  }

  /** Como `quoteBatch`, pero `null` fuera de «Activa» sin leer ni el crudo (quien guarda un número enseña el guardado). */
  async quoteIfActive(items: Item[]): Promise<Map<string, SupplyPrice> | null> {
    const lens = await this.lensFor(items);
    return lens.active ? this.priced(lens, items) : null;
  }

  private async priced(lens: SupplyLens, items: Item[]): Promise<Map<string, SupplyPrice>> {
    const raws = await this.marketCentsBatch(items);
    return new Map(items.map((i) => [`${i.cardId}|${i.finish}`, lens.apply(i.cardId, i.finish, raws.get(`${i.cardId}|${i.finish}`) ?? null)]));
  }

  /** Tope duro (HECHOS 2026-11-12): nadie, ningún rol, paga arriba del tope. Sin tope no hay qué medir. */
  assertWithinCap(unitCents: number, price: Pick<SupplyPrice, 'cap' | 'basis'>): void {
    if (price.cap == null || unitCents <= price.cap) return;
    if (price.basis === 'checked') {
      throw BusinessException.validation('ABOVE_CHECKED_CAP', 'Price above the verified price of the card is not allowed');
    }
    throw BusinessException.validation('ABOVE_MARKET_CAP', 'Price above 100% of market is not allowed');
  }
}
