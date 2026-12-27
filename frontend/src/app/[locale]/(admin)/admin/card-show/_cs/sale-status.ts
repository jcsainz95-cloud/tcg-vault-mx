/**
 * «Vendiendo ahora» o «No se está vendiendo: <motivo>» (§CARDSHOW-BOLETOS §1 y §3). Si el servidor manda `sale`, manda él.
 * Si no, se explica con los datos que ya trae, del motivo más útil al menos útil. No decide ninguna venta: solo la describe,
 * y nunca dice «Vendiendo ahora» sin `onlineSalesEnabled === true`.
 */
import type { CsEvent, CsSaleState } from '@/lib/api/card-show-events';
import type { CsPassSeason } from '@/lib/api/card-show-pass';
import { isoToLocalInput } from './shared';

export type SaleReason =
  | 'cancelled' | 'ended' | 'notAnnounced' | 'noPrice' | 'noDates' | 'notOpenYet' | 'closed' | 'switchOff'
  | 'notSaved' | 'soldOut' | 'noEdition' | 'other';
export type SaleStatus = { selling: true } | { selling: false; reason: SaleReason; openAt?: string };

const REASONS: readonly SaleReason[] = ['cancelled', 'ended', 'notAnnounced', 'noPrice', 'noDates', 'notOpenYet', 'closed', 'switchOff', 'notSaved', 'soldOut', 'noEdition'];
const no = (reason: SaleReason, openAt?: string): SaleStatus => ({ selling: false, reason, openAt });

function fromServer(sale: CsSaleState, openAt: string | null): SaleStatus {
  if (sale.selling) return { selling: true };
  const reason = REASONS.find((r) => r === sale.reason) ?? 'other';
  return no(reason, openAt ?? undefined);
}

export function eventSaleStatus(e: CsEvent, now: Date): SaleStatus {
  if (e.sale) return fromServer(e.sale, e.salesOpenAt);
  if (e.stage === 'cancelled') return no('cancelled');
  if (e.stage === 'ended') return no('ended');
  if (e.stage === 'draft' || e.stage === 'scheduled') return no('notAnnounced');
  if (e.entryPriceCents === null) return no('noPrice');
  if (!e.salesOpenAt || !e.salesCloseAt) return no('noDates');
  if (now.getTime() < Date.parse(e.salesOpenAt)) return no('notOpenYet', e.salesOpenAt);
  if (now.getTime() >= Date.parse(e.salesCloseAt)) return no('closed');
  if (e.onlineSalesEnabled !== true) return no('switchOff');
  return { selling: true };
}

/** `today` = `YYYY-MM-DD` en la zona de la temporada. */
export function passSaleStatus(s: CsPassSeason, now: Date): SaleStatus {
  if (!s.saved) return no('notSaved');
  if (s.sale) return fromServer(s.sale, s.salesOpenAt);
  const first = s.editions[0];
  // Primera edición cancelada ⇒ `noEdition`, aun sin abrir (enmienda 4-bis), como el servidor.
  if (!first || first.announced === false || first.cancelled) return no('noEdition');
  if (!s.salesOpenAt) return no('noDates');
  if (now.getTime() < Date.parse(s.salesOpenAt)) return no('notOpenYet', s.salesOpenAt);
  if (s.lastSaleDay && isoToLocalInput(now.toISOString()).slice(0, 10) > s.lastSaleDay) return no('closed');
  if (s.capacity !== null && s.sold + s.reserved >= s.capacity) return no('soldOut');
  if (s.onlineSalesEnabled !== true) return no('switchOff');
  return { selling: true };
}

/** Apertura propuesta (CSB-32): la mayor entre el 15-ene-2027 y hoy, a las 00:00 de la zona en que el panel lee la hora. */
export function proposedOpenAt(now: Date): string {
  const today = isoToLocalInput(now.toISOString()).slice(0, 10);
  return `${today > '2027-01-15' ? today : '2027-01-15'}T00:00`;
}

/** Propuesta de ventana de venta: abre según `proposedOpenAt` y cierra al fin del evento. Solo para lo que está vacío. */
export function proposedSalesWindow(e: CsEvent, now: Date = new Date()): { open?: string; close?: string } {
  if (e.isLegacy) return {};
  const last = e.days[e.days.length - 1];
  const end = last ? `${last.date.slice(0, 10)}T${last.closesAt.slice(0, 5)}` : undefined;
  const openProposal = proposedOpenAt(now);
  return {
    open: !e.salesOpenAt && (!end || openProposal < end) ? openProposal : undefined,
    close: !e.salesCloseAt ? end : undefined,
  };
}
