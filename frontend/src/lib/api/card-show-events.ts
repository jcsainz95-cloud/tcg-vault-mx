/**
 * Cliente del módulo Card Show del panel (super_admin) — API_CONTRACT_CARDSHOW_EVENTOS.md §3.1 y §3.2
 * (entrega 1: eventos, contactos, ajuste de WhatsApp). Dinero SIEMPRE en centavos enteros; la pantalla
 * muestra pesos y convierte al escribir (`pesosToCents`). El frontend nunca calcula resultados: pinta
 * `summary.result` tal cual lo manda el servidor.
 *
 * ⚠️ FORMAS ASUMIDAS: el contrato fija rutas y campos del modelo (§1) pero no cada envoltorio; los tipos de
 * aquí son la lectura del frontend y se reconcilian con el backend en una sola archivo.
 */
import { apiRequest, requestBlob, type BlobResponse } from '../api-client';
import { config } from '../config';

export type CsStage = 'cancelled' | 'draft' | 'scheduled' | 'announced' | 'on_sale' | 'live' | 'ended';
export type CsPaymentMethod = 'transfer' | 'cash' | 'card' | 'other';
export type CsExpenseCategory = 'venue' | 'prizes' | 'staff' | 'advertising' | 'other';
export type CsContactType = 'attendee' | 'merchant' | 'sponsor';
/** CSR-5/8: tipo con el que se registró en «Avísame» (`null` ⇒ «Sin tipo»). En el filtro, `none` = sin tipo. */
export type CsNotifyKind = 'attendee' | 'vendor' | 'sponsor';
export type CsNotifyKindFilter = CsNotifyKind | 'none';
export type CsFollowUpStatus = 'none' | 'contacted' | 'closed';
export type CsNotices = 'yes' | 'unsubscribed' | 'no_email';
export type CsCsvPurpose = 'notices' | 'vendor_followup' | 'event_logistics' | 'other';

export interface CsEventListItem {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  venueName: string | null;
  stage: CsStage;
  isLegacy: boolean;
  firstDate: string | null;
  lastDate: string | null;
  /** Nombres reales del backend (`CardShowEventsService.list`). */
  kpis?: { tables: number; sponsorships: number; tournaments: number; ticketsSold: number };
}

export interface CsDay { id?: string; date: string; opensAt: string; closesAt: string }

export interface CsTournament {
  id: string;
  /** `null` tras duplicar un evento (los días no se copian): hay que elegirlo antes de anunciar. */
  dayId: string | null;
  game: string;
  name: string;
  format: string | null;
  startsAt: string;
  priceCents: number;
  capacity: number | null;
  requiresPlayerId: boolean;
  minorsPolicy: 'with_guardian' | 'adults_only';
  prizesText: string | null;
  prizePlannedCostCents: number | null;
  active: boolean;
  sortOrder: number;
}

export interface CsTable {
  number: number;
  priceCents: number;
  contactId: string | null;
  contactName?: string | null;
  state?: 'free' | 'reserved' | 'paid';
  paidAt: string | null;
  paymentMethod: CsPaymentMethod | null;
}

export interface CsSponsorship {
  id: string;
  contactId: string;
  contactName?: string | null;
  label: string | null;
  amountCents: number;
  paidAt: string | null;
  paymentMethod: CsPaymentMethod | null;
  showOnPage: boolean;
  /** Logo ya subido (entrega 2; el contrato guarda `logoKey` y el servidor lo expone como URL). */
  logoUrl?: string | null;
}

export interface CsExpense {
  id: string;
  category: CsExpenseCategory;
  detail: string;
  plannedCents: number;
  paidCents: number | null;
  paidAt: string | null;
}

export interface CsRule { q: string; a: string; visible: boolean }

/** Estado de venta que manda el servidor. Si no viene, la pantalla lo explica con los datos del evento (`_cs/sale-status.ts`). */
export interface CsSaleState { selling: boolean; reason?: string }

export interface CsEvent {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  venueName: string | null;
  venueArea: string | null;
  venueAddress: string | null;
  stage: CsStage;
  isLegacy: boolean;
  announceAt: string | null;
  salesOpenAt: string | null;
  salesCloseAt: string | null;
  entryName: string;
  entryNote: string | null;
  /** «Precio del día» (§CARDSHOW-BOLETOS §1). */
  entryPriceCents: number | null;
  /** `null` = sin Early Bird. */
  earlyPriceCents?: number | null;
  /** `YYYY-MM-DD`; `null` = hasta un día antes del primer día. */
  earlyLastDay?: string | null;
  /** «Cuenta para el Pase anual» (nace encendido). */
  passEligible?: boolean;
  /** Interruptor «Venta en línea» (§11): se cambia con `PATCH` + `version`. */
  onlineSalesEnabled?: boolean;
  sale?: CsSaleState;
  /** Cupo POR DÍA (vacío = sin cupo). */
  entryCapacity: number | null;
  maxPerOrder: number;
  doorCardEnabled: boolean;
  cashEnabled: boolean;
  tablePriceCents: number | null;
  rulesJson: CsRule[];
  version: number;
  days: CsDay[];
  tournaments: CsTournament[];
  tables: CsTable[];
  sponsorships: CsSponsorship[];
  expenses: CsExpense[];
}

export type CsEventPatch = Partial<
  Pick<CsEvent, 'name' | 'shortName' | 'venueName' | 'venueArea' | 'venueAddress' | 'announceAt' | 'salesOpenAt' | 'salesCloseAt' | 'entryName' | 'entryNote' | 'entryPriceCents' | 'earlyPriceCents' | 'earlyLastDay' | 'passEligible' | 'onlineSalesEnabled' | 'entryCapacity' | 'maxPerOrder' | 'doorCardEnabled' | 'cashEnabled' | 'rulesJson'>
>;

export interface CsResult {
  ticketsCardCents: number;
  ticketsCashCents: number;
  tablesCents: number;
  sponsorshipsCents: number;
  shortfallCents: number;
  incomeCents: number;
  expensesCents: number;
  cardFeeCents: number;
  cardFeeEstimated: boolean;
  resultCents: number;
  keepPer100: number | null;
  plannedUnpaidCents: number;
}

export interface CsSummary {
  stage: CsStage;
  kpis: { entriesSold?: number; tournamentEntries?: number; tablesPaid?: number; tablesTotal?: number; tablesFree?: number; tablesReserved?: number; sponsorships?: number };
  result: CsResult;
  checklist: { key: string; done: boolean; blocking: boolean }[];
  followUpsDue: number;
}

export interface CsFollowUp {
  status: CsFollowUpStatus;
  /** Alias de `status` (el servidor manda los dos). */
  state?: CsFollowUpStatus;
  /** Fecha (ISO) de la última nota, si hay. */
  lastNoteAt?: string | null;
  followUpOn?: string | null;
  due?: boolean;
  closedBy?: 'table' | 'sponsorship' | null;
}

export interface CsContactListItem {
  id: string;
  name: string;
  brand: string | null;
  types: CsContactType[];
  /** CSR-8: tipo de registro en «Avísame»; ausente o `null` ⇒ «Sin tipo». */
  kind?: CsNotifyKind | null;
  email: string | null;
  phone: string | null;
  notAsked: string[];
  events: { id: string; shortName: string }[];
  notices: CsNotices;
  followUp?: CsFollowUp;
  /** ISO del primer registro (null si no hay). */
  firstRegisteredAt: string | null;
}

/** Orden de la lista y del CSV (§CS-CONTACTOS-ORDEN): `recent` = `firstRegisteredAt` desc (default), `name` = A-Z. */
export const CS_CONTACT_SORT_VALUES = ['recent', 'name'] as const;
export type CsContactSort = (typeof CS_CONTACT_SORT_VALUES)[number];

export interface CsContactFilters {
  sort?: CsContactSort;
  type?: CsContactType;
  kind?: CsNotifyKindFilter;
  eventId?: string;
  inAll?: boolean;
  notices?: 'yes' | 'no';
  followUp?: 'due';
  q?: string;
  page?: number;
}

/** Registros del Card Show de dic-2026 (`card-show-contacts.service.ts`): `lead` (visitante/vendedor/patrocinador) o `signup` (preinscripción). */
export interface CsLegacyEntry {
  kind: 'lead' | 'signup' | string;
  type?: 'visitor' | 'merchant' | 'sponsor' | string;
  interest?: string | null;
  raffle?: boolean;
  isMinor?: boolean;
  name?: string;
  preRegistration?: { game: string; day: string };
  createdAt?: string;
  arrival?: string;
}

/** Estado de una compra en la ficha. Opcional y abierto: sin él, o con uno desconocido, no se pinta sufijo. */
export type CsPurchaseStatus = 'paid' | 'refunded' | 'disputed' | 'cancelled' | (string & {});

export interface CsContactEventHistory {
  event: { id: string; shortName: string };
  purchases: {
    number: string;
    date: string;
    channel: 'online' | 'door';
    paymentMethod: 'card' | 'cash' | null;
    totalCents: number;
    status?: CsPurchaseStatus;
    attendees: { name: string; isMinor: boolean; entry: boolean; tournaments: string[]; arrived: boolean | null }[];
  }[];
  legacy: CsLegacyEntry[];
  tables: { number: number; paid: boolean }[];
  sponsorships: { label: string | null; amountCents: number; paid: boolean }[];
  followUp: CsFollowUp;
  notes: CsNote[];
}

export interface CsNote { text: string; followUpOn: string | null; author: string; createdAt: string }

/** Un Pase anual comprado por el contacto (§CARDSHOW-BOLETOS §11): no es de ningún evento. */
export interface CsContactPass {
  number: string;
  date: string;
  totalCents: number;
  paymentMethod: string | null;
  status?: CsPurchaseStatus;
  holders: { name: string; used: number; entries: number }[];
}
export interface CsContactDetail {
  id: string;
  firstName: string;
  lastName: string | null;
  brand: string | null;
  email: string | null;
  phone: string | null;
  types: CsContactType[];
  notAsked: string[];
  notices: CsNotices;
  noticesUnsubscribedAt?: string | null;
  events: CsContactEventHistory[];
  /** Registros fuera de toda ventana de evento (interesado en el próximo); vacío si no hay. */
  interestedInNext: CsLegacyEntry[];
  passes?: CsContactPass[];
}

export interface CsNewContact { firstName: string; lastName?: string; brand?: string; email?: string; phone?: string; isMerchant?: boolean; isSponsor?: boolean }

const BASE = '/admin/card-show';

/** `"1250.50"` → `125050`; vacío o inválido → `null`. Solo para lo que teclea el dueño, nunca para precios del servidor. */
export function pesosToCents(v: string): number | null {
  const s = v.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [i, d = ''] = s.split('.');
  return Number(i) * 100 + Number((d + '00').slice(0, 2));
}
export function centsToPesos(c: number | null | undefined): string {
  if (c == null) return '';
  const w = Math.floor(c / 100);
  const r = c % 100;
  return r === 0 ? String(w) : `${w}.${String(r).padStart(2, '0')}`;
}

/** Modo MOCKS: un evento de prueba para recorrer el panel en un navegador (Playwright). Datos inventados. */
const MOCK_CS_EVENT: CsEvent = {
  id: 'cs-mock-event', slug: '2027-04', name: 'Card Show de prueba', shortName: 'Prueba', venueName: 'Sede de prueba', venueArea: null, venueAddress: null,
  stage: 'announced', isLegacy: false, announceAt: '2027-01-09T18:00:00Z', salesOpenAt: null, salesCloseAt: null, entryName: 'Entrada general', entryNote: null,
  entryPriceCents: null, earlyPriceCents: null, earlyLastDay: null, passEligible: true, onlineSalesEnabled: false, entryCapacity: null, maxPerOrder: 10,
  doorCardEnabled: true, cashEnabled: true, tablePriceCents: null, rulesJson: [], version: 1,
  days: [{ id: 'cs-mock-d1', date: '2027-04-17', opensAt: '10:00', closesAt: '19:00' }, { id: 'cs-mock-d2', date: '2027-04-18', opensAt: '10:00', closesAt: '18:00' }],
  tournaments: [], tables: [], sponsorships: [], expenses: [],
};
let mockEvent: CsEvent = MOCK_CS_EVENT;

export async function listCsEvents(): Promise<CsEventListItem[]> {
  if (config.useMocks) {
    const { id, slug, name, shortName, venueName, stage, isLegacy, days } = mockEvent;
    return [{ id, slug, name, shortName, venueName, stage, isLegacy, firstDate: days[0]?.date ?? null, lastDate: days[days.length - 1]?.date ?? null }];
  }
  const raw = await apiRequest<CsEventListItem[] | { items?: CsEventListItem[]; data?: CsEventListItem[] }>(`${BASE}/events`);
  return Array.isArray(raw) ? raw : (raw.items ?? raw.data ?? []);
}
export const getCsEvent = (id: string): Promise<CsEvent> =>
  config.useMocks && id === MOCK_CS_EVENT.id ? Promise.resolve(mockEvent) : apiRequest<CsEvent>(`${BASE}/events/${id}`);
export const createCsEvent = (body: { name: string; shortName: string }) => apiRequest<CsEvent>(`${BASE}/events`, { method: 'POST', body });
export const patchCsEvent = (id: string, body: CsEventPatch & { version: number }): Promise<CsEvent> => {
  if (config.useMocks && id === MOCK_CS_EVENT.id) {
    mockEvent = { ...mockEvent, ...body, version: body.version + 1 };
    return Promise.resolve(mockEvent);
  }
  return apiRequest<CsEvent>(`${BASE}/events/${id}`, { method: 'PATCH', body });
};
export const duplicateCsEvent = (id: string) => apiRequest<CsEvent>(`${BASE}/events/${id}/duplicate`, { method: 'POST', body: {} });
export const putCsDays = (id: string, days: CsDay[]) => apiRequest<CsDay[]>(`${BASE}/events/${id}/days`, { method: 'PUT', body: { days } });
export const getCsSummary = (id: string): Promise<CsSummary> => {
  if (config.useMocks && id === MOCK_CS_EVENT.id) {
    return Promise.resolve({
      stage: mockEvent.stage, kpis: {}, checklist: [], followUpsDue: 0,
      result: { ticketsCardCents: 0, ticketsCashCents: 0, tablesCents: 0, sponsorshipsCents: 0, shortfallCents: 0, incomeCents: 0, expensesCents: 0, cardFeeCents: 0, cardFeeEstimated: false, resultCents: 0, keepPer100: null, plannedUnpaidCents: 0 },
    });
  }
  return apiRequest<CsSummary>(`${BASE}/events/${id}/summary`);
};

export type CsTournamentInput = Partial<Omit<CsTournament, 'id' | 'sortOrder'>>;
export const createCsTournament = (id: string, body: CsTournamentInput) => apiRequest<CsTournament>(`${BASE}/events/${id}/tournaments`, { method: 'POST', body });
export const patchCsTournament = (id: string, tid: string, body: CsTournamentInput) => apiRequest<CsTournament>(`${BASE}/events/${id}/tournaments/${tid}`, { method: 'PATCH', body });
export const deleteCsTournament = (id: string, tid: string) => apiRequest<void>(`${BASE}/events/${id}/tournaments/${tid}`, { method: 'DELETE' });

export const putCsTables = (id: string, body: { count: number; priceCents: number }) => apiRequest<CsTable[]>(`${BASE}/events/${id}/tables`, { method: 'PUT', body });
export interface CsTablePatch { contactId?: string | null; priceCents?: number; paid?: boolean; paidOn?: string; paymentMethod?: CsPaymentMethod }
export const patchCsTable = (id: string, n: number, body: CsTablePatch) => apiRequest<CsTable>(`${BASE}/events/${id}/tables/${n}`, { method: 'PATCH', body });

export interface CsSponsorshipInput { contactId?: string; label?: string; amountCents?: number; paid?: boolean; paidOn?: string; paymentMethod?: CsPaymentMethod; showOnPage?: boolean }
export const createCsSponsorship = (id: string, body: CsSponsorshipInput) => apiRequest<CsSponsorship>(`${BASE}/events/${id}/sponsorships`, { method: 'POST', body });
export const patchCsSponsorship = (id: string, sid: string, body: CsSponsorshipInput) => apiRequest<CsSponsorship>(`${BASE}/events/${id}/sponsorships/${sid}`, { method: 'PATCH', body });
export const deleteCsSponsorship = (id: string, sid: string) => apiRequest<void>(`${BASE}/events/${id}/sponsorships/${sid}`, { method: 'DELETE' });

export interface CsExpenseInput { category?: CsExpenseCategory; detail?: string; plannedCents?: number; paidCents?: number; paidOn?: string }
export const createCsExpense = (id: string, body: CsExpenseInput) => apiRequest<CsExpense>(`${BASE}/events/${id}/expenses`, { method: 'POST', body });
export const patchCsExpense = (id: string, xid: string, body: CsExpenseInput) => apiRequest<CsExpense>(`${BASE}/events/${id}/expenses/${xid}`, { method: 'PATCH', body });
export const deleteCsExpense = (id: string, xid: string) => apiRequest<void>(`${BASE}/events/${id}/expenses/${xid}`, { method: 'DELETE' });

export interface CsSettings { whatsapp: string | null }
export const getCsSettings = () => apiRequest<CsSettings>(`${BASE}/settings`);
export const putCsSettings = (body: Partial<CsSettings>) => apiRequest<CsSettings>(`${BASE}/settings`, { method: 'PUT', body });
/** CSR-26: el interruptor de Jakomi es el dial `cardShowJakomiCollab` de `/admin/settings` (default `true`; ausente ⇒ `true`). */
export const getCsJakomiCollab = async (): Promise<boolean> =>
  (await apiRequest<{ cardShowJakomiCollab?: boolean }>('/admin/settings')).cardShowJakomiCollab !== false;
export const putCsJakomiCollab = async (v: boolean): Promise<boolean> =>
  (await apiRequest<{ cardShowJakomiCollab?: boolean }>('/admin/settings', { method: 'PUT', body: { cardShowJakomiCollab: v } })).cardShowJakomiCollab ?? v;

function contactQuery(f: CsContactFilters) {
  return {
    sort: f.sort,
    type: f.type,
    kind: f.kind,
    eventId: f.eventId,
    inAll: f.inAll ? 'true' : undefined,
    notices: f.notices,
    followUp: f.followUp,
    q: f.q,
    page: f.page,
  };
}
/**
 * Modo MOCKS (Playwright/dev): tres contactos de prueba con fechas de registro distintas, para que el orden `recent` y `name`
 * se puedan medir en un navegador (§CS-CONTACTOS-ORDEN). Mismo comparador que el contrato: `recent` = fecha desc, `id` asc;
 * `name` = A-Z, `id` asc. Datos de relleno obvios, sin PII.
 */
const MOCK_CS_CONTACTS: CsContactListItem[] = [
  ['cs-mock-1', 'Alfa Prueba', '2026-11-02T18:00:00.000Z'],
  ['cs-mock-2', 'Zeta Prueba', '2026-12-06T18:00:00.000Z'],
  ['cs-mock-3', 'Beta Prueba', '2026-11-20T18:00:00.000Z'],
].map(([id, name, firstRegisteredAt]) => ({
  id, name, brand: null, types: ['attendee'], kind: 'attendee', email: null, phone: null, notAsked: ['email', 'phone'],
  events: [], notices: 'no_email', firstRegisteredAt,
}));
/** M-4: el mock respeta los filtros del contrato que tienen sentido con sus datos (los tres son asistentes sin evento ni seguimiento). */
function mockCsContacts(f: CsContactFilters): CsContactListItem[] {
  const { sort } = f;
  const q = f.q?.trim().toLowerCase();
  const byId = (a: CsContactListItem, b: CsContactListItem) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const kept = MOCK_CS_CONTACTS.filter(
    (c) =>
      (!q || c.name.toLowerCase().includes(q)) &&
      (!f.type || c.types.includes(f.type)) &&
      (!f.kind || (f.kind === 'none' ? !c.kind : c.kind === f.kind)) &&
      (!f.eventId || c.events.some((e) => e.id === f.eventId)) &&
      (!f.inAll || c.events.length > 0) &&
      (!f.notices || (f.notices === 'yes') === (c.notices === 'yes')) &&
      (!f.followUp || !!c.followUp),
  );
  return kept.sort((a, b) =>
    sort === 'name'
      ? a.name.localeCompare(b.name) || byId(a, b)
      : (b.firstRegisteredAt ?? '').localeCompare(a.firstRegisteredAt ?? '') || byId(a, b),
  );
}
export async function listCsContacts(f: CsContactFilters = {}): Promise<{ total: number; items: CsContactListItem[] }> {
  if (config.useMocks) {
    const items = mockCsContacts(f);
    return { total: items.length, items };
  }
  const raw = await apiRequest<{ total?: number; items?: CsContactListItem[] }>(`${BASE}/contacts`, { query: contactQuery(f) });
  const items = raw?.items ?? [];
  return { total: raw?.total ?? items.length, items };
}
/** M-4: la ficha abre en modo mock para los contactos de prueba (misma fuente que la lista). */
function mockCsContactDetail(id: string): CsContactDetail | null {
  const c = MOCK_CS_CONTACTS.find((x) => x.id === id);
  if (!c) return null;
  const [firstName, ...rest] = c.name.split(' ');
  return {
    id: c.id, firstName, lastName: rest.join(' ') || null, brand: c.brand, email: c.email, phone: c.phone,
    types: c.types, notAsked: c.notAsked, notices: c.notices, events: [], interestedInNext: [],
  };
}
export async function getCsContact(id: string): Promise<CsContactDetail> {
  if (config.useMocks) {
    const d = mockCsContactDetail(id);
    if (d) return d;
  }
  return apiRequest<CsContactDetail>(`${BASE}/contacts/${id}`);
}
export const createCsContact = (body: CsNewContact) => apiRequest<CsContactDetail>(`${BASE}/contacts`, { method: 'POST', body });
export const addCsNote = (id: string, body: { eventId: string; text: string; followUpOn?: string }) => apiRequest<CsNote>(`${BASE}/contacts/${id}/notes`, { method: 'POST', body });
export const unsubscribeCsContact = (id: string) => apiRequest<void>(`${BASE}/contacts/${id}/unsubscribe`, { method: 'POST', body: {} });
export function exportCsContactsCsv(f: CsContactFilters, purpose: CsCsvPurpose, purposeNote?: string): Promise<BlobResponse> {
  return requestBlob(`${BASE}/contacts/export.csv`, { query: { ...contactQuery({ ...f, page: undefined }), purpose, purposeNote } });
}
