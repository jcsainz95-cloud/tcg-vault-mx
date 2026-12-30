/**
 * API_CONTRACT §MKT.H.4 / ARCHITECTURE §14.5 — `track(evento, params)`: el ÚNICO punto por el que la
 * tienda manda un evento del navegador. **Lista cerrada de parámetros por evento**: lo que no está en
 * la lista se descarta sin avisar (C-F6). Solo actúa con el modo `on`, en una ruta de la lista blanca
 * (`routes.ts`) y con la finalidad concedida (analítica ⇒ Google; publicidad ⇒ Meta).
 *
 * ⛔ `generate_lead` no existe aquí: solo lo manda el servidor (la página de venta lleva CLABE/INE).
 * ⛔ Nunca `user_id`, `user_data`, correo, teléfono, `orderNumber` ni término de búsqueda.
 *
 * `track` no carga nada: si las etiquetas no están en el documento (`window.gtag`/`window.fbq`), no
 * hace nada. El cargador vive aparte (`loader.ts`) y solo entra al bundle con el modo `on`.
 */

import { isMeasuredPath, measurementPolicyFor } from './routes';
import { readFirstUtm, documentCookieJar, type ConsentChoice, type CookieJar } from './consent';
import { isPixelSafeDocument, sanitizeMeasurementUrl, sanitizePath } from './utm';
import { isInternalTraffic } from './internal';

export type BrowserEvent =
  | 'page_view'
  | 'view_item'
  | 'select_content'
  | 'buy_button_visible'
  | 'add_to_cart'
  | 'begin_checkout'
  | 'add_payment_info'
  | 'purchase'
  | 'click_contact'
  | 'search'
  // §CELULAR-ALTA §6.9: sin valor del celular, solo `method`.
  | 'signup_phone_shown'
  | 'signup_phone_done';

/** §MKT.H.4, literal. ⛔ Ampliar esta tabla es un cambio de contrato (regla 9), no de pantalla. */
export const EVENT_PARAMS: Readonly<Record<BrowserEvent, readonly string[]>> = {
  page_view: ['page_location', 'page_referrer'],
  view_item: ['items', 'value', 'currency', 'market_value_shown', 'price_vs_market_pct'],
  select_content: ['content_type', 'item_id', 'page_path'],
  buy_button_visible: ['card_id', 'seconds_to_visible'],
  add_to_cart: ['items', 'value', 'currency'],
  begin_checkout: ['items', 'value', 'currency', 'shipping_cents', 'n_items'],
  // v1.116 (C-F11): se manda al abrir el modal de Stripe; el método aún no se eligió ⇒ ⛔ sin `payment_type`.
  add_payment_info: ['items', 'value', 'currency'],
  purchase: ['transaction_id', 'items', 'value', 'currency', 'shipping_cents'],
  click_contact: ['contact_channel', 'page_path'],
  search: ['results_count'],
  signup_phone_shown: ['method'],
  signup_phone_done: ['method'],
};

/** Claves de cada `items[]` (§MKT.H.4: `items[{item_id, item_name, item_category, price}]`; §MKT.H suma `quantity`). */
export const ITEM_KEYS: readonly string[] = ['item_id', 'item_name', 'item_category', 'price', 'quantity'];

/** Nombre estándar del píxel (§MKT.H.4). Los que no están aquí no van a Meta. */
export const PIXEL_EVENT: Readonly<Partial<Record<BrowserEvent, string>>> = {
  // §MKT.H (§MKT-MEDIR-ACC): en TODA ruta medida con píxel. El píxel no lo manda solo (`disablePushState`, sin autoConfig).
  page_view: 'PageView',
  view_item: 'ViewContent',
  add_to_cart: 'AddToCart',
  begin_checkout: 'InitiateCheckout',
  add_payment_info: 'AddPaymentInfo',
  purchase: 'Purchase',
  click_contact: 'Contact',
};

export interface TrackItem {
  item_id: string;
  item_name: string;
  item_category: 'card' | 'sealed' | 'accessory';
  price: number;
  /** §MKT.H: unidades de la línea; ausente = 1. */
  quantity?: number;
}

export type TrackParams = Record<string, unknown>;

type GtagFn = (...args: unknown[]) => void;
type FbqFn = (...args: unknown[]) => void;

export interface TrackRuntime {
  /** Modo horneado (`on` | `off`). */
  on: boolean;
  pathname: string;
  /** `location.href` en el instante de la llamada (D-MKT2-11): `page_location` y la URL que ve el píxel. */
  href: string;
  /** `document.referrer` (lo que lee la librería del píxel; respaldo de `page_referrer`). */
  referrer: string;
  /** `page_referrer` del último `page_view` de la pestaña (MKT.H.4); si no hay, `referrer`. */
  lastPageReferrer?: string;
  consent: ConsentChoice | null;
  gtag?: GtagFn;
  fbq?: FbqFn;
  jar: CookieJar;
}

function isScalar(v: unknown): v is string | number | boolean {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

function cleanItems(raw: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((it): it is Record<string, unknown> => typeof it === 'object' && it !== null)
    .map((it) => {
      const out: Record<string, unknown> = {};
      for (const k of ITEM_KEYS) if (isScalar(it[k])) out[k] = it[k];
      return out;
    });
}

/** Filtra `params` a la lista cerrada del evento y sanea URL/ruta. Pura (C-F6). */
export function filterParams(event: BrowserEvent, params: TrackParams): Record<string, unknown> {
  const allowed = EVENT_PARAMS[event];
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (!(key in params)) continue;
    const v = params[key];
    if (key === 'items') {
      const items = cleanItems(v);
      if (items) out.items = items;
    } else if (key === 'page_location' || key === 'page_referrer') {
      // §MKT-V2 6.8: el referrer de checkout viaja como SOLO ruta («/es/cart»); lo demás, URL saneada.
      const raw = typeof v === 'string' ? v : '';
      const s = key === 'page_referrer' && raw.startsWith('/') ? sanitizePath(raw) : sanitizeMeasurementUrl(raw, 'ga4');
      if (s) out[key] = s;
    } else if (key === 'page_path') {
      const s = sanitizePath(typeof v === 'string' ? v : '');
      if (s) out[key] = s;
    } else if (isScalar(v)) {
      out[key] = v;
    }
  }
  if (
    event === 'purchase' ||
    event === 'view_item' ||
    event === 'add_to_cart' ||
    event === 'begin_checkout' ||
    event === 'add_payment_info'
  ) {
    if ('value' in out || 'items' in out) out.currency = 'MXN';
  }
  return out;
}

/** Parámetros del píxel: derivados SOLO de los ya filtrados. */
function pixelParams(filtered: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof filtered.value === 'number') out.value = filtered.value;
  if (typeof filtered.currency === 'string') out.currency = filtered.currency;
  const items = filtered.items as Record<string, unknown>[] | undefined;
  if (items && items.length > 0) {
    out.content_ids = items.map((i) => String(i.item_id ?? '')).filter(Boolean);
    out.content_type = 'product';
    // Unidades, como el servidor (CAPI): una línea sin `quantity` cuenta 1.
    out.num_items = items.reduce((n, i) => n + (typeof i.quantity === 'number' ? i.quantity : 1), 0);
  }
  return out;
}

/**
 * BARRERA (TL R1, 2026-10-19): `gtag`/`fbq` son código de terceros. Nada de lo que hagan puede
 * subir a la pantalla: `purchase` se dispara en el `onConfirmed` de un cobro ya hecho, y una
 * excepción ahí dejaba el modal en «enviando», el carrito lleno y el token de reintento vivo.
 * Cada llamada al tercero va por aquí; si lanza, se traga y la otra etiqueta sigue.
 */
export function callVendorSafely(fn: (...args: unknown[]) => void, ...args: unknown[]): boolean {
  try {
    fn(...args);
    return true;
  } catch {
    return false;
  }
}

/** Ejecuta `fn` y devuelve `fallback` si lanza. Envuelve todo punto de entrada público de medición. */
export function neverThrow<T>(fallback: T, fn: () => T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** El núcleo, con su entorno inyectado (pruebas C-F6). Devuelve lo que mandó (o `null`). Nunca lanza. */
export function trackWith(rt: TrackRuntime, event: BrowserEvent, params: TrackParams = {}) {
  return neverThrow<ReturnType<typeof trackWithUnguarded>>(null, () => trackWithUnguarded(rt, event, params));
}

function trackWithUnguarded(rt: TrackRuntime, event: BrowserEvent, params: TrackParams) {
  if (!rt.on || !rt.consent) return null;
  const policy = measurementPolicyFor(rt.pathname);
  if (!policy) return null;
  if (!(event in EVENT_PARAMS)) return null;
  // C-F9 (v1.109): en `/card-show` solo `page_view` (sus formularios llevan nombre, teléfono y menores).
  if (policy.events === 'page_view_only' && event !== 'page_view') return null;
  const filtered = filterParams(event, params);
  const sent: { ga4?: Record<string, unknown>; pixel?: { name: string; params: Record<string, unknown>; eventID?: string } } = {};

  if (rt.consent.analytics && rt.gtag) {
    const ga = { ...filtered };
    // D-MKT2-11 (SEC-MED-1): TODO evento lleva su URL saneada; si no, gtag manda la del documento (con `?q=`).
    // En `page_view` manda la del llamador (ya filtrada); si falta, la de ahora.
    if (!ga.page_location) {
      const loc = sanitizeMeasurementUrl(rt.href, 'ga4');
      if (loc) ga.page_location = loc;
    }
    if (!ga.page_referrer && event !== 'page_view') {
      const ref = sanitizeMeasurementUrl(rt.lastPageReferrer || rt.referrer, 'ga4');
      if (ref) ga.page_referrer = ref;
    }
    const utm = readFirstUtm(rt.jar);
    if (utm) {
      if (utm.source) ga.first_utm_source = utm.source;
      if (utm.medium) ga.first_utm_medium = utm.medium;
      if (utm.campaign) ga.first_utm_campaign = utm.campaign;
      if (utm.content) ga.first_utm_content = utm.content;
    }
    if (callVendorSafely(rt.gtag, 'event', event, ga)) sent.ga4 = ga;
  }

  const pixelName = PIXEL_EVENT[event];
  // C-F9: en `/card-show` nada va a Meta aunque haya `fbq` en el documento (P-CS-MEDIR-1).
  // D-MKT2-11: el píxel lee la URL del documento por su cuenta ⇒ se mira en CADA llamada (un `?q=` añadido
  // después de cargar ⇒ ese evento va solo a GA4).
  if (policy.pixel && rt.consent.ads && rt.fbq && pixelName && isPixelSafeDocument(rt.href, rt.referrer)) {
    const p = pixelParams(filtered);
    // Deduplicación con CAPI (§MKT.H.4/.5): el MISMO id que el servidor, `p_<Order.id>`.
    const eventID = event === 'purchase' && typeof filtered.transaction_id === 'string' ? `p_${filtered.transaction_id}` : undefined;
    const ok = eventID ? callVendorSafely(rt.fbq, 'track', pixelName, p, { eventID }) : callVendorSafely(rt.fbq, 'track', pixelName, p);
    if (ok) sent.pixel = { name: pixelName, params: p, eventID };
  }
  return sent.ga4 || sent.pixel ? sent : null;
}

// ── Estado de la pestaña (lo fija el proveedor de consentimiento) ──────────────────────────────
// `undefined` = el proveedor aún no leyó `th_consent` (los efectos de los hijos corren ANTES que los
// del padre: el `view_item` de una ficha llega antes que la lectura de la cookie). `null` = sin
// elección: lo que esperaba se tira (nada se manda por una elección posterior).
let runtimeConsent: ConsentChoice | null | undefined = undefined;

/**
 * §MKT-V2 6.5 (N-1): `null` (leída la cookie, sin elección) YA NO vacía la cola: el `view_item` de una ficha llega
 * antes de que el visitante acepte el banner y se envía al aceptar (`flushPendingEvents`, misma ruta). Solo un
 * rechazo EXPLÍCITO `{analytics:false, ads:false}` la vacía. La cola vive solo en RAM y nada sale antes de aceptar.
 */
export function setRuntimeConsent(c: ConsentChoice | null): void {
  runtimeConsent = c;
  if (c !== null && !c.analytics && !c.ads) pending.length = 0;
}

export function getRuntimeConsent(): ConsentChoice | null {
  return runtimeConsent ?? null;
}

/**
 * Eventos que llegan con la elección ya hecha pero ANTES de que el cargador termine (p. ej. el
 * `view_item` de una ficha abierta en frío). Se guardan en memoria, con su ruta, y los vacía el
 * proveedor tras cargar (`flushPendingEvents`). Tope corto: no es una cola, es el primer instante.
 */
const pending: Array<{ event: BrowserEvent; params: TrackParams; pathname: string }> = [];
const PENDING_MAX = 20;

/** `page_referrer` del último `page_view` mandado en esta pestaña (MKT.H.4, v1.112.2). */
let lastPageReferrer: string | undefined;

function runtimeFor(pathname: string): TrackRuntime {
  const w = window as unknown as { gtag?: GtagFn; fbq?: FbqFn };
  return {
    on: true,
    pathname,
    href: window.location.href,
    referrer: document.referrer,
    lastPageReferrer,
    consent: runtimeConsent ?? null,
    gtag: w.gtag,
    fbq: w.fbq,
    jar: documentCookieJar(),
  };
}

function trackAndRemember(rt: TrackRuntime, event: BrowserEvent, params: TrackParams): void {
  const sent = trackWith(rt, event, params);
  if (event === 'page_view' && sent?.ga4) {
    const ref = sent.ga4.page_referrer;
    lastPageReferrer = typeof ref === 'string' ? ref : undefined;
  }
}

/** API pública. Con el modo `off` horneado no hace nada (y no lee nada). Nunca lanza (barrera R1). */
export function track(event: BrowserEvent, params: TrackParams = {}): void {
  if (process.env.NEXT_PUBLIC_MEASUREMENT_MODE !== 'on') return;
  if (typeof window === 'undefined') return;
  // §MKT-V2 §4: tráfico propio (`?tcg_int=1`, `utm_source=diag-*`…) ⇒ no se manda ni se encola nada.
  if (isInternalTraffic()) return;
  neverThrow(undefined, () => trackUnguarded(event, params));
}

function trackUnguarded(event: BrowserEvent, params: TrackParams): void {
  const rt = runtimeFor(window.location.pathname);
  const c = rt.consent;
  // `loadMeasurement` define los dos stubs en la misma llamada síncrona: o no hay ninguno (aún
  // cargando) o están los que la elección permite. Se guarda en ese caso y mientras el proveedor no
  // haya leído la cookie.
  // `null` (sin elección todavía) también espera: al aceptar, `flushPendingEvents` lo manda (§MKT-V2 6.5).
  const waiting = runtimeConsent === undefined || runtimeConsent === null || (!!c && (c.analytics || c.ads) && !rt.gtag && !rt.fbq);
  if (waiting) {
    if (isMeasuredPath(rt.pathname)) {
      // Lo de otra ruta ya no se mandará (el vaciado solo envía la misma ruta): se descarta para no llenar el tope.
      for (let i = pending.length - 1; i >= 0; i--) if (pending[i].pathname !== rt.pathname) pending.splice(i, 1);
      if (pending.length < PENDING_MAX) pending.push({ event, params, pathname: rt.pathname });
    }
    return;
  }
  trackAndRemember(rt, event, params);
}

/** Lo llama el proveedor tras `loadMeasurement`. Solo manda lo que sigue en la MISMA ruta. */
export function flushPendingEvents(): void {
  if (process.env.NEXT_PUBLIC_MEASUREMENT_MODE !== 'on') return;
  if (typeof window === 'undefined') return;
  neverThrow(undefined, () => {
    const here = window.location.pathname;
    const batch = pending.splice(0, pending.length);
    for (const p of batch) if (p.pathname === here) trackAndRemember(runtimeFor(here), p.event, p.params);
  });
}

/** Pesos con IVA a 2 decimales desde centavos (§MKT.H.4: `value` en pesos; `*_cents` enteros). */
export function centsToValue(cents: number): number {
  return Math.round(cents) / 100;
}
