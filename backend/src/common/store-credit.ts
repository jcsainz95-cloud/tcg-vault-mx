/**
 * store-credit.ts — 💰 el dinero PURO del crédito en tienda (docs/API_CONTRACT_CREDITO_TIENDA.md §1, §2, §4).
 *
 * Centavos enteros, sin infra. Es el ÚNICO sitio donde se calculan: la línea en crédito, el neto, el tope del gasto con
 * el mínimo de tarjeta y el reparto de un reembolso. ⛔ Nadie los re-deriva.
 *
 * §1.9: topes, INE y acumulado mensual se miden sobre el EFECTIVO, como hoy. Aquí no hay (ni debe haber) nada de AML.
 */
import { ProductType } from '@prisma/client';
import { PRODUCT_TYPE_VALUES } from './enum-values';
import { MAX_CENTS } from './money';

/** Dominio del dial `store_credit_scope` (§5): tipos de línea que el crédito puede pagar. */
export const STORE_CREDIT_SCOPE_VALUES = [...PRODUCT_TYPE_VALUES, 'accessory'] as const;
export type StoreCreditScope = (typeof STORE_CREDIT_SCOPE_VALUES)[number];

export const STORE_CREDIT_BONUS_PCT_MAX = 50;

/**
 * `StripeService.MIN_CHARGE_CENTS` (1000), repetido como NÚMERO para que lo puro no importe un servicio.
 * Candado de paridad: `test/store-credit.money.spec.ts`.
 */
export const STORE_CREDIT_CARD_MIN_CENTS = 1000;

/** §1.3: el extra es de CARTAS. Sellado vendido a la tienda: crédito = efectivo. */
const BONUS_PRODUCT_TYPES: readonly string[] = [ProductType.raw, ProductType.graded];

function assertCents(name: string, v: number): void {
  // Un monto no entero o fuera de Int32 es un defecto nuestro: se falla en voz alta, no se redondea ni se acota.
  if (!Number.isInteger(v) || v < -MAX_CENTS || v > MAX_CENTS) throw new Error(`store-credit: ${name} no es un importe en centavos (${v})`);
}
function assertNonNegativeCents(name: string, v: number): void {
  assertCents(name, v);
  if (v < 0) throw new Error(`store-credit: ${name} no puede ser negativo (${v})`);
}

/**
 * §1.2 — `creditLine = max(cash, min(floor(cash × (100 + pct) / 100), cap))`, un solo redondeo, hacia abajo.
 * `cap` = mercado de la versión que se paga (`creditCapMarketCents`); `null` o ≤ 0 ⇒ sin tope. `cash ≤ 0` ⇒ `cash`.
 * `bonusPct = null` (oferta sin crédito) se trata como 0; el llamador decide si hay opción de crédito (§1.6).
 */
export function creditLineCents(line: {
  cashCents: number;
  bonusPct: number | null;
  capMarketCents: number | null | undefined;
  productType: string;
}): number {
  const cash = line.cashCents;
  assertCents('cashCents', cash);
  const pct = line.bonusPct ?? 0;
  if (!Number.isInteger(pct) || pct < 0 || pct > STORE_CREDIT_BONUS_PCT_MAX) throw new Error(`store-credit: porcentaje fuera de rango (${pct})`);
  if (cash <= 0 || !BONUS_PRODUCT_TYPES.includes(line.productType)) return cash;
  // `cash × 150 ≤ 3.3e11`: exacto en double, así que `floor` del cociente es el floor entero.
  let boosted = Math.floor((cash * (100 + pct)) / 100);
  const cap = line.capMarketCents;
  if (cap != null && cap > 0) boosted = Math.min(boosted, cap);
  return Math.min(Math.max(cash, boosted), MAX_CENTS);
}

/**
 * §1.4 — `net = max(0, Σ líneas en crédito − envío)`: la guía se descuenta completa DESPUÉS del extra. Para una solicitud
 * con sus líneas usa `toCreditProjectionLines` + `projectPayoutNetCents` (⛔ sin segunda suma).
 */
export function creditNetCents(grossCreditCents: number, shippingFeeCents: number | null | undefined): number {
  assertNonNegativeCents('grossCreditCents', grossCreditCents);
  const fee = shippingFeeCents ?? 0;
  assertNonNegativeCents('shippingFeeCents', fee);
  return Math.max(0, grossCreditCents - fee);
}

/** Los campos de una línea de venta que `projectPayoutNetCents` suma, más lo que decide su crédito. */
export interface CreditableLine {
  productType: string;
  creditCapMarketCents?: number | null;
  offeredPriceCents: number | null;
  revisedPriceCents: number | null;
  approvedPriceCents: number | null;
}

/**
 * §5 — convierte las líneas en efectivo a líneas en crédito (cada precio presente, con el MISMO tope de su línea) para
 * pasárselas a `projectPayoutNetCents`. No muta las originales. `null` se conserva.
 */
export function toCreditProjectionLines<L extends CreditableLine>(lines: readonly L[], bonusPct: number | null): L[] {
  return lines.map((l) => {
    const convert = (cash: number | null): number | null =>
      cash == null ? null : creditLineCents({ cashCents: cash, bonusPct, capMarketCents: l.creditCapMarketCents, productType: l.productType });
    return {
      ...l,
      offeredPriceCents: convert(l.offeredPriceCents),
      revisedPriceCents: convert(l.revisedPriceCents),
      approvedPriceCents: convert(l.approvedPriceCents),
    };
  });
}

export type StoreCreditUnavailableReason = 'nothing_eligible' | 'below_card_minimum' | 'frozen';

export interface StoreCreditSpend {
  appliedCents: number;
  cardCents: number;
  unavailableReason: StoreCreditUnavailableReason | null;
}

/**
 * §2 — cuánto crédito se aplica a un checkout. `applied = min(saldo, Σ elegible)`, `card = total − applied`; si
 * `0 < card < 1000` ⇒ `applied = total − 1000`; si eso deja `applied ≤ 0` ⇒ no se usa crédito. `card = 0` es válido.
 * Saldo 0 (sin nada que aplicar) ⇒ `applied 0` sin razón: el llamador decide si responde `storeCredit: null`.
 */
export function planStoreCreditSpend(input: {
  balanceCents: number;
  eligibleCents: number;
  totalCents: number;
  frozen?: boolean;
}): StoreCreditSpend {
  const { balanceCents, eligibleCents, totalCents } = input;
  assertNonNegativeCents('balanceCents', balanceCents);
  assertNonNegativeCents('eligibleCents', eligibleCents);
  assertNonNegativeCents('totalCents', totalCents);
  const none = (unavailableReason: StoreCreditUnavailableReason | null): StoreCreditSpend => ({
    appliedCents: 0,
    cardCents: totalCents,
    unavailableReason,
  });
  if (input.frozen) return none('frozen');
  if (eligibleCents === 0) return none('nothing_eligible');
  let applied = Math.min(balanceCents, eligibleCents, totalCents);
  if (applied === 0) return none(null);
  const card = totalCents - applied;
  if (card > 0 && card < STORE_CREDIT_CARD_MIN_CENTS) applied = totalCents - STORE_CREDIT_CARD_MIN_CENTS;
  if (applied <= 0) return none('below_card_minimum');
  return { appliedCents: applied, cardCents: totalCents - applied, unavailableReason: null };
}

/**
 * §4 — reparto de UN reembolso entre tarjeta y crédito. Se llama bajo el mismo candado de `Order` que crea la fila.
 *
 *  - `totalCents` (T): total de la orden.
 *  - `creditConsumedCents` (K): crédito CONSUMIDO por la orden (apartado liberado ⇒ 0).
 *  - `priorCents` (R): ya devuelto o comprometido (Stripe no fallidas + manuales vivas + crédito ya abonado de fallidas).
 *  - `priorCreditCents` (C): la parte en crédito de R.
 *  - `amountCents` (A): el monto nuevo, total para el cliente.
 *
 * Con `inside = min(A, max(0, T − R))`:
 * `credit = clamp(floor((R + inside) × K / T) − C, max(0, inside − ((T − K) − (R − C))), min(inside, K − C))`.
 * Lo que exceda `T − R` (compensación) va ENTERO en crédito si `K > 0`, en efectivo si `K = 0`.
 * Devuelve `creditCents + cardCents = amountCents`. «card» = lo que NO es crédito (Stripe o SPEI).
 */
export function splitRefundCents(input: {
  totalCents: number;
  creditConsumedCents: number;
  priorCents: number;
  priorCreditCents: number;
  amountCents: number;
}): { creditCents: number; cardCents: number } {
  const { totalCents: T, creditConsumedCents: K, priorCents: R, priorCreditCents: C, amountCents: A } = input;
  assertNonNegativeCents('totalCents', T);
  assertNonNegativeCents('creditConsumedCents', K);
  assertNonNegativeCents('priorCents', R);
  assertNonNegativeCents('priorCreditCents', C);
  assertNonNegativeCents('amountCents', A);
  if (K > T || C > R) throw new Error(`store-credit: reparto incoherente (T=${T}, K=${K}, R=${R}, C=${C})`);
  if (K === 0) return { creditCents: 0, cardCents: A };

  const inside = Math.min(A, Math.max(0, T - R));
  let credit = 0;
  if (inside > 0) {
    // BigInt: `(R + inside) × K` puede pasar de 2^53.
    const proportional = Number((BigInt(R + inside) * BigInt(K)) / BigInt(T)) - C;
    const low = Math.max(0, inside - (T - K - (R - C)));
    const high = Math.max(0, Math.min(inside, K - C));
    // Con datos ya desbordados del lado tarjeta, `low > high`: manda `high` (nunca más crédito del que se consumió).
    credit = Math.min(Math.max(proportional, low), high);
  }
  const creditCents = credit + (A - inside);
  return { creditCents, cardCents: A - creditCents };
}

/** §2 — lo que Stripe cobra: `total − crédito aplicado`. */
export function cardChargeCents(order: { totalCents: number; creditAppliedCents?: number | null }): number {
  return order.totalCents - (order.creditAppliedCents ?? 0);
}

/** §2.1 — orden `pending` pagada 100 % con crédito: ya está pagada. ⛔ No se sustituye ni la vence el barrido: se liquida. */
export function isCreditCoveredPending(order: { status: string; totalCents: number; creditAppliedCents?: number | null }): boolean {
  return order.status === 'pending' && order.totalCents > 0 && (order.creditAppliedCents ?? 0) === order.totalCents;
}

/** §6 — `storeCredit` del detalle del pedido. Orden `failed` (apartado devuelto) o sin crédito ⇒ `null`. */
export function storeCreditSplitOf(order: {
  status: string;
  totalCents: number;
  creditAppliedCents?: number | null;
}): { appliedCents: number; cardCents: number } | null {
  const appliedCents = order.creditAppliedCents ?? 0;
  if (appliedCents <= 0 || order.status === 'failed') return null;
  return { appliedCents, cardCents: order.totalCents - appliedCents };
}

export interface StoreCreditConfig {
  enabled: boolean;
  bonusPct: number;
  scope: StoreCreditScope[];
}

/**
 * Lee los tres diales (§5) cerrando en falso: solo `'on'` enciende; un porcentaje inválido ⇒ 0 (sin extra); un alcance
 * inválido ⇒ vacío (nada elegible). La escritura ya los valida (`SETTING_VALIDATORS`).
 */
export function parseStoreCreditConfig(raw: { enabled: unknown; bonusPct: unknown; scope: unknown }): StoreCreditConfig {
  const pct = raw.bonusPct;
  const scope = raw.scope;
  return {
    enabled: raw.enabled === 'on',
    bonusPct: typeof pct === 'number' && Number.isInteger(pct) && pct >= 0 && pct <= STORE_CREDIT_BONUS_PCT_MAX ? pct : 0,
    scope: Array.isArray(scope) ? STORE_CREDIT_SCOPE_VALUES.filter((v) => scope.includes(v)) : [],
  };
}

export function validateStoreCreditScope(v: unknown): string | null {
  const ok =
    Array.isArray(v) &&
    new Set(v).size === v.length &&
    v.every((x) => typeof x === 'string' && (STORE_CREDIT_SCOPE_VALUES as readonly string[]).includes(x));
  return ok ? null : `must be an array of distinct values among ${STORE_CREDIT_SCOPE_VALUES.join('|')}`;
}
