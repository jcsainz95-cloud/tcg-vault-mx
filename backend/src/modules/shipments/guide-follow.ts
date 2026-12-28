/**
 * guide-follow.ts — §RASTREO-GUIAS-FUERA (API_CONTRACT_RASTREO_GUIAS_FUERA §1, §2 y §4): qué guía hecha FUERA del panel se
 * sigue sola y con qué llave. Funciones PURAS (sin BD ni proveedor).
 */
import type { CarrierStatus, Prisma, ShipmentRequest } from '@prisma/client';
import { MX_TIMEZONE } from '../../common/business-days';
import { labelSourceOf } from './label-source';
import { isBuylistInbound } from './label-subject';

/** §2 alias semilla: código de Skydropx → formas de escribirlo. ⛔ NO MEDIDO que sean los códigos que la API acepta. */
const SEED_ALIASES: Readonly<Record<string, readonly string[]>> = {
  fedex: ['fedex', 'fed ex'],
  dhl: ['dhl'],
  estafeta: ['estafeta'],
  ups: ['ups'],
  paquetexpress: ['paquetexpress', 'paquete express', 'paquetexpres', 'paquete expres'],
  ninetynineminutes: ['ninetynineminutes', '99minutos', '99 minutos', '99 min'],
  ampm: ['ampm'],
  jtexpress: ['jtexpress', 'jt', 'j&t'],
  sendex: ['sendex'],
};

/** §2 «Largos» (RGF-S1): topes de la captura; una paquetería más larga (filas ya guardadas) no se lee. */
export const CARRIER_TEXT_MAX = 60;
export const TRACKING_NUMBER_MAX = 64;

export interface CarrierPair {
  carrierName: string | null;
  carrierLabel: string | null;
}

/** Minúsculas, sin acentos, partido en palabras. */
function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9&]+/)
    .filter(Boolean);
}

/**
 * ¿Está `alias` como palabra o tramo de palabras contiguas? Se busca en el texto compactado y solo vale si empieza y
 * termina en un borde de palabra. Lineal en el largo del texto (⛔ no se arman todos los tramos).
 */
function spanMatcher(list: readonly string[]): (alias: string) => boolean {
  const compact = list.join('');
  const starts = new Set<number>();
  const ends = new Set<number>();
  let at = 0;
  for (const w of list) {
    starts.add(at);
    at += w.length;
    ends.add(at);
  }
  return (alias) => {
    for (let i = compact.indexOf(alias); i >= 0; i = compact.indexOf(alias, i + 1)) {
      if (starts.has(i) && ends.has(i + alias.length)) return true;
    }
    return false;
  };
}

/** §2: EXACTAMENTE una paquetería ⇒ su código; cero o dos ⇒ `null` (no se adivina). `pairs` = tarifas ya compradas. */
export function resolveCarrierCode(text: string | null | undefined, pairs: readonly CarrierPair[] = []): string | null {
  if (!text || text.length > CARRIER_TEXT_MAX) return null;
  const list = words(text);
  if (list.length === 0) return null;
  const has = spanMatcher(list);
  const found = new Set<string>();
  const add = (code: string, alias: string) => {
    const a = words(alias).join('');
    if (a.length >= 2 && has(a)) found.add(code);
  };
  for (const [code, aliases] of Object.entries(SEED_ALIASES)) for (const a of aliases) add(code, a);
  for (const p of pairs) {
    const code = p.carrierName?.trim().toLowerCase();
    if (!code) continue;
    add(code, code);
    if (p.carrierLabel) add(code, p.carrierLabel);
  }
  return found.size === 1 ? [...found][0] : null;
}

/** §2: los pares código/etiqueta de las tarifas ya compradas. Texto fijo, sin entradas. */
export async function loadCarrierPairs(db: Pick<Prisma.TransactionClient, '$queryRaw'>): Promise<CarrierPair[]> {
  const rows = await db.$queryRaw<CarrierPair[]>`
    SELECT DISTINCT "chosenRateJson"->>'carrierName' AS "carrierName", "chosenRateJson"->>'carrierLabel' AS "carrierLabel"
    FROM "ShipmentRequest" WHERE "chosenRateJson" IS NOT NULL`;
  return Array.isArray(rows) ? rows : [];
}

/** §2: para consultar se quitan espacios y guiones (se guarda como se escribió). */
export function queryTrackingNumber(n: string): string {
  return n.replace(/[\s-]+/g, '');
}

const HAS_ZONE = /\d:\d\d.*(?:z|[+-]\d{2}(?::?\d{2})?|gmt|utc)\s*$/i;
const NO_ZONE = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?$/;
const MX_WALL = new Intl.DateTimeFormat('en-US', {
  timeZone: MX_TIMEZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** Cuánto adelanta a UTC el reloj de la Ciudad de México en ese instante (negativo). */
function mxOffsetMs(instant: number): number {
  const p = Object.fromEntries(MX_WALL.formatToParts(instant).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - (instant - (((instant % 1000) + 1000) % 1000));
}

/**
 * §4 «dato dudoso» (solo guías de fuera): el instante de un evento. Con zona, el que dice; `AAAA-MM-DD[ hh:mm[:ss]]` sin
 * zona, hora de `America/Mexico_City` (NO MEDIDO que el proveedor la mande así); cualquier otra cosa ⇒ `NaN` (no se cree).
 */
export function externalEventTime(value: string | null | undefined): number {
  const text = value?.trim() ?? '';
  const local = NO_ZONE.exec(text);
  if (local) {
    const wall = Date.parse(`${local[1]}T${local[2] ?? '00:00'}Z`);
    if (!Number.isFinite(wall)) return NaN;
    return wall - mxOffsetMs(wall - mxOffsetMs(wall));
  }
  return HAS_ZONE.test(text) ? Date.parse(text) : NaN;
}

type KeyRow = Pick<ShipmentRequest, 'providerShipmentId' | 'trackingCarrierCode' | 'trackingNumber'>;

/** §4 «llave de guía»: la que se guarda en `ShipmentCarrierEvent.providerShipmentId` y usan la línea y la alerta. */
export function guideKeyOf(row: KeyRow): string | null {
  if (row.providerShipmentId) return row.providerShipmentId;
  return row.trackingCarrierCode && row.trackingNumber ? `ext:${row.trackingCarrierCode}:${row.trackingNumber}` : null;
}

/**
 * §1 «Seguible». «No recoger en Lak»: la fila lo dice por `fulfillment`; el caso del pedido de invitado que recoge se
 * corta al ASIGNAR el código (`isPickupShipment`, `NOT_PICKUP`): a lo que se recoge nunca se le pone.
 */
export function isFollowableGuide(
  row: Pick<ShipmentRequest, 'kind' | 'labelSource' | 'trackingNumber' | 'trackingCarrierCode' | 'fulfillment'>,
): boolean {
  return (
    !isBuylistInbound(row) &&
    row.labelSource === 'manual' &&
    !!row.trackingNumber &&
    !!row.trackingCarrierCode &&
    row.fulfillment !== 'pickup_lak'
  );
}

/** §4: el predicado «Skydropx o seguible» de avisos, alerta, línea de tiempo y sondeo. */
export function hasTrackedGuide(row: { labelSource?: string | null; trackingCarrierCode?: string | null }): boolean {
  return row.labelSource === 'skydropx' || (row.labelSource === 'manual' && !!row.trackingCarrierCode);
}

// ================================================================ §7 — `AdminShipmentDTO.externalTracking`

export type ExternalTrackingIssue = 'not_found' | 'carrier_unavailable' | 'old_events' | 'stopped' | 'duplicate_number';
export type ExternalTrackingState = 'off' | 'waiting' | 'following' | 'unsupported_carrier' | ExternalTrackingIssue;

/** ⛔ Solo superficies de back-office: nunca viaja al cliente. */
export interface ExternalTrackingDTO {
  state: ExternalTrackingState;
  lastStatus: CarrierStatus | null;
  lastStatusAt: string | null;
  checkedAt: string | null;
  /** Solo con `duplicate_number`: folio de un envío con el mismo número. */
  duplicateFolio: string | null;
}

/**
 * ¿Puede esta fila llevar `externalTracking`? Guía a mano de SALIDA y no cancelada; una ya `entregado` que nunca se siguió
 * (entregada a mano) no promete nada ⇒ no. (Lo que se recoge lo corta el llamador con `isPickupShipment`.)
 */
export function hasExternalTracking(row: ShipmentRequest): boolean {
  if (isBuylistInbound(row) || labelSourceOf(row) !== 'manual' || !row.trackingNumber) return false;
  if (row.status === 'cancelado' || row.fulfillment === 'pickup_lak') return false;
  return row.status !== 'entregado' || row.trackingCarrierCode !== null;
}

export function externalTrackingOf(
  row: ShipmentRequest,
  ctx: { providerOn: boolean; pairs: readonly CarrierPair[]; duplicateFolio?: string | null },
): ExternalTrackingDTO {
  /** El repetido es DERIVADO: manda lo que dice hoy la base (`duplicateFolio`), no la marca guardada. */
  const folio = ctx.duplicateFolio ?? null;
  const stored = row.externalTrackingIssue === 'duplicate_number' ? null : (row.externalTrackingIssue as ExternalTrackingIssue | null);
  let state: ExternalTrackingState;
  if (!ctx.providerOn) state = 'off';
  else if (!row.trackingCarrierCode) state = resolveCarrierCode(row.carrier, ctx.pairs) ? 'waiting' : 'unsupported_carrier';
  else if (folio) state = 'duplicate_number';
  else if (stored) state = stored;
  else state = row.carrierStatus ? 'following' : 'waiting';
  return {
    state,
    lastStatus: row.carrierStatus,
    lastStatusAt: row.carrierStatusAt?.toISOString() ?? null,
    checkedAt: row.carrierPolledAt?.toISOString() ?? null,
    duplicateFolio: state === 'duplicate_number' ? folio : null,
  };
}
