/**
 * guide-follow.ts — §RASTREO-GUIAS-FUERA (API_CONTRACT_RASTREO_GUIAS_FUERA §1, §2 y §4): qué guía hecha FUERA del panel se
 * sigue sola y con qué llave. Funciones PURAS (sin BD ni proveedor).
 */
import type { CarrierStatus, Prisma, ShipmentRequest } from '@prisma/client';
import { labelSourceOf } from './label-source';
import { isBuylistInbound } from './label-subject';

/** §2 alias semilla: código de Skydropx → formas de escribirlo. ⛔ NO MEDIDO que sean los códigos que la API acepta. */
const SEED_ALIASES: Readonly<Record<string, readonly string[]>> = {
  fedex: ['fedex', 'fed ex'],
  dhl: ['dhl'],
  estafeta: ['estafeta'],
  ups: ['ups'],
  paquetexpress: ['paquetexpress', 'paquete express'],
  ninetynineminutes: ['ninetynineminutes', '99minutos', '99 minutos', '99 min'],
  ampm: ['ampm'],
  jtexpress: ['jtexpress', 'jt', 'j&t'],
};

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

/** Cada palabra, cada tramo de palabras contiguas y el texto compactado, sin separadores. */
function contiguous(list: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j <= list.length; j += 1) out.add(list.slice(i, j).join(''));
  }
  return out;
}

/** §2: EXACTAMENTE una paquetería ⇒ su código; cero o dos ⇒ `null` (no se adivina). `pairs` = tarifas ya compradas. */
export function resolveCarrierCode(text: string | null | undefined, pairs: readonly CarrierPair[] = []): string | null {
  const spans = contiguous(words(text ?? ''));
  if (spans.size === 0) return null;
  const found = new Set<string>();
  const add = (code: string, alias: string) => {
    const a = words(alias).join('');
    if (a.length >= 2 && spans.has(a)) found.add(code);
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

export type ExternalTrackingIssue = 'not_found' | 'carrier_unavailable' | 'old_events' | 'stopped';
export type ExternalTrackingState = 'off' | 'waiting' | 'following' | 'unsupported_carrier' | ExternalTrackingIssue;

/** ⛔ Solo superficies de back-office: nunca viaja al cliente. */
export interface ExternalTrackingDTO {
  state: ExternalTrackingState;
  lastStatus: CarrierStatus | null;
  lastStatusAt: string | null;
  checkedAt: string | null;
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

export function externalTrackingOf(row: ShipmentRequest, ctx: { providerOn: boolean; pairs: readonly CarrierPair[] }): ExternalTrackingDTO {
  let state: ExternalTrackingState;
  if (!ctx.providerOn) state = 'off';
  else if (!row.trackingCarrierCode) state = resolveCarrierCode(row.carrier, ctx.pairs) ? 'waiting' : 'unsupported_carrier';
  else if (row.externalTrackingIssue) state = row.externalTrackingIssue as ExternalTrackingIssue;
  else state = row.carrierStatus ? 'following' : 'waiting';
  return {
    state,
    lastStatus: row.carrierStatus,
    lastStatusAt: row.carrierStatusAt?.toISOString() ?? null,
    checkedAt: row.carrierPolledAt?.toISOString() ?? null,
  };
}
