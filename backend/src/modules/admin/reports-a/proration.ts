/**
 * proration.ts — §REPORTES-A (API_CONTRACT_REPORTES §4 «Prorrateo exacto»): reparto por día de un monto mensual en centavos enteros.
 * El día d (1..N) de un mes de N días cuesta `floor(m·d/N) − floor(m·(d−1)/N)` ⇒ un mes completo suma EXACTAMENTE `m` y cualquier
 * partición de periodos suma lo mismo (la suma de los días de un tramo telescopa a `floor(m·b/N) − floor(m·(a−1)/N)`).
 * Sirve para gastos fijos y para la meta mensual (mismo prorrateo). Puro: sin reloj ni base. Meses y días civiles de México (`Ymd`).
 */
import type { Ymd } from '../../sales-analytics/sales-period';

/** `'YYYY-MM'` de un día. */
export const monthOfYmd = (ymd: Ymd): string => ymd.slice(0, 7);

export function daysInMonth(ym: string): number {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Costo del día `d` (1..N) de un mes de `N` días con monto mensual `m`. */
export function dayCostCents(m: number, d: number, n: number): number {
  return Math.floor((m * d) / n) - Math.floor((m * (d - 1)) / n);
}

/** Suma de los días `a..b` (1..N) del mes: `floor(m·b/N) − floor(m·(a−1)/N)`. */
export function spanCostCents(m: number, a: number, b: number, n: number): number {
  return Math.floor((m * b) / n) - Math.floor((m * (a - 1)) / n);
}

/** Meses civiles `'YYYY-MM'` que toca `[from, to]` (cerrado), en orden. */
export function monthsOfRange(from: Ymd, to: Ymd): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endY = Number(to.slice(0, 4));
  const endM = Number(to.slice(5, 7));
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/**
 * Σ por mes civil del prorrateo de `monthlyOf(mes)` sobre `[from, to]` (cerrado; `from <= to`). Mes completo = monto exacto.
 */
export function prorateRange(from: Ymd, to: Ymd, monthlyOf: (ym: string) => number): number {
  let total = 0;
  for (const ym of monthsOfRange(from, to)) {
    const n = daysInMonth(ym);
    const a = ym === monthOfYmd(from) ? Number(from.slice(8, 10)) : 1;
    const b = ym === monthOfYmd(to) ? Number(to.slice(8, 10)) : n;
    total += spanCostCents(monthlyOf(ym), a, b, n);
  }
  return total;
}
