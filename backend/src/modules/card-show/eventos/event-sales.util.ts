/**
 * event-sales.util.ts — §CARDSHOW-BOLETOS §1–§3. Precio vigente y «se vende», puros y con el reloj del SERVIDOR inyectado
 * (`nowMs`). La fecha local es la de `event.timezone` (pase: `season.timezone`); el reloj del comprador no cuenta.
 * En línea y (E7) en puerta: la misma función. Dinero en centavos enteros.
 *
 * ⛔ Ninguna llave de entorno: `CS_SALES_ENABLED` dejó de leerse; manda el interruptor guardado en la fila.
 */
import { eventWindow } from './event-stage.util';
import { dayToIso, todayInTz, zonedInstant } from './event-time.util';

export type PriceTier = 'early' | 'day';

/** Motivo de «no se está vendiendo» (los lee el panel y la página; vocabulario cerrado). */
export type SaleReason =
  | 'cancelled'
  | 'ended'
  | 'notAnnounced'
  | 'noPrice'
  | 'noDates'
  | 'notOpenYet'
  | 'closed'
  | 'switchOff'
  | 'notSaved'
  | 'soldOut'
  | 'noEdition'
  | 'noEvent';

export type SaleState = { selling: true } | { selling: false; reason: SaleReason };
const no = (reason: SaleReason): SaleState => ({ selling: false, reason });

export interface PricedEvent {
  timezone: string;
  earlyPriceCents: number | null;
  earlyLastDay: Date | null;
  entryPriceCents: number | null;
}
export interface PricedDay {
  date: Date;
  opensAt: string;
  closesAt: string;
  earlyPriceCents: number | null;
  entryPriceCents: number | null;
}
export interface SellableEvent extends PricedEvent {
  cancelledAt: Date | null;
  announceAt: Date | null;
  salesOpenAt: Date | null;
  salesCloseAt: Date | null;
  onlineSalesEnabled: boolean;
  isLegacy?: boolean;
}

/**
 * Precio vigente de un día: `early` si hay precio Early Bird, hoy < primer día del evento y (`earlyLastDay` vacío u
 * hoy ≤ `earlyLastDay`); si no, `day`. El día que se compra NO cambia el escalón: desde las 00:00 del primer día todo
 * se cobra a precio del día.
 */
export function dayPrice(ev: PricedEvent, days: readonly PricedDay[], day: PricedDay, nowMs: number): { tier: PriceTier; unitCents: number | null } {
  const early = day.earlyPriceCents ?? ev.earlyPriceCents;
  const firstDay = days.map((d) => dayToIso(d.date)).sort()[0];
  const today = todayInTz(nowMs, ev.timezone);
  const isEarly = early !== null && firstDay !== undefined && today < firstDay && (ev.earlyLastDay === null || today <= dayToIso(ev.earlyLastDay));
  return isEarly ? { tier: 'early', unitCents: early } : { tier: 'day', unitCents: day.entryPriceCents ?? ev.entryPriceCents };
}

/** ¿Sigue vendible este día? Solo mientras `ahora < closesAt` del propio día. */
export function dayIsOpen(ev: Pick<PricedEvent, 'timezone'>, day: Pick<PricedDay, 'date' | 'closesAt'>, nowMs: number): boolean {
  return nowMs < zonedInstant(dayToIso(day.date), day.closesAt, ev.timezone);
}

/**
 * «Se vende» del boleto del día (§1): interruptor «Venta en línea», evento anunciado y no cancelado, y
 * `salesOpenAt ≤ ahora < salesCloseAt`. La venta SIGUE durante el evento (hasta su fin). El motivo va del más útil al menos.
 */
export function eventSaleState(ev: SellableEvent, days: readonly PricedDay[], nowMs: number): SaleState {
  if (ev.cancelledAt) return no('cancelled');
  const { end } = eventWindow(ev, days);
  if (end !== null && nowMs >= end) return no('ended');
  if (ev.isLegacy || !ev.announceAt || ev.announceAt.getTime() > nowMs) return no('notAnnounced');
  if (days.length === 0) return no('noDates');
  if (days.every((d) => (d.entryPriceCents ?? ev.entryPriceCents) === null)) return no('noPrice');
  if (!ev.salesOpenAt || !ev.salesCloseAt) return no('noDates');
  if (nowMs < ev.salesOpenAt.getTime()) return no('notOpenYet');
  if (nowMs >= ev.salesCloseAt.getTime()) return no('closed');
  if (!ev.onlineSalesEnabled) return no('switchOff');
  return { selling: true };
}

/**
 * §11 «Comprar antes de abrir»: ignora SOLO el interruptor y `salesOpenAt` (boleto y temporada del pase). Anuncio,
 * cancelación, cierre, precio y cupo siguen mandando.
 */
export function ignoringSwitchAndOpening<T extends { onlineSalesEnabled: boolean; salesOpenAt: Date | null }>(x: T): T {
  return { ...x, onlineSalesEnabled: true, salesOpenAt: new Date(0) };
}

// ───────────────────────────── Pase anual (§3) ─────────────────────────────

export interface Edition {
  id: string;
  date: string; // primer día (ISO)
  dates: string[];
  venueName: string;
  announced: boolean;
  cancelled: boolean;
  timezone: string;
  lastDay: { date: Date; closesAt: string };
}

export interface EditionSource {
  id: string;
  isLegacy: boolean;
  passEligible: boolean;
  announceAt: Date | null;
  cancelledAt: Date | null;
  timezone: string;
  venueName: string;
  days: readonly { date: Date; closesAt: string }[];
}

/** Ediciones del año: eventos no legado, `passEligible`, con primer día en ese año; en orden de fecha. */
export function editionsOfYear(events: readonly EditionSource[], year: number, nowMs: number): Edition[] {
  const out: Edition[] = [];
  for (const e of events) {
    if (e.isLegacy || !e.passEligible || e.days.length === 0) continue;
    const days = [...e.days].sort((a, b) => dayToIso(a.date).localeCompare(dayToIso(b.date)));
    const first = dayToIso(days[0].date);
    if (Number(first.slice(0, 4)) !== year) continue;
    out.push({
      id: e.id,
      date: first,
      dates: days.map((d) => dayToIso(d.date)),
      venueName: e.venueName,
      announced: !!e.announceAt && e.announceAt.getTime() <= nowMs,
      cancelled: !!e.cancelledAt,
      timezone: e.timezone,
      lastDay: days[days.length - 1],
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Último día de venta del pase: `salesLastDay`; vacío = último día de la PRIMERA edición. Se deriva aunque esa edición
 * se cancele (no se alarga hasta la siguiente).
 */
export function lastSaleDay(season: { salesLastDay: Date | null }, editions: readonly Edition[]): string | null {
  if (season.salesLastDay) return dayToIso(season.salesLastDay);
  const first = editions[0];
  return first ? dayToIso(first.lastDay.date) : null;
}

/** ¿Seguimos dentro del último día? Explícito: entero en `season.timezone`. Derivado: hasta el `closesAt` de ese día. */
function withinLastDay(season: { salesLastDay: Date | null; timezone: string }, first: Edition, nowMs: number): boolean {
  if (season.salesLastDay) return todayInTz(nowMs, season.timezone) <= dayToIso(season.salesLastDay);
  return nowMs < zonedInstant(dayToIso(first.lastDay.date), first.lastDay.closesAt, first.timezone);
}

export function passSaleState(
  season: { onlineSalesEnabled: boolean; salesOpenAt: Date | null; salesLastDay: Date | null; timezone: string; capacity: number },
  editions: readonly Edition[],
  taken: number,
  nowMs: number,
): SaleState {
  const first = editions[0];
  // Primera edición cancelada ⇒ `noEdition`, aun sin abrir (§3, enmienda 4-bis).
  if (!first || !first.announced || first.cancelled) return no('noEdition');
  if (!season.salesOpenAt) return no('noDates');
  if (nowMs < season.salesOpenAt.getTime()) return no('notOpenYet');
  if (!withinLastDay(season, first, nowMs)) return no('closed');
  if (taken >= season.capacity) return no('soldOut');
  if (!season.onlineSalesEnabled) return no('switchOff');
  return { selling: true };
}
