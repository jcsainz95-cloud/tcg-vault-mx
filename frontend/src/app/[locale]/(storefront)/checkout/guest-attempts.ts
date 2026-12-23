/**
 * Registro de intentos de pago del INVITADO (`docs/API_CONTRACT_GEMELAS.md` §2).
 *
 * El invitado no tiene identidad entre pestañas (su token vive en `sessionStorage`), así que la reserva
 * que abre la pestaña A se ve «ajena» desde la B, y B la podaba del carrito COMPARTIDO. Este registro
 * dice «eso lo apartó un pago que empezaste en este navegador»: se escribe ANTES de pedir la sesión y
 * solo sirve para NO podar. No autoriza nada y nunca sale al servidor.
 *
 * ⛔ Solo ids de piezas/accesorios, slugs de deck e instantes. Jamás token, `clientSecret`, correo,
 * dirección, folio ni importes: la entrada se arma campo a campo, también al releerla.
 *
 * Una llave por entrada: dos pestañas que pagan a la vez no se pisan al escribir.
 */
export const GUEST_ATTEMPT_PREFIX = 'tcg.guestAttempt.';
const EVENT = 'tcg.guestAttempt.changed';
/** Reserva de 60 min + barrido del servidor (16 min). Ninguna entrada vive más que esto. */
export const GUEST_ATTEMPT_MAX_MS = 76 * 60_000;
const SWEEP_MS = 16 * 60_000;
const MAX_ENTRIES = 10;
const MAX_RAW = 20_000;
const MAX_LIST = 200;
const MAX_ID = 100;

export interface GuestAttemptItems {
  inventoryItemIds: string[];
  accessoryIds: string[];
  deckSlugs: string[];
}

export interface GuestAttempt extends GuestAttemptItems {
  attemptId: string;
  /** Solo cuando el servidor respondió `201`/`200`: reconoce la vuelta de 3DS. No es secreto (el `clientSecret` sí). */
  paymentIntentId?: string;
  /** ISO — solo cuando el servidor respondió `201`/`200`. */
  reservedUntil?: string;
  /** ISO. */
  expiresAt: string;
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function list(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_LIST) return null;
  return value.every((x) => typeof x === 'string' && x.length <= MAX_ID) ? (value as string[]) : null;
}

function parse(raw: string): GuestAttempt | null {
  if (raw.length > MAX_RAW) return null;
  try {
    const r = JSON.parse(raw) as Record<string, unknown> | null;
    if (!r || typeof r !== 'object') return null;
    const inventoryItemIds = list(r.inventoryItemIds);
    const accessoryIds = list(r.accessoryIds);
    const deckSlugs = list(r.deckSlugs);
    if (!inventoryItemIds || !accessoryIds || !deckSlugs) return null;
    if (typeof r.attemptId !== 'string' || typeof r.expiresAt !== 'string') return null;
    if (!Number.isFinite(Date.parse(r.expiresAt))) return null;
    const reserved = typeof r.reservedUntil === 'string' && Number.isFinite(Date.parse(r.reservedUntil)) ? r.reservedUntil : undefined;
    return {
      attemptId: r.attemptId,
      inventoryItemIds,
      accessoryIds,
      deckSlugs,
      ...(typeof r.paymentIntentId === 'string' && r.paymentIntentId.length <= MAX_ID ? { paymentIntentId: r.paymentIntentId } : {}),
      ...(reserved ? { reservedUntil: reserved } : {}),
      expiresAt: r.expiresAt,
    };
  } catch {
    return null;
  }
}

function emit() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

function put(s: Storage, entry: GuestAttempt) {
  try {
    s.setItem(GUEST_ATTEMPT_PREFIX + entry.attemptId, JSON.stringify(entry));
  } catch {
    /* sin almacenamiento: la tienda se comporta como antes de este registro */
  }
}

/** Entradas vigentes. Al leer se descarta lo vencido o mal formado y se acota la vida y el número. */
export function readGuestAttempts(now = Date.now()): GuestAttempt[] {
  const s = storage();
  if (!s) return [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(GUEST_ATTEMPT_PREFIX)) keys.push(k);
    }
    const alive: GuestAttempt[] = [];
    for (const key of keys) {
      const entry = parse(s.getItem(key) ?? '');
      if (!entry || GUEST_ATTEMPT_PREFIX + entry.attemptId !== key || Date.parse(entry.expiresAt) <= now) {
        s.removeItem(key);
        continue;
      }
      if (Date.parse(entry.expiresAt) > now + GUEST_ATTEMPT_MAX_MS) {
        entry.expiresAt = new Date(now + GUEST_ATTEMPT_MAX_MS).toISOString();
        put(s, entry);
      }
      alive.push(entry);
    }
    alive.sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt));
    for (const extra of alive.splice(MAX_ENTRIES)) s.removeItem(GUEST_ATTEMPT_PREFIX + extra.attemptId);
    return alive;
  } catch {
    return [];
  }
}

function newId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** ANTES del `POST` de sesión. */
export function startGuestAttempt(items: GuestAttemptItems, now = Date.now()): GuestAttempt {
  const entry: GuestAttempt = {
    attemptId: newId(),
    inventoryItemIds: [...items.inventoryItemIds],
    accessoryIds: [...items.accessoryIds],
    deckSlugs: [...items.deckSlugs],
    expiresAt: new Date(now + GUEST_ATTEMPT_MAX_MS).toISOString(),
  };
  const s = storage();
  if (s) {
    put(s, entry);
    readGuestAttempts(now);
    emit();
  }
  return entry;
}

const touches = (a: string[], b: string[]) => a.some((x) => b.includes(x));
const sharesIds = (a: GuestAttemptItems, b: GuestAttemptItems) =>
  touches(a.inventoryItemIds, b.inventoryItemIds) || touches(a.accessoryIds, b.accessoryIds) || touches(a.deckSlugs, b.deckSlugs);

/** `201`/`200`: fija la reserva y retira las reservas anteriores que comparten algún id (las demás siguen vivas). */
export function reserveGuestAttempt(
  entry: GuestAttempt,
  reservedUntil: string | undefined,
  paymentIntentId?: string,
  now = Date.now(),
): void {
  const s = storage();
  const until = reservedUntil ? Date.parse(reservedUntil) : NaN;
  if (!s || !Number.isFinite(until)) return;
  for (const other of readGuestAttempts(now)) {
    if (other.attemptId !== entry.attemptId && other.reservedUntil && sharesIds(other, entry)) s.removeItem(GUEST_ATTEMPT_PREFIX + other.attemptId);
  }
  put(s, {
    ...entry,
    ...(paymentIntentId ? { paymentIntentId } : {}),
    reservedUntil: reservedUntil!,
    expiresAt: new Date(Math.min(until + SWEEP_MS, now + GUEST_ATTEMPT_MAX_MS)).toISOString(),
  });
  emit();
}

/** El servidor rechazó ESTE intento: se borra solo su entrada. */
export function dropGuestAttempt(entry: GuestAttempt): void {
  storage()?.removeItem(GUEST_ATTEMPT_PREFIX + entry.attemptId);
  emit();
}

/** Pago confirmado o SPEI creado: se borran las entradas que tocan esas piezas. */
export function dropGuestAttemptsFor(items: GuestAttemptItems): void {
  const s = storage();
  if (!s) return;
  for (const e of readGuestAttempts()) {
    if (sharesIds(e, items)) s.removeItem(GUEST_ATTEMPT_PREFIX + e.attemptId);
  }
  emit();
}

/** Cambios del registro: de esta pestaña y de las demás. */
export function subscribeGuestAttempts(listener: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith(GUEST_ATTEMPT_PREFIX)) listener();
  };
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}
