/**
 * fixed-costs-model.ts — §REPORTES-A (API_CONTRACT_REPORTES_A §6.4): los gastos fijos de un periodo, PURO (sin base ni reloj).
 * Monto de un concepto en el mes M = el de su última fila con `effectiveMonth <= M` (0 si no hay). Un archivado deja de contar desde
 * el mes de su archivado (la historia y los periodos anteriores no cambian). Fijos del periodo = Σ por mes civil MX y concepto con
 * prorrateo por día (`proration.ts`): mes completo = monto exacto; trimestre/semestre/año completos = suma exacta de meses.
 */
import type { Ymd } from '../../sales-analytics/sales-period';
import { monthOfYmd, monthsOfRange, daysInMonth, spanCostCents } from './proration';

export interface FixedCostConceptRow {
  id: string;
  name: string;
  presetKey: string | null;
  /** Mes MX `'YYYY-MM'` del archivado, o `null`. */
  archivedMonth: string | null;
  /** Filas ordenadas por `effectiveMonth` ascendente (`'YYYY-MM'`). */
  amounts: { month: string; monthlyCents: number }[];
}

export type FixedCostsLabelKey = 'beforeFixed' | 'result' | 'partial';
export interface FixedCostsSummary {
  configured: number;
  missingCount: number;
  concepts: number;
  labelKey: FixedCostsLabelKey;
}

export const FIXED_COSTS_LABEL_ES = {
  beforeFixed: 'Resultado antes de gastos fijos',
  result: 'Resultado',
  partial: (n: number) => `Resultado (parcial: faltan ${n} gastos fijos por capturar)`,
} as const;

export class FixedCostModel {
  constructor(private readonly rows: readonly FixedCostConceptRow[]) {}

  /** Monto mensual vigente de un concepto en `ym` (0 si archivado desde antes o sin fila). */
  static monthlyOf(c: FixedCostConceptRow, ym: string): number {
    if (c.archivedMonth !== null && ym >= c.archivedMonth) return 0;
    let cur = 0;
    for (const a of c.amounts) {
      if (a.month <= ym) cur = a.monthlyCents;
      else break;
    }
    return cur;
  }

  /** Fijos de `[from, to]` por concepto (prorrateados, exactos). */
  byConcept(from: Ymd, to: Ymd): { id: string; name: string; cents: number }[] {
    const months = monthsOfRange(from, to);
    return this.rows.map((c) => {
      let cents = 0;
      for (const ym of months) {
        const n = daysInMonth(ym);
        const a = ym === monthOfYmd(from) ? Number(from.slice(8, 10)) : 1;
        const b = ym === monthOfYmd(to) ? Number(to.slice(8, 10)) : n;
        cents += spanCostCents(FixedCostModel.monthlyOf(c, ym), a, b, n);
      }
      return { id: c.id, name: c.name, cents };
    });
  }

  centsFor(from: Ymd, to: Ymd): number {
    return this.byConcept(from, to).reduce((s, c) => s + c.cents, 0);
  }

  /** Conceptos activos al fin del periodo: con monto vigente (`configured`) y sin monto (`missingCount`). */
  summary(to: Ymd): FixedCostsSummary {
    const ym = monthOfYmd(to);
    let configured = 0;
    let missing = 0;
    for (const c of this.rows) {
      if (c.archivedMonth !== null && ym >= c.archivedMonth) continue;
      if (c.amounts.some((a) => a.month <= ym)) configured += 1;
      else missing += 1;
    }
    const labelKey: FixedCostsLabelKey = configured === 0 ? 'beforeFixed' : missing === 0 ? 'result' : 'partial';
    return { configured, missingCount: missing, concepts: configured + missing, labelKey };
  }
}
