/**
 * Cliente PÚBLICO de la página del Card Show (API_CONTRACT_CARDSHOW_EVENTOS.md §3.4, entrega 2):
 * `GET /card-show/page`, `POST /card-show/notify`, `POST /card-show/notices/unsubscribe`.
 *
 * ⛔ No usa `api-client.ts` (añade `Authorization` y refresh de sesión): son endpoints `@Public`.
 * El frontend NO calcula nada de dinero ni de cupo: pinta `priceCents`/`left` tal cual los manda el servidor.
 *
 * FORMAS: exactas de `docs/API_CONTRACT_CARDSHOW_E2_FORMAS.md` §1 (`venue` objeto, `days`, torneos con `date`, `faq`,
 * `recap.winners[].tournamentName`, `recap.dates[]`). Sin variantes: lo que no encaja se descarta, nunca se inventa
 * (en E1 un precio inventado dio «MX$NaN»).
 */
import { config } from '../config';
import { CardShowApiError } from '../card-show-api';

/** Las imágenes llegan como ruta relativa al origen (`/api/v1/card-show/images/<key>`): se antepone el origen de la API. */
export function assetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//.test(path)) return path;
  try {
    return new URL(config.apiBaseUrl).origin + (path.startsWith('/') ? path : `/${path}`);
  } catch {
    return path;
  }
}

export type CsPageStage = 'before' | 'on_sale' | 'live' | 'after';
export type CsPageSectionId = 'hero' | 'partners' | 'when' | 'entry' | 'tournaments' | 'vendors' | 'faq';
export const CS_PAGE_SECTION_IDS: readonly CsPageSectionId[] = ['hero', 'partners', 'when', 'entry', 'tournaments', 'vendors', 'faq'];
/** `null` = sin cupo; número exacto solo si ≤ 10; si no, `"available"` (§3.4). */
export type CsLeft = null | number | 'available';

export interface CsPubDay { date: string; opensAt: string; closesAt: string }
export interface CsPubVenue { name: string; area: string | null; address: string | null }
export interface CsPubEntry {
  name: string;
  note: string | null;
  /** Precio VIGENTE (el servidor decide cuál es). */
  priceCents: number | null;
  left: CsLeft;
  /** §12.1 b): `left` 0 por compras sin pagar, con lugares aún sin vender. */
  pending: boolean;
  /** §CARDSHOW-BOLETOS §5: cuál es el vigente, el precio del día y hasta cuándo dura el Early Bird. */
  tier: 'early' | 'day' | null;
  dayPriceCents: number | null;
  earlyLastDay: string | null;
  /** Por qué no se vende (solo con `onSale=false`, §5). Ausente ⇒ `null`. */
  reason: string | null;
}
export interface CsPubPassEdition { dates: string[]; venueName: string | null; cancelled: boolean }
/** Pase anual tal cual lo manda el servidor; solo trae ediciones anunciadas. */
export interface CsPubPass {
  year: number;
  selling: boolean;
  /** Motivo del servidor cuando no se vende (`soldOut`, `closed`, `switchOff`…). */
  reason: string | null;
  unitCents: number | null;
  left: number | null;
  pending: boolean;
  entries: number;
  earlyMinutes: number | null;
  lastSaleDay: string | null;
  /** «N ediciones más»: lo calcula el servidor (§3); la pantalla no resta. */
  moreEditions: number | null;
  editions: CsPubPassEdition[];
}
export interface CsPubTournament {
  id: string;
  name: string;
  game: string | null;
  format: string | null;
  /** `YYYY-MM-DD` del día del torneo si el servidor lo manda; si no, solo se pinta la hora. */
  date: string | null;
  startsAt: string | null;
  priceCents: number | null;
  left: CsLeft;
  minorsPolicy: 'with_guardian' | 'adults_only';
  prizesText: string | null;
}
export interface CsPubPartner { name: string; logoUrl: string | null }
export interface CsPubFaq { q: string; a: string }
export interface CsPubEvent {
  slug: string;
  name: string;
  venue: CsPubVenue;
  days: CsPubDay[];
  entry: CsPubEntry;
  tournaments: CsPubTournament[];
  onSale: boolean;
  salesOpenAt: string | null;
  tablesPaid: number;
  tablesLeft: number;
  partners: CsPubPartner[];
  vendors: string[];
  faq: CsPubFaq[];
  /** Portada ya con el origen de la API antepuesto; `null` ⇒ fallback del front. */
  heroImageUrl: string | null;
}
export interface CsPubSectionTexts {
  eyebrow?: string;
  title?: string;
  titleAccent?: string;
  lede?: string;
  howToArrive?: string[];
}
export interface CsPubSection { id: CsPageSectionId; visible: boolean; texts: CsPubSectionTexts }
export interface CsPubWinner { tournament: string | null; place: number | null; name: string }
export interface CsPubRecap { name: string; dates: string[]; attendees: number | null; tournaments: number | null; tables: number | null; winners: CsPubWinner[] }
export interface CsPublicPage {
  stage: CsPageStage;
  headerTab: boolean;
  contact: { whatsapp: string | null; email: string };
  event: CsPubEvent | null;
  sections: CsPubSection[];
  notifyOpen: boolean;
  recap: CsPubRecap | null;
  pass: CsPubPass | null;
  /** CSR-15: `jakomi=false` ⇒ el lockup se reduce a «TCG HUNT» y no hay mención ni logo de Jakomi. Ausente ⇒ `true` (default del contrato). */
  brand: { jakomi: boolean };
}

export const CS_DEFAULT_EMAIL = 'contacto@tcghunt.mx';

/** Sin respuesta del servidor: página neutra, sin evento, sin formulario y sin pestaña. Nada inventado. */
export const CS_EMPTY_PAGE: CsPublicPage = {
  stage: 'before',
  headerTab: false,
  contact: { whatsapp: null, email: CS_DEFAULT_EMAIL },
  event: null,
  sections: [],
  notifyOpen: false,
  recap: null,
  pass: null,
  brand: { jakomi: true },
};

/* ───────── lectura defensiva ───────── */
type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const hhmm = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 5) : '');

function parseLeft(v: unknown): CsLeft {
  if (v === 'available') return 'available';
  const n = int(v);
  return n === null ? null : Math.max(0, n);
}

function parseSectionId(v: unknown): CsPageSectionId | null {
  return typeof v === 'string' && (CS_PAGE_SECTION_IDS as readonly string[]).includes(v) ? (v as CsPageSectionId) : null;
}

export function parseSectionTexts(v: unknown): CsPubSectionTexts {
  if (!isRec(v)) return {};
  const out: CsPubSectionTexts = {};
  for (const k of ['eyebrow', 'title', 'titleAccent', 'lede'] as const) {
    const s = str(v[k]);
    if (s) out[k] = s;
  }
  const how = list(v.howToArrive).map(str).filter((s): s is string => s !== null);
  if (how.length > 0) out.howToArrive = how;
  return out;
}

export function parseSections(raw: unknown): CsPubSection[] {
  const seen = new Set<CsPageSectionId>();
  const out: CsPubSection[] = [];
  for (const s of list(raw)) {
    if (!isRec(s)) continue;
    const id = parseSectionId(s.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, visible: s.visible !== false, texts: parseSectionTexts(s.texts) });
  }
  return out;
}

function parseEvent(raw: unknown): CsPubEvent | null {
  if (!isRec(raw)) return null;
  const name = str(raw.name);
  if (!name) return null;
  const v = isRec(raw.venue) ? raw.venue : {};
  const venue: CsPubVenue = { name: str(v.name) ?? '', area: str(v.area), address: str(v.address) };
  const entry = isRec(raw.entry) ? raw.entry : {};
  return {
    slug: str(raw.slug) ?? '',
    name,
    venue,
    days: list(raw.days)
      .filter(isRec)
      .map((d) => ({ date: (str(d.date) ?? '').slice(0, 10), opensAt: hhmm(d.opensAt), closesAt: hhmm(d.closesAt) }))
      .filter((d) => d.date !== ''),
    entry: {
      name: str(entry.name) ?? 'Entrada general',
      note: str(entry.note),
      priceCents: int(entry.priceCents),
      left: parseLeft(entry.left),
      pending: entry.pending === true,
      tier: entry.tier === 'early' || entry.tier === 'day' ? entry.tier : null,
      dayPriceCents: int(entry.dayPriceCents),
      earlyLastDay: str(entry.earlyLastDay)?.slice(0, 10) ?? null,
      reason: str(entry.reason),
    },
    tournaments: list(raw.tournaments)
      .filter(isRec)
      .map((t, i) => ({
        id: str(t.id) ?? `t${i}`,
        name: str(t.name) ?? '',
        game: str(t.game),
        format: str(t.format),
        date: str(t.date),
        startsAt: str(t.startsAt) ? hhmm(t.startsAt) : null,
        priceCents: int(t.priceCents),
        left: parseLeft(t.left),
        minorsPolicy: t.minorsPolicy === 'adults_only' ? ('adults_only' as const) : ('with_guardian' as const),
        prizesText: str(t.prizesText),
      }))
      .filter((t) => t.name !== ''),
    onSale: raw.onSale === true,
    salesOpenAt: str(raw.salesOpenAt),
    tablesPaid: int(raw.tablesPaid) ?? 0,
    tablesLeft: int(raw.tablesLeft) ?? 0,
    partners: list(raw.partners)
      .filter(isRec)
      .map((p) => ({ name: str(p.name) ?? '', logoUrl: assetUrl(str(p.logoUrl)) }))
      .filter((p) => p.name !== ''),
    vendors: list(raw.vendors)
      .map(str)
      .filter((s): s is string => s !== null),
    faq: list(raw.faq)
      .filter(isRec)
      .map((f) => ({ q: str(f.q) ?? '', a: str(f.a) ?? '' }))
      .filter((f) => f.q !== '' && f.a !== ''),
    heroImageUrl: assetUrl(str(raw.heroImageUrl)),
  };
}

function parseRecap(raw: unknown): CsPubRecap | null {
  if (!isRec(raw)) return null;
  const name = str(raw.name);
  if (!name) return null;
  return {
    name,
    dates: list(raw.dates).map(str).filter((d): d is string => d !== null),
    attendees: int(raw.attendees),
    tournaments: int(raw.tournaments),
    tables: int(raw.tables),
    winners: list(raw.winners)
      .filter(isRec)
      .map((w) => ({ tournament: str(w.tournamentName), place: int(w.place), name: str(w.name) ?? '' }))
      .filter((w) => w.name !== ''),
  };
}

/** `pass` de `/card-show/page` (§5). Sin año o sin entradas no hay sección: nada se inventa. */
function parsePass(raw: unknown): CsPubPass | null {
  if (!isRec(raw)) return null;
  const year = int(raw.year);
  const entries = int(raw.entries);
  if (year === null || entries === null) return null;
  return {
    year,
    entries,
    selling: raw.selling === true,
    reason: str(raw.reason),
    unitCents: int(raw.unitCents),
    left: int(raw.left),
    pending: raw.pending === true,
    earlyMinutes: int(raw.earlyMinutes),
    lastSaleDay: str(raw.lastSaleDay)?.slice(0, 10) ?? null,
    moreEditions: int(raw.moreEditions),
    editions: list(raw.editions)
      .filter(isRec)
      .map((e) => ({
        dates: list(e.dates).map(str).filter((d): d is string => d !== null).map((d) => d.slice(0, 10)),
        venueName: str(e.venueName),
        cancelled: e.cancelled === true,
      }))
      .filter((e) => e.dates.length > 0),
  };
}

/** Convierte la respuesta cruda en el modelo de pantalla; con basura devuelve la página neutra. */
export function parseCardShowPage(raw: unknown): CsPublicPage {
  if (!isRec(raw)) return CS_EMPTY_PAGE;
  const stage: CsPageStage = raw.stage === 'on_sale' || raw.stage === 'live' || raw.stage === 'after' ? raw.stage : 'before';
  const contact = isRec(raw.contact) ? raw.contact : {};
  const whatsapp = str(contact.whatsapp);
  const event = parseEvent(raw.event);
  return {
    stage,
    headerTab: raw.headerTab === true,
    contact: { whatsapp: whatsapp && /^52\d{10}$/.test(whatsapp) ? whatsapp : null, email: str(contact.email) ?? CS_DEFAULT_EMAIL },
    event,
    sections: parseSections(raw.sections),
    notifyOpen: raw.notifyOpen === true,
    recap: parseRecap(raw.recap),
    pass: parsePass(raw.pass ?? (isRec(raw.event) ? raw.event.pass : null)),
    brand: { jakomi: !(isRec(raw.brand) && raw.brand.jakomi === false) },
  };
}

/** Enlace de WhatsApp. Sin número configurado ⇒ `null`: NINGUNA pantalla pinta `wa.me` (CSE-2.11). */
export function whatsappUrl(whatsapp: string | null): string | null {
  return whatsapp && /^52\d{10}$/.test(whatsapp) ? `https://wa.me/${whatsapp}` : null;
}

/** «+52 55 1234 5678» desde `525512345678`. */
export function whatsappLabel(whatsapp: string): string {
  return `+52 ${whatsapp.slice(2, 4)} ${whatsapp.slice(4, 8)} ${whatsapp.slice(8)}`;
}

const url = (path: string) => `${config.apiBaseUrl}/card-show${path}`;

/**
 * `GET /card-show/page`. La web la pide sin caché (§CARDSHOW-BOLETOS §5, CSB-30): la única caché es la de 60 s del
 * servidor, que se limpia al guardar evento, días o temporada. Un fallo de red devuelve `null` (no tira la página).
 */
export async function fetchCardShowPage(): Promise<CsPublicPage | null> {
  try {
    const res = await fetch(url('/page'), { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!res.ok) return null;
    return parseCardShowPage(await res.json());
  } catch {
    return null;
  }
}

/** `GET /card-show/header` ⇒ `{headerTab}`. Error o respuesta rara ⇒ `false` (sin pestaña); nunca lanza. */
export async function fetchCardShowHeaderTab(): Promise<boolean> {
  try {
    const res = await fetch(url('/header'), { headers: { Accept: 'application/json' } });
    if (!res.ok) return false;
    const j = (await res.json()) as unknown;
    return isRec(j) && j.headerTab === true;
  } catch {
    return false;
  }
}

async function postJson(path: string, body: unknown): Promise<Response> {
  return fetch(url(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(body),
  });
}

export type NotifyKind = 'attendee' | 'vendor' | 'sponsor';
export const VENDOR_GAMES = ['pokemon', 'riftbound', 'lorcana', 'shardbugs', 'magic', 'other'] as const;
export type VendorGame = (typeof VENDOR_GAMES)[number];
/** CSR-3/4: `attendee` solo correo; `vendor`/`sponsor` añaden nombre, apellidos, celular y negocio (`vendorGame` opcional, solo vendor). Sin «Estado». */
export interface NotifyBody {
  email: string;
  consent: true;
  formToken: string;
  website?: string;
  kind?: NotifyKind;
  firstName?: string;
  lastName?: string;
  phone?: string;
  brand?: string;
  vendorGame?: VendorGame;
  /** CSR-22: casilla «Tengo 18 años o más» (solo vendor/sponsor; no se guarda la edad). */
  adult?: true;
}

/** `POST /card-show/notify` ⇒ siempre `202` (no revela si el correo ya existía). Cualquier 2xx es éxito neutro. */
export async function postNotify(body: NotifyBody): Promise<void> {
  const res = await postJson('/notify', body);
  if (res.ok) return;
  const j = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null;
  const retry = Number.parseInt(res.headers.get('Retry-After') ?? '', 10);
  throw new CardShowApiError(res.status, j?.error?.code ?? 'ERROR', j?.error?.message ?? 'error', j?.error?.details,Number.isFinite(retry) && retry >= 1 ? retry : undefined);
}

/**
 * `POST /card-show/notices/unsubscribe?t=` ⇒ `200` siempre (token alterado = sin efecto, misma respuesta). El contrato
 * fija el token en la consulta (`?t=`), sin cuerpo: no se manda ninguno (un cuerpo extra lo rechazaría el `StrictBodyPipe`).
 */
export async function postNoticeUnsubscribe(token: string): Promise<void> {
  const res = await fetch(url(`/notices/unsubscribe?t=${encodeURIComponent(token)}`), { method: 'POST', headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!res.ok) throw new CardShowApiError(res.status, 'ERROR', 'error');
}
