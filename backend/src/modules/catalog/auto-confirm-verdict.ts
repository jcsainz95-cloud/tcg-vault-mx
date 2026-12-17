/**
 * auto-confirm-verdict.ts — §PRECIOS-AUTO B1 (API_CONTRACT_PRECIOS_AUTO.md): VEREDICTO PURO de «autoconfirmar grupo» (G-1…G-5).
 *
 * Sin base de datos, sin red, sin reloj: recibe lo ya leído (cartas del set, productos/precios de los grupos candidatos, eco en BD) y
 * devuelve `pass` o `no` con el motivo. PA-1 solo GRABA el veredicto (modo `shadow`); nada aquí escribe. Dinero: centavos enteros.
 * Una condición que falla ⇒ NO autoconfirma (precio retenido = estado seguro). Ante datos que faltan, también `no`.
 */
import type { Finish } from '@prisma/client';
import { tcgcsvSubTypeToFinish } from '../pricing/pricing.types';
import { usdToMxnCents } from '../../common/money';
import { linkNameKey, parseTcgcsvCardName, stripProductNameSuffixes } from './tcgcsv-card-name';

export const AC_MIN_LARGE_SET = 20; // < 20 cartas ⇒ reglas estrictas de «set chico» (100 %)
export const AC_G1_MIN_COVERAGE = 0.9;
export const AC_G2_MIN_MATCH = 0.98;
export const AC_G3_MAX_DAYS = 90;
export const AC_G3_TIE_GAP_DAYS = 180;
export const AC_G4_COMPETITOR_SHARE = 0.5;
export const AC_G4_SIZE_RATIO = 1.05;
export const AC_C1_MAX_DISCARDED = 3;
export const AC_C1_MAX_DISCARDED_RATIO = 0.2;
export const AC_C2_BAND = 0.25;
export const AC_C2_MAX_OUT = 2;
export const AC_C2_MAX_OUT_RATIO = 0.05;
export const AC_ECHO_MAX_AGE_DAYS = 7;
export const AC_HIGH_VALUE_DEFAULT_CENTS = 300_000; // MX$3,000 (dial `auto_confirm_high_value_cents`)
const DAY_MS = 86_400_000;

export type AutoConfirmCode =
  | 'ok'
  | 'no_candidates'
  | 'g1_no_product'
  | 'g1_coverage'
  | 'g1_split'
  | 'g2_name_number'
  | 'g3_date'
  | 'g3_tie'
  | 'g4_competitor'
  | 'g4_collisions'
  | 'g4_size'
  | 'finish_mismatch'
  | 'price_mismatch'
  | 'high_value';

export interface AcCard {
  id: string;
  name: string;
  number: string;
  /** `Card.tcgplayerId` = `productId` del redirect de pokemontcg.io (ya en BD; 0 llamadas). */
  tcgplayerId: string | null;
  availableFinishes: readonly Finish[];
}
export interface AcGroupData {
  groupId: number;
  name: string;
  publishedOn: string | null;
  products: readonly { productId: number; name: string; number: string | null }[];
  /** USD con decimales tal cual TCGCSV; solo se pide para el grupo ganador (puede venir vacío para los demás). */
  prices: readonly { productId: number; subTypeName: string | null; marketPrice: number | null }[];
}
export interface AcEcho {
  cardId: string;
  finish: Finish;
  mxnCents: number;
  ageDays: number;
}
export interface AcInput {
  set: { releaseDate: string | null };
  cards: readonly AcCard[];
  groups: readonly AcGroupData[];
  echo: readonly AcEcho[];
  fx: { rate: number; bufferPct: number };
  highValueCents: number;
}
export interface AcCandidateEvidence {
  groupId: number;
  name: string;
  publishedOn: string | null;
  distanceDays: number | null;
  /** Cartas del set con `productId` que caen en el grupo / cartas con `productId`. */
  g1Share: number;
  /** Cartas con producto del mismo número y nombre en el grupo / cartas del set. */
  g2Share: number;
}
export interface AcVerdict {
  outcome: 'pass' | 'no';
  code: AutoConfirmCode;
  groupId: number | null;
  groupName: string | null;
  /** Candidatos evaluados (para la bandeja: el ganador va primero si hay). */
  candidates: AcCandidateEvidence[];
  cards: number;
  cardsWithProductId: number;
  /** Mayor precio provisional (MXN centavos) entre las filas que sobreviven a C1; null si no hubo filas. */
  maxValueCents: number | null;
  detail: Record<string, unknown>;
}

const toDay = (s: string | null | undefined): number | null => {
  if (!s) return null;
  const t = Date.parse(s.length === 10 ? `${s}T00:00:00Z` : s);
  return Number.isFinite(t) ? Math.floor(t / DAY_MS) : null;
};
/** `2004/11/01` (pokemontcg.io) y `2004-11-01T00:00:00` (TCGCSV) → días. */
export const dayOf = (s: string | null | undefined): number | null => toDay(s ? s.replace(/\//g, '-') : s);

const normNum = (raw: string): string => raw.split('/')[0].trim().toLowerCase().replace(/^0+(?=\d)/, '');

/** Mismas dos llaves de nombre que `planCardLinks` (A: sin sufijos; B: conservando `[...]`). */
function productKeys(p: { name: string; number: string | null }): string[] {
  const parsed = parseTcgcsvCardName(p.name, p.number ?? '');
  const a = linkNameKey(parsed.ok ? parsed.name : stripProductNameSuffixes(p.name));
  const b = linkNameKey(stripProductNameSuffixes(parsed.ok ? parsed.name : p.name, true, false));
  return b !== '' && b !== a ? [a, b] : [a];
}

function g2Matches(cards: readonly AcCard[], g: AcGroupData): number {
  const byNum = new Map<string, Set<string>>();
  for (const p of g.products) {
    if (p.number == null) continue;
    const n = normNum(p.number);
    const set = byNum.get(n) ?? new Set<string>();
    for (const k of productKeys(p)) set.add(k);
    byNum.set(n, set);
  }
  let ok = 0;
  for (const c of cards) if (byNum.get(normNum(c.number))?.has(linkNameKey(c.name))) ok += 1;
  return ok;
}

const no = (code: AutoConfirmCode, base: Omit<AcVerdict, 'outcome' | 'code'>, extra: Record<string, unknown> = {}): AcVerdict => ({ ...base, outcome: 'no', code, detail: { ...base.detail, ...extra } });

export function evaluateAutoConfirm(input: AcInput): AcVerdict {
  const { cards, groups } = input;
  const small = cards.length < AC_MIN_LARGE_SET;
  const withPid = cards.filter((c) => c.tcgplayerId != null && /^\d+$/.test(c.tcgplayerId));
  const pidOf = new Map<string, number>(); // cardId → productId
  for (const c of withPid) pidOf.set(c.id, Number(c.tcgplayerId));
  const base: Omit<AcVerdict, 'outcome' | 'code'> = {
    groupId: null, groupName: null, candidates: [], cards: cards.length, cardsWithProductId: withPid.length, maxValueCents: null,
    detail: { small },
  };
  if (cards.length === 0) return no('no_candidates', base);

  // ---- G-1 Producto ----
  if (withPid.length === 0) return no('g1_no_product', base); // sin ningún productId va al dueño, haya o no candidatos
  if (groups.length === 0) return no('no_candidates', base);
  if (!small && withPid.length / cards.length < AC_G1_MIN_COVERAGE) return no('g1_coverage', base, { coverage: withPid.length / cards.length });
  const pids = withPid.map((c) => Number(c.tcgplayerId));
  const setDay = dayOf(input.set.releaseDate);
  const evidence: AcCandidateEvidence[] = groups.map((g) => {
    const have = new Set(g.products.map((p) => p.productId));
    const gd = dayOf(g.publishedOn);
    return {
      groupId: g.groupId, name: g.name, publishedOn: g.publishedOn ? g.publishedOn.slice(0, 10) : null,
      distanceDays: setDay != null && gd != null ? Math.abs(setDay - gd) : null,
      g1Share: pids.filter((p) => have.has(p)).length / pids.length,
      g2Share: cards.length ? g2Matches(cards, g) / cards.length : 0,
    };
  });
  const withEv = { ...base, candidates: evidence };
  const g1 = groups.filter((_g, i) => evidence[i].g1Share === 1);
  if (g1.length === 0) return no('g1_split', withEv);

  // ---- G-2 Número + nombre ----
  const minG2 = small ? 1 : AC_G2_MIN_MATCH;
  const g2 = g1.filter((g) => evidence.find((e) => e.groupId === g.groupId)!.g2Share >= minG2);
  if (g2.length === 0) return no('g2_name_number', withEv);

  // ---- G-3 Fecha (desempate determinista) ----
  const ranked = g2
    .map((g) => ({ g, d: evidence.find((e) => e.groupId === g.groupId)!.distanceDays }))
    .sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity) || a.g.groupId - b.g.groupId);
  const best = ranked[0];
  if (best.d == null || best.d > AC_G3_MAX_DAYS) return no('g3_date', withEv);
  if (ranked.length > 1) {
    const second = ranked[1].d ?? Infinity;
    if (second - best.d < AC_G3_TIE_GAP_DAYS) return no('g3_tie', withEv, { tiedWith: ranked[1].g.groupId });
  }
  const win = best.g;
  const winEv = evidence.find((e) => e.groupId === win.groupId)!;
  const ordered = { ...withEv, groupId: win.groupId, groupName: win.name, candidates: [winEv, ...evidence.filter((e) => e.groupId !== win.groupId)] };

  // ---- G-4 Sin competidor ni tamaño imposible ----
  if (evidence.some((e) => e.groupId !== win.groupId && e.g1Share >= AC_G4_COMPETITOR_SHARE)) return no('g4_competitor', ordered);
  if (new Set(pids).size !== pids.length) return no('g4_collisions', ordered);
  const singles = win.products.filter((p) => p.number != null).length;
  if (singles > 0 ? cards.length > singles * AC_G4_SIZE_RATIO : true) return no('g4_size', ordered, { cards: cards.length, singles });

  // ---- G-5 Cordura de precios y acabados (precio provisional, antes de escribir nada) ----
  const cardByPid = new Map<number, AcCard>();
  for (const c of withPid) cardByPid.set(Number(c.tcgplayerId), c);
  const echoOf = new Map<string, AcEcho>();
  for (const e of input.echo) {
    if (e.ageDays > AC_ECHO_MAX_AGE_DAYS) continue;
    const k = `${e.cardId}|${e.finish}`;
    const cur = echoOf.get(k);
    if (!cur || e.ageDays < cur.ageDays) echoOf.set(k, e);
  }
  let rows = 0;
  let discarded = 0;
  let compared = 0;
  let outOfBand = 0;
  let maxValue: number | null = null;
  const uncorroboratedHigh: { cardId: string; finish: Finish; mxnCents: number }[] = [];
  const mismatchSample: { cardId: string; finish: string }[] = [];
  for (const pr of win.prices) {
    const card = cardByPid.get(pr.productId);
    if (!card) continue;
    if (typeof pr.marketPrice !== 'number' || !Number.isFinite(pr.marketPrice) || pr.marketPrice <= 0) continue;
    const finish = tcgcsvSubTypeToFinish(pr.subTypeName);
    if (finish == null) continue; // subtipo desconocido: no hay fila que publicar (se omite, nunca se inventa)
    rows += 1;
    // C1 acabado
    if (!card.availableFinishes.includes(finish)) {
      discarded += 1;
      if (mismatchSample.length < 5) mismatchSample.push({ cardId: card.id, finish });
      continue;
    }
    const mxn = usdToMxnCents(Math.round(pr.marketPrice * 100), input.fx.rate, input.fx.bufferPct);
    if (maxValue == null || mxn > maxValue) maxValue = mxn;
    // C2 eco
    const echo = echoOf.get(`${card.id}|${finish}`);
    let corroborated = false;
    if (echo && echo.mxnCents > 0) {
      compared += 1;
      if (Math.abs(mxn - echo.mxnCents) / echo.mxnCents <= AC_C2_BAND) corroborated = true;
      else outOfBand += 1;
    }
    // C3 alto valor
    if (mxn >= input.highValueCents && !corroborated) uncorroboratedHigh.push({ cardId: card.id, finish, mxnCents: mxn });
  }
  const priced = { ...ordered, maxValueCents: maxValue, detail: { ...ordered.detail, rows, discarded, compared, outOfBand } };
  if (discarded >= AC_C1_MAX_DISCARDED || (rows > 0 && discarded / rows >= AC_C1_MAX_DISCARDED_RATIO)) return no('finish_mismatch', priced, { sample: mismatchSample });
  if (outOfBand >= AC_C2_MAX_OUT || (compared > 0 && outOfBand / compared >= AC_C2_MAX_OUT_RATIO)) return no('price_mismatch', priced);
  if (uncorroboratedHigh.length > 0) return no('high_value', priced, { highValue: uncorroboratedHigh.sort((a, b) => b.mxnCents - a.mxnCents).slice(0, 5) });
  return { ...priced, outcome: 'pass', code: 'ok' };
}
