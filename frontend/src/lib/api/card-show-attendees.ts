/**
 * «Asistentes» de un evento y su descarga (API_CONTRACT_CARDSHOW_BOLETOS §11), solo `super_admin`. ⛔ Datos personales: se
 * copian SOLO los campos que el contrato nombra; aunque el servidor mandara correo, celular, id o código, no pasan de aquí.
 */
import { apiRequest, requestBlob, type BlobResponse } from '../api-client';
import { config } from '../config';
import type { CsCsvPurpose } from './card-show-events';

export interface CsAttendeeFilters {
  kind: 'day' | 'pass';
  dayId?: string;
  tier?: 'early' | 'day';
  origin?: 'online' | 'door';
  arrived?: 'yes' | 'no';
  q?: string;
}
export interface CsAttendee {
  attendee: string;
  isMinor: boolean;
  date: string | null;
  tier: 'early' | 'day' | null;
  priceCents: number;
  origin: 'online' | 'door';
  paymentMethod: string;
  arrivals: string[];
  used: number | null;
  entries: number | null;
  order: { number: string; buyerName: string };
}
export interface CsAttendeePage { total: number; page: number; pageSize: number; items: CsAttendee[] }

const only = (i: CsAttendee): CsAttendee => ({
  attendee: i.attendee, isMinor: i.isMinor === true, date: i.date, tier: i.tier, priceCents: i.priceCents, origin: i.origin,
  paymentMethod: i.paymentMethod, arrivals: Array.isArray(i.arrivals) ? i.arrivals : [], used: i.used, entries: i.entries,
  order: { number: i.order.number, buyerName: i.order.buyerName },
});

const base = (eventId: string) => `/admin/card-show/events/${eventId}/attendees`;
const clean = (f: CsAttendeeFilters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '')) as Record<string, string>;

export async function listCsAttendees(eventId: string, f: CsAttendeeFilters, page: number): Promise<CsAttendeePage> {
  if (config.useMocks) return { total: 0, page, pageSize: 50, items: [] };
  const raw = await apiRequest<CsAttendeePage>(base(eventId), { query: { ...clean(f), page } });
  return { total: raw.total, page: raw.page, pageSize: raw.pageSize, items: raw.items.map(only) };
}

export function exportCsAttendeesCsv(eventId: string, f: CsAttendeeFilters, purpose: CsCsvPurpose, purposeNote?: string): Promise<BlobResponse> {
  return requestBlob(`${base(eventId)}/export.csv`, { query: { ...clean(f), purpose, ...(purposeNote ? { purposeNote } : {}) } });
}
