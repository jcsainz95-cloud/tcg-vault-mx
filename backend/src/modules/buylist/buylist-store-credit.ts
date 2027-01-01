/**
 * §CREDITO-TIENDA (docs/API_CONTRACT_CREDITO_TIENDA.md §1, §3, §6) — lo PURO del crédito del lado de la compra.
 * El dinero de la línea vive en `common/store-credit.ts` y la suma en `projectPayoutNetCents`: aquí solo se juntan.
 * Topes, INE y acumulado mensual NO pasan por este archivo: se miden sobre el efectivo.
 */
import type { SellPayoutMethod } from '@prisma/client';
import { creditLineCents, toCreditProjectionLines } from '../../common/store-credit';
import { scaleByPct } from '../../common/card-version';
import { isTerminalSellRequestStatus } from '../../common/sell-request-states';
import { projectPayoutNetCents, ProjectionLine } from './buylist-payout';

/** Línea con lo que decide su crédito. */
export type CreditSourceLine = ProjectionLine & { productType?: string; creditCapMarketCents?: number | null };

export interface SellStoreCreditDTO {
  bonusPct: number;
  grossCents: number;
  shippingFeeCents: number;
  netCents: number;
  canChoose: boolean;
  /** Por qué `canChoose=false`: `settled` (pagada o cerrada), `locked` (CLABE revelada); `null` si puede elegir. */
  cannotChooseReason: 'locked' | 'settled' | null;
  lines: { itemId: string; creditCents: number }[];
  /** Neto en EFECTIVO equivalente, aunque la elección sea crédito. */
  cashNetCents: number;
}

/**
 * §5 `creditCapMarketCents` — el mercado que entró a la curva para la versión que se paga: la referencia de la versión y, en
 * español, ya castigada. Sin referencia ⇒ `null` (sin tope).
 */
export function creditCapOfDecision(
  d: { referenceMxnCents: number | null; language?: string; breakdown?: { languagePenalty?: { pct: number } | null } | null } | null | undefined,
): number | null {
  const ref = d?.referenceMxnCents;
  if (ref == null || ref <= 0) return null;
  const pct = d?.language === 'es' ? d.breakdown?.languagePenalty?.pct : null;
  return pct == null ? ref : ref - scaleByPct(ref, pct);
}

/** Las líneas convertidas a crédito (mismo tope por línea), listas para `projectPayoutNetCents`. */
export function creditProjectionLines<L extends CreditSourceLine>(lines: readonly L[], bonusPct: number): L[] {
  const cashLines = lines.map((l) => ({
    ...l,
    productType: l.productType as string,
    offeredPriceCents: l.offeredPriceCents ?? null,
    revisedPriceCents: l.revisedPriceCents ?? null,
    approvedPriceCents: l.approvedPriceCents ?? null,
  }));
  return toCreditProjectionLines(cashLines, bonusPct) as unknown as L[];
}

/** Crédito de UN precio en efectivo de UNA línea. */
export function creditOfCents(line: { productType?: string; creditCapMarketCents?: number | null }, cashCents: number, bonusPct: number | null): number {
  return creditLineCents({ cashCents: cashCents, bonusPct, capMarketCents: line.creditCapMarketCents, productType: line.productType as string });
}

/** `revision.creditNetIfAcceptedCents`: la MISMA proyección que el neto «si acepta», sobre líneas en crédito. */
export function creditNetIfAccepted(
  r: { items: readonly CreditSourceLine[]; offerShippingFeeCents?: number | null },
  bonusPct: number,
  item: CreditSourceLine & { revisedPriceCents?: number | null },
): number {
  return projectPayoutNetCents(
    { lines: creditProjectionLines(r.items, bonusPct), offerShippingFeeCents: r.offerShippingFeeCents },
    { itemId: item.id, priceCents: creditOfCents(item, item.revisedPriceCents as number, bonusPct) },
  ).netCents;
}

export interface StoreCreditRow {
  status: string;
  offerState?: string | null;
  closedAt?: Date | null;
  paidAt?: Date | null;
  payoutMethod?: SellPayoutMethod | null;
  /** SC-1: CLABE ya revelada ⇒ la elección está fijada. */
  payoutLockedAt?: Date | null;
  storeCreditBonusPct?: number | null;
  offerShippingFeeCents?: number | null;
  payoutCreditGrossCents?: number | null;
  payoutCreditNetCents?: number | null;
  payoutCashEquivalentNetCents?: number | null;
}

/**
 * §6 `storeCredit` de una solicitud: `null` = no hay crédito que enseñar. Antes del pago, las cifras se DERIVAN de las líneas
 * tal como se pagarían; pagada en crédito, lo SELLADO. Apagado y sin haber elegido crédito ⇒ `null` (como hoy).
 */
export function sellStoreCreditOf(r: StoreCreditRow, lines: readonly CreditSourceLine[], enabled: boolean): SellStoreCreditDTO | null {
  const pct = r.storeCreditBonusPct;
  if (pct == null || r.offerState !== 'sent') return null;
  const chosen = r.payoutMethod === 'store_credit';
  const buys = lines.filter((l) => l.offerDecision === 'buy');
  const creditLines = creditProjectionLines(lines, pct);
  const lineCredit = new Map(creditLines.map((l) => [l.id, projectPayoutNetCents({ lines: [l] }).grossCents]));
  const dtoLines = buys.map((l) => ({ itemId: l.id, creditCents: lineCredit.get(l.id) ?? 0 }));
  const shippingFeeCents = r.offerShippingFeeCents ?? 0;
  if (r.status === 'pagada') {
    if (!chosen || r.payoutCreditNetCents == null || r.payoutCreditGrossCents == null) return null;
    return {
      bonusPct: pct,
      grossCents: r.payoutCreditGrossCents,
      shippingFeeCents,
      netCents: r.payoutCreditNetCents,
      canChoose: false,
      cannotChooseReason: 'settled',
      lines: dtoLines,
      cashNetCents: r.payoutCashEquivalentNetCents ?? 0,
    };
  }
  if (isTerminalSellRequestStatus(r.status as never) || r.closedAt != null || (!enabled && !chosen)) return null;
  const cash = projectPayoutNetCents({ lines, offerShippingFeeCents: r.offerShippingFeeCents });
  const credit = projectPayoutNetCents({ lines: creditLines, offerShippingFeeCents: r.offerShippingFeeCents });
  return {
    bonusPct: pct,
    grossCents: credit.grossCents,
    shippingFeeCents: credit.shippingFeeCents,
    netCents: credit.netCents,
    canChoose: r.paidAt == null && r.payoutLockedAt == null,
    cannotChooseReason: r.paidAt != null ? 'settled' : r.payoutLockedAt != null ? 'locked' : null,
    lines: dtoLines,
    cashNetCents: cash.netCents,
  };
}
