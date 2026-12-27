import { Injectable, Logger } from '@nestjs/common';
import { Finish, SupplyRequestStatus } from '@prisma/client';
import { PricingService } from '../pricing/pricing.service';
import { PriceEvidenceService, type EvidenceReader } from '../pricing/price-evidence.service';
import { BusinessException } from '../../common/business.exception';
import { usdToMxnCents } from '../../common/money';
import { variantKey } from '../../common/variant-key';
import { effectiveUnitCents } from './supply.constants';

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

export const noCheckedPrice = () => BusinessException.validation('NO_CHECKED_PRICE', 'This card has no verified price: only a fixed unit price applies');

/** Tope duro (HECHOS 2026-11-12): nadie, ningún rol, paga arriba del tope. Sin tope no hay qué medir. */
export function assertWithinCap(unitCents: number, price: Pick<SupplyPrice, 'cap' | 'basis'>): void {
  if (price.cap == null || unitCents <= price.cap) return;
  if (price.basis === 'checked') {
    throw BusinessException.validation('ABOVE_CHECKED_CAP', 'Price above the verified price of the card is not allowed');
  }
  throw BusinessException.validation('ABOVE_MARKET_CAP', 'Price above 100% of market is not allowed');
}

export type AcceptTerms = { unit: number; block: null } | { unit: number | null; block: BusinessException };

/** La parte de PRECIO de `acceptDecision`. Manda el precio vigente de la SOLICITUD, no el de la oferta. */
export function acceptTerms(
  req: { pctBps: number | null; fixedCents: number | null },
  offerUnitCents: number,
  price: Pick<SupplyPrice, 'ref' | 'cap' | 'basis'>,
): AcceptTerms {
  const unit = effectiveUnitCents(req, price.ref);
  if (unit == null) {
    if (price.ref == null && price.basis === 'unchecked') return { unit, block: noCheckedPrice() };
    return { unit, block: BusinessException.validation('NO_MARKET', 'No market price and no fixed price') };
  }
  try {
    assertWithinCap(unit, price);
    // Fuera de `market`, lo que la tienda ofertó tampoco puede rebasar el tope (no se acepta más barato sin avisarle).
    if (price.basis !== 'market') assertWithinCap(offerUnitCents, price);
  } catch (e) {
    if (e instanceof BusinessException) return { unit, block: e };
    throw e;
  }
  return { unit, block: null };
}

/** La fecha de la propia fila ya pasó (en el instante exacto también), la haya barrido el job o no. */
export const isPastDue = (expiresAt: Date, now: Date): boolean => expiresAt.getTime() <= now.getTime();

/**
 * §PROVEEDORES-ANCLA §8 — lo que «Aceptar» pagaría por pieza y, si no se puede, con qué error. La usan aceptar y la lista del panel:
 * no pueden discrepar. Orden: oferta vencida → solicitud vencida o cerrada → faltan piezas → precio. `unit` es el mismo en todos.
 * Es la lectura previa; las carreras las decide la reserva atómica de aceptar.
 */
export function acceptDecision(
  req: { status: SupplyRequestStatus; expiresAt: Date; qtyWanted: number; qtyReserved: number; pctBps: number | null; fixedCents: number | null },
  offer: { unitCents: number; qty: number; expiresAt: Date },
  price: Pick<SupplyPrice, 'ref' | 'cap' | 'basis'>,
  now: Date = new Date(),
): AcceptTerms {
  const terms = acceptTerms(req, offer.unitCents, price);
  const stop = (block: BusinessException): AcceptTerms => ({ unit: terms.unit, block });
  if (isPastDue(offer.expiresAt, now)) return stop(new BusinessException('OFFER_EXPIRED', 410, 'Offer expired'));
  if (req.status === 'closed' || req.status === 'expired' || isPastDue(req.expiresAt, now)) {
    return stop(BusinessException.conflict('INVALID_STATE', 'Request is no longer open'));
  }
  const qtyOpen = req.qtyWanted - req.qtyReserved;
  if (req.status === 'filled' || qtyOpen < offer.qty) {
    return stop(BusinessException.conflict('COVERED', 'Request already covered', { qtyOpen: Math.max(0, qtyOpen) }));
  }
  return terms;
}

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

  assertWithinCap(unitCents: number, price: Pick<SupplyPrice, 'cap' | 'basis'>): void {
    assertWithinCap(unitCents, price);
  }
}
