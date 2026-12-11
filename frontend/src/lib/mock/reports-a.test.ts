import { beforeEach, describe, expect, it } from 'vitest';
import { mockBuylistProfit, mockBuylistSeries, mockHeadline, mockInventoryAging, mockOperationsFlow, mockPnlCumulative, mockPutReportSettings, mockReportSettings, mockSettingsReset } from './reports-a';
import { mockFixedCostAmount, mockFixedCostCreate, mockFixedCosts, mockFixedCostsReset, mockFixedSummary } from './fixed-costs-store';
import { mockPnlReport } from './pnl-lines';

/** Servidor falso de §REPORTES-A: mismas formas, invariantes y validaciones del contrato (RA-4, RA-8, RA-6, RA-7 en pequeño). */
const R = { from: '2026-11-01', to: '2026-11-30', kind: 'month' as const };
beforeEach(() => {
  mockSettingsReset();
  mockFixedCostsReset();
});

describe('ajustes (RA-4)', () => {
  it('defectos del contrato', () => {
    expect(mockReportSettings().settings).toEqual({ attentionBps: 500, marginDropBps: 100, minMarginBps: null, monthlyGoalCents: null, idleDays: 90, juntaSections: ['trend', 'byLine', 'topSets', 'goals', 'toDate', 'queues'], rankingSize: 5 });
  });
  it.each([
    ['attentionBps', 0, false], ['attentionBps', 1, true], ['attentionBps', 5000, true], ['attentionBps', 5001, false], ['attentionBps', 1.5, false], ['attentionBps', 'x', false],
    ['marginDropBps', 2000, true], ['marginDropBps', 2001, false], ['minMarginBps', 0, true], ['minMarginBps', 10_001, false], ['monthlyGoalCents', 0, false], ['monthlyGoalCents', 1, true],
    ['idleDays', 6, false], ['idleDays', 7, true], ['idleDays', 730, true], ['idleDays', 731, false], ['rankingSize', 2, false], ['rankingSize', 3, true], ['rankingSize', 20, true], ['rankingSize', 21, false],
  ] as const)('%s = %j ⇒ %s', (k, v, ok) => {
    const run = () => mockPutReportSettings({ [k]: v } as never);
    if (ok) expect(run()).toBeTruthy();
    else expect(run).toThrow(expect.objectContaining({ status: 422, details: { field: k } }));
  });
  it('parcial no toca el resto; null = defecto; clave desconocida ⇒ 400; secciones sin repetidos ni ids desconocidos', () => {
    mockPutReportSettings({ rankingSize: 10, idleDays: 60 });
    mockPutReportSettings({ rankingSize: null });
    expect(mockReportSettings().settings).toMatchObject({ rankingSize: 5, idleDays: 60, attentionBps: 500 });
    expect(() => mockPutReportSettings({ nope: 1 } as never)).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => mockPutReportSettings({ juntaSections: ['trend', 'trend'] })).toThrow(expect.objectContaining({ status: 422 }));
    expect(() => mockPutReportSettings({ juntaSections: ['x'] as never })).toThrow(expect.objectContaining({ status: 422 }));
    expect(mockPutReportSettings({ juntaSections: [] }).settings.juntaSections).toEqual([]);
  });
});

describe('titular y etiquetas (§2)', () => {
  it('cambiar U/M cambia la regla del mismo caso', () => {
    const before = mockHeadline('ventas', R).headline!.ruleId;
    mockPutReportSettings({ attentionBps: 5000, marginDropBps: 2000 });
    const after = mockHeadline('ventas', R).headline!.ruleId;
    expect(before).not.toBe(after);
    expect(after).toBe('flat');
  });
  it('sin rango ⇒ noBase; meta ⇒ aboveGoal/belowGoal sustituye la etiqueta', () => {
    expect(mockHeadline('junta', {}).headline!.ruleId).toBe('noBase');
    mockPutReportSettings({ monthlyGoalCents: 1 });
    expect(mockHeadline('junta', R).figures.netSalesCents!.label).toBe('aboveGoal');
    mockPutReportSettings({ monthlyGoalCents: 10_000_000_000 });
    expect(mockHeadline('junta', R).figures.netSalesCents!.label).toBe('belowGoal');
  });
});

describe('series y 4 datos nuevos', () => {
  it('acumulado: el último cubo = total (RA-8) y es monótono', () => {
    const s = mockPnlCumulative({ ...R, groupBy: 'day' });
    expect(s.buckets).toHaveLength(30);
    expect(s.buckets.at(-1)!.cumulative.netSalesCents).toBe(s.total.netSalesCents);
    for (let i = 1; i < s.buckets.length; i++) expect(s.buckets[i].cumulative.netSalesCents).toBeGreaterThanOrEqual(s.buckets[i - 1].cumulative.netSalesCents);
  });
  it('buylist/series: Σ cubos = total; operations/flow: Σ = total', () => {
    const b = mockBuylistSeries({ ...R, groupBy: 'day' });
    expect(b.buckets.reduce((s, x) => s + x.paidCents, 0)).toBe(b.total.paidCents);
    const f = mockOperationsFlow(R);
    expect(f.days.reduce((s, x) => s + x.shipmentsOut, 0)).toBe(f.total.shipmentsOut);
  });
  it('buylist/profit: profitCents = vendido − costo − guía + tarifa; «potencial» fuera de la suma (RA-6)', () => {
    const t = mockBuylistProfit(R).totals;
    expect(t.profitCents).toBe(t.soldRevenueNetCents - t.soldCostCents - t.guideCostCents + t.retainedFeeCents);
    expect(t.piecesSold + t.piecesUnsold).toBe(t.piecesBought);
  });
  it('aging: Σ cubos = total; idleDays=60 aumenta lo parado (RA-7)', () => {
    const a = mockInventoryAging();
    expect(a.buckets.reduce((s, b) => s + b.pieces, 0)).toBe(a.total.pieces);
    expect(a.buckets.reduce((s, b) => s + (b.costCents ?? 0), 0)).toBe(a.total.costCents);
    const idle90 = a.idle.pieces;
    mockPutReportSettings({ idleDays: 60 });
    expect(mockInventoryAging().idle.pieces).toBeGreaterThan(idle90);
  });
});

describe('gastos fijos y resultado (RA-9 en pequeño)', () => {
  it('sin captura: resultCents null y 0 configurados; con captura: resultado = contribución − fijos', () => {
    const r0 = mockPnlReport(R);
    expect(r0.total.resultCents).toBeNull();
    expect(r0.fixedCosts).toEqual({ configured: 0, missingCount: 6, concepts: 6 });
    const id = mockFixedCosts().data[0].id;
    mockFixedCostAmount(id, { monthlyCents: 100_000, effectiveMonth: '2026-11' });
    const r1 = mockPnlReport(R);
    expect(r1.fixedCosts).toEqual({ configured: 1, missingCount: 5, concepts: 6 });
    expect(r1.total.resultCents).toBe(r1.total.contributionCents - r1.total.fixedCostsCents!);
    expect(r1.total.contributionCents).toBe(r0.total.contributionCents); // el invariante no cambia
  });
  it('mismo nombre con otras mayúsculas ⇒ 409; monto inválido ⇒ 422', () => {
    expect(() => mockFixedCostCreate({ name: 'vercel  (PÁGINA)'.replace('PÁGINA', 'página'), monthlyCents: 1 })).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => mockFixedCostAmount(mockFixedCosts().data[0].id, { monthlyCents: -1, effectiveMonth: '2026-11' })).toThrow(expect.objectContaining({ status: 422 }));
    expect(mockFixedSummary().concepts).toBe(6);
  });
});
