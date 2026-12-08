import { dayToIso, zonedInstant } from './event-time.util';

/**
 * event-stage.util.ts — §CARDSHOW-EVENTOS §2.1. La etapa SE CALCULA (no hay columna de estado). Pura y con el reloj
 * inyectado (`nowMs`) para medir cada borde.
 */
export type EventStage = 'cancelled' | 'draft' | 'scheduled' | 'announced' | 'on_sale' | 'live' | 'ended';

export interface StageEvent {
  cancelledAt: Date | null;
  announceAt: Date | null;
  salesOpenAt: Date | null;
  salesCloseAt: Date | null;
  timezone: string;
  isLegacy?: boolean;
}
export interface StageDay {
  date: Date;
  opensAt: string;
  closesAt: string;
}

/** `inicio` = apertura del primer día; `fin` = cierre del último (instantes UTC en ms). Sin días ⇒ nulos. */
export function eventWindow(ev: Pick<StageEvent, 'timezone'>, days: readonly StageDay[]): { start: number | null; end: number | null } {
  if (days.length === 0) return { start: null, end: null };
  const sorted = [...days].sort((a, b) => dayToIso(a.date).localeCompare(dayToIso(b.date)));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return {
    start: zonedInstant(dayToIso(first.date), first.opensAt, ev.timezone),
    end: zonedInstant(dayToIso(last.date), last.closesAt, ev.timezone),
  };
}

export function computeStage(ev: StageEvent, days: readonly StageDay[], nowMs: number, salesEnabled: boolean): EventStage {
  if (ev.cancelledAt) return 'cancelled';
  if (!ev.announceAt) return 'draft';
  if (ev.announceAt.getTime() > nowMs) return 'scheduled';
  const { start, end } = eventWindow(ev, days);
  if (end !== null && nowMs > end) return 'ended';
  if (start !== null && nowMs >= start) return 'live';
  if (
    salesEnabled &&
    ev.salesOpenAt &&
    ev.salesCloseAt &&
    ev.salesOpenAt.getTime() <= nowMs &&
    nowMs < ev.salesCloseAt.getTime() &&
    (start === null || nowMs < start)
  ) {
    return 'on_sale';
  }
  return 'announced';
}

/** «Evento vigente»: no legado, no cancelado, con `announceAt ≤ ahora ≤ fin` (§2.1). */
export function isCurrentEvent(ev: StageEvent, days: readonly StageDay[], nowMs: number): boolean {
  if (ev.isLegacy || ev.cancelledAt || !ev.announceAt) return false;
  if (ev.announceAt.getTime() > nowMs) return false;
  const { end } = eventWindow(ev, days);
  return end === null ? true : nowMs <= end;
}
