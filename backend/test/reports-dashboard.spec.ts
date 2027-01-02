/**
 * reports-dashboard.spec.ts — §REPORTES-TABLERO: lo PURO (TB-7 comparaciones, TB-14 puentes, TB-15 reglas de título,
 * historia de inventario, origen de un pedido y periodos cerrados de Marketing en el export).
 */
import { InventoryStatus } from '@prisma/client';
import * as T from '../src/modules/admin/reports-dashboard/dashboard-titles';
import { bucketPrevious, changeBpsOf, changeOf, compareRange, countDelta, matrixMonths, moneyDelta, readFrame, scanRange } from '../src/modules/admin/reports-dashboard/dashboard-period';
import { compareInfo } from '../src/modules/admin/reports-dashboard/dashboard-common';
import { inStockAt, pieceHistory, unavailableAt, withRecoveries } from '../src/modules/admin/reports-dashboard/inventory-history';
import { bridgeSteps, waterfallOf } from '../src/modules/admin/reports-dashboard/finance-dashboard.service';
import type { PnlCell } from '../src/modules/admin/reports-dashboard/dashboard-scan';
import { PNL_LINES } from '../src/modules/admin/pnl-allocation';
import { columnOf, zeroAcc } from '../src/modules/admin/pnl-lines';
import { funnelOf, originOfOrder } from '../src/modules/marketing/marketing-dashboard.service';
import { DashboardExportService } from '../src/modules/admin/reports-dashboard/dashboard-export.service';

const NOW = new Date('2027-01-02T18:00:00Z');
const frame = (from: string, to: string, extra: Record<string, unknown> = {}, now = NOW) => readFrame({ from, to, ...extra }, now);

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('TB-7 — periodos y comparaciones con reloj fijo', () => {
  it('`prev`: desde el día 1 resta N meses (en curso: mismos días); otro periodo, los mismos días antes', () => {
    expect(frame('2026-11-01', '2026-11-30').cmp).toMatchObject({ from: '2026-10-01', to: '2026-10-31' });
    expect(frame('2027-01-01', '2027-01-02').cmp).toMatchObject({ from: '2026-12-01', to: '2026-12-02' });
    expect(frame('2026-07-01', '2026-12-31').cmp).toMatchObject({ from: '2026-01-01', to: '2026-06-30' });
    expect(frame('2026-12-27', '2027-01-02').cmp).toMatchObject({ from: '2026-12-20', to: '2026-12-26' });
  });

  it('`year` y 29-feb: se recorta el día inexistente y se avisa', () => {
    const f = frame('2028-02-29', '2028-02-29', { compare: 'year' }, new Date('2028-03-05T18:00:00Z'));
    // `_R` §2: el último día de un mes va al último del mes destino SIN rótulo.
    expect(f.cmp).toEqual({ from: '2027-02-28', to: '2027-02-28', clamped: false });
    expect(compareRange('prev', { from: '2027-03-01', to: '2027-03-30' })).toEqual({ from: '2027-02-01', to: '2027-02-28', clamped: true });
  });

  it('cubos: mes −1 (en curso, mismos días), semana y día −7, `year` −12', () => {
    expect(bucketPrevious('prev', 'month', { from: '2027-01-01', to: '2027-01-02' })).toEqual({ from: '2026-12-01', to: '2026-12-02' });
    expect(bucketPrevious('prev', 'day', { from: '2026-12-15', to: '2026-12-15' })).toEqual({ from: '2026-12-08', to: '2026-12-08' });
    expect(bucketPrevious('prev', 'week', { from: '2026-12-07', to: '2026-12-13' })).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(bucketPrevious('year', 'week', { from: '2026-12-07', to: '2026-12-13' })).toEqual({ from: '2025-12-07', to: '2025-12-13' });
  });

  it('tienda nueva: `basis` none/partial/complete y variaciones sin NaN ni ceros falsos', () => {
    const f = frame('2026-11-01', '2026-11-30');
    expect(compareInfo(f, '2026-10-15')).toMatchObject({ basis: 'partial', dataSince: '2026-10-15' });
    expect(compareInfo(f, '2026-11-05').basis).toBe('none');
    expect(compareInfo(f, '2026-09-01').basis).toBe('complete');
    expect(compareInfo(f, null).basis).toBe('none');
    expect(moneyDelta(100, null)).toEqual({ cents: 100, previousCents: null, deltaCents: null, deltaBps: null });
    expect(moneyDelta(100, 0).deltaBps).toBeNull();
    expect(countDelta(null, 3).deltaValue).toBeNull();
    expect(changeOf(null, 5, true)).toEqual({ previous: 5, diffBps: null });
  });

  it('`groupBy` fuera de tope ⇒ 400 con `allowed`; defecto según meses; el tramo barrido cubre comparación y matriz', () => {
    expect(() => frame('2026-01-01', '2026-12-31', { groupBy: 'day' })).toThrow(expect.objectContaining({ response: expect.anything() }));
    expect(frame('2026-12-01', '2026-12-31').groupBy).toBe('day');
    expect(frame('2026-11-01', '2026-12-31').groupBy).toBe('month');
    expect(() => frame('2027-01-01', '2027-01-03')).toThrow();
    const f = frame('2026-12-01', '2026-12-31', { compare: 'year' });
    const months = matrixMonths(f.to, '2026-03-10');
    expect(months).toHaveLength(10);
    expect(scanRange(f, months)).toEqual({ from: '2025-12-01', to: '2026-12-31' });
    expect(matrixMonths(f.to, null)).toEqual([]);
  });
});

describe('TB-14 — los puentes cierran al centavo', () => {
  it('pedidos × venta por pedido: N ≥ 500 con negativos; sin pedidos ⇒ `null`', () => {
    const r = rng(5);
    for (let i = 0; i < 700; i++) {
      const s0 = Math.floor(r() * 2_000_000) - 300_000;
      const s1 = Math.floor(r() * 2_000_000) - 300_000;
      const n0 = 1 + Math.floor(r() * 400);
      const n1 = 1 + Math.floor(r() * 400);
      const b = T.ordersBridgeOf(s0, n0, s1, n1)!;
      expect(b[0].cents + b[1].cents).toBe(s1 - s0);
      expect(Math.abs(b[0].cents - ((n1 - n0) * s0) / n0)).toBeLessThanOrEqual(0.5);
    }
    expect(T.ordersBridgeOf(100, 0, 200, 2)).toBeNull();
    expect(T.ordersBridgeOf(100, 1, 0, 0)).toBeNull();
  });

  it('puente de ventas (por línea y por colección) y cascada: Σ pasos = Δ, N ≥ 500', () => {
    const r = rng(9);
    const cur = { from: '2026-12-01', to: '2026-12-31' };
    const prev = { from: '2026-11-01', to: '2026-11-30' };
    for (let i = 0; i < 500; i++) {
      const cells: PnlCell[] = Array.from({ length: 1 + Math.floor(r() * 25) }, () => ({
        day: r() < 0.5 ? '2026-12-10' : '2026-11-10',
        setId: r() < 0.15 ? null : `s${Math.floor(r() * 8)}`,
        line: PNL_LINES[Math.floor(r() * PNL_LINES.length)],
        acc: { ...zeroAcc(), grossSalesCents: Math.floor(r() * 9000), refundsCents: Math.floor(r() * 3000), cogsCents: Math.floor(r() * 2000), paymentFeeCents: Math.floor(r() * 300), shippingResultCents: Math.floor(r() * 600) - 300 },
      }));
      for (const line of ['all', PNL_LINES[i % PNL_LINES.length]] as const) {
        const mine = cells.filter((c) => line === 'all' || c.line === line);
        const net = (day: string) => mine.filter((c) => c.day.slice(0, 7) === day).reduce((s, c) => s + columnOf(c.acc).netSalesCents, 0);
        const steps = bridgeSteps(cells, cur, prev, { line, setId: null }, new Map());
        expect(steps.reduce((s, x) => s + x.cents, 0)).toBe(net('2026-12') - net('2026-11'));
        if (line !== 'all') expect(steps.filter((s) => s.key !== 'others' && s.key !== 'none').length).toBeLessThanOrEqual(3);
      }
      const col = columnOf(cells[0].acc);
      for (const fixed of [null, Math.floor(r() * 5000)]) {
        const w = waterfallOf(col, fixed);
        const last = w[w.length - 1];
        expect(w.slice(0, -1).reduce((s, x) => s + x.cents, 0)).toBe(last.cents);
        expect(last.key).toBe(fixed === null ? 'contribution' : 'result');
      }
    }
  });
});

describe('TB-15 — cada `ruleId` y sus bordes', () => {
  const lead = (cents: number, previousCents: number | null, orders = 2, basis: 'complete' | 'partial' | 'none' = 'complete') =>
    T.leadTitle({ cents, previousCents, orders, previousOrders: 1, compare: 'prev', basis });

  it('lead', () => {
    expect(lead(0, 0, 0).ruleId).toBe('lead.empty');
    expect(lead(0, null, 0, 'none').ruleId).toBe('lead.empty');
    expect(lead(500, null).ruleId).toBe('lead.noBase');
    expect(lead(500, 100, 2, 'none').ruleId).toBe('lead.noBase');
    expect(lead(10_050, 10_000).ruleId).toBe('lead.same');
    expect(lead(10_100, 10_000).ruleId).toBe('lead.more');
    expect(lead(50, 100, 2, 'partial')).toMatchObject({ ruleId: 'lead.less', vars: { deltaCents: 50, deltaBps: 5000, partial: 'yes' } });
    expect(lead(1000, 100).vars).toMatchObject({ ratio: 10 });
    expect(lead(-500, 100).ruleId).toBe('lead.less');
    expect((lead(500, 0).vars as { deltaBps: number | null }).deltaBps).toBeNull();
  });

  it('sub', () => {
    const sub = (g: number, pg: number | null, m: number | null = 3000, pm: number | null = 3000) =>
      T.subTitle({ empty: false, grossProfitCents: g, previousGrossProfitCents: pg, marginBps: m, previousMarginBps: pm, minMarginBps: 2500, basis: 'complete' });
    expect(T.subTitle({ empty: true, grossProfitCents: 0, previousGrossProfitCents: 0, marginBps: null, previousMarginBps: null, minMarginBps: null, basis: 'none' }).ruleId).toBe('sub.empty');
    expect(sub(100, null).ruleId).toBe('sub.noBase');
    expect(sub(1000, 500)).toMatchObject({ ruleId: 'sub.up', vars: { margin: 'held', belowMin: 'no' } });
    expect(sub(500, 1000, 2000, 3000)).toMatchObject({ ruleId: 'sub.down', vars: { margin: 'down', belowMin: 'yes', marginDiffBps: 1000 } });
    expect(sub(1000, 1000, 3030, 3000)).toMatchObject({ ruleId: 'sub.flat', vars: { margin: 'up' } });
    expect(sub(1, 2, null, null).vars).toMatchObject({ margin: 'none', marginDiffBps: null });
  });

  it('gráfica: vacía, 1 cubo, plana, 1 cerrado, todo negativo, neutra, mejor/peor con empate y cubo en curso', () => {
    const pts = (values: (number | null)[], lastInProgress = false) =>
      values.map((value, i) => ({ from: `2026-0${i + 1}-01`, to: `2026-0${i + 1}-28`, value, inProgress: lastInProgress && i === values.length - 1 }));
    const o = { metric: 'netSales', grain: 'month' as const, unit: 'cents' as const };
    expect(T.chartTitle(pts([]), o).ruleId).toBe('chart.empty');
    expect(T.chartTitle(pts([0, 0, null]), o).ruleId).toBe('chart.empty');
    expect(T.chartTitle(pts([null, 5]), o).ruleId).toBe('chart.single');
    expect(T.chartTitle(pts([5, 5, 5]), o).ruleId).toBe('chart.flat');
    expect(T.chartTitle(pts([5, 9], true), o).ruleId).toBe('chart.onlyClosed');
    expect(T.chartTitle(pts([-5, -2, -9]), o)).toMatchObject({ ruleId: 'chart.leastBad', vars: { bestValue: -2 } });
    expect(T.chartTitle(pts([1, 7, 2]), { ...o, neutral: true }).ruleId).toBe('chart.peak');
    expect(T.chartTitle(pts([3, 7, 7, 3, 99], true), o)).toMatchObject({ ruleId: 'chart.bestWorst', vars: { bestFrom: '2026-02-01', worstFrom: '2026-01-01', bestValue: 7, worstValue: 3, lowerIsBetter: 'no' } });
    expect(T.chartTitle(pts([3, 7]), { ...o, lowerIsBetter: true })).toMatchObject({ vars: { bestValue: 3, worstValue: 7, lowerIsBetter: 'yes' } });
  });

  it('puentes, cascada y tarjetas', () => {
    const steps = [{ key: 'raw', label: null, cents: 300 }, { key: 'sealed', label: null, cents: -100 }];
    expect(T.bridgeTitle({ basis: 'none', previousCents: null, cents: 5, steps }).ruleId).toBe('bridge.noBase');
    expect(T.bridgeTitle({ basis: 'complete', previousCents: 10_000, cents: 10_010, steps }).ruleId).toBe('bridge.flat');
    expect(T.bridgeTitle({ basis: 'complete', previousCents: 100, cents: 100 + 500, steps }).ruleId).toBe('bridge.partOf');
    expect(T.bridgeTitle({ basis: 'complete', previousCents: 100, cents: 300, steps })).toMatchObject({ ruleId: 'bridge.drives', vars: { key: 'raw', shareBps: null } });
    expect(T.bridgeTitle({ basis: 'complete', previousCents: 100, cents: 200, steps: [] }).ruleId).toBe('bridge.flat');
    expect(T.ordersBridgeTitle(null, null, 5).ruleId).toBe('ordersBridge.noBase');
    expect(T.ordersBridgeTitle([{ key: 'orders', cents: 0 }, { key: 'ticket', cents: 0 }], 100, 100).ruleId).toBe('ordersBridge.flat');
    expect(T.ordersBridgeTitle([{ key: 'orders', cents: 60 }, { key: 'ticket', cents: 40 }], 100, 200).ruleId).toBe('ordersBridge.byOrders');
    expect(T.ordersBridgeTitle([{ key: 'orders', cents: 10 }, { key: 'ticket', cents: -90 }], 200, 120)).toMatchObject({ ruleId: 'ordersBridge.byTicket', vars: { direction: 'down' } });
    expect(T.waterfallTitle({ netSalesCents: 0, resultCents: -5, filtered: false }).ruleId).toBe('waterfall.empty');
    expect(T.waterfallTitle({ netSalesCents: 20_000, resultCents: 5000, filtered: true })).toMatchObject({ ruleId: 'waterfall.keeps', vars: { perHundredCents: 2500, beforeFixed: 'yes' } });
    expect(T.waterfallTitle({ netSalesCents: 20_000, resultCents: -5000, filtered: false }).ruleId).toBe('waterfall.loses');
    expect(T.productsTitle([]).ruleId).toBe('products.empty');
    expect(T.productsTitle([{ name: 'A', line: 'raw', pieces: 1, netSalesCents: 5 }]).ruleId).toBe('products.top');
    expect(T.customersTitle(0, 0).ruleId).toBe('customers.empty');
    expect(T.customersTitle(1, 3)).toMatchObject({ ruleId: 'customers.returning', vars: { returningBps: 2500, orders: 4 } });
    expect([null, 10_001, 9999, 10_000].map((v) => T.buyTitle(v).ruleId)).toEqual(['buy.empty', 'buy.over', 'buy.under', 'buy.equal']);
    expect([T.opsTitle(0, 0), T.opsTitle(3, 1), T.opsTitle(2, 2), T.opsTitle(1, 3)].map((x) => x.ruleId)).toEqual(['ops.empty', 'ops.backlog', 'ops.allOut', 'ops.allOut']);
    expect([T.shipTitle(null), T.shipTitle(0), T.shipTitle(5)?.ruleId, T.shipTitle(-5)?.ruleId]).toEqual([null, null, 'ship.pays', 'ship.costs']);
  });

  it('inventario y marketing', () => {
    const inv = (value: number | null, previous: number | null, basis: 'complete' | 'none' = 'complete') => T.inventoryLead({ unit: 'cents', value, previous, compare: 'prev', basis }).ruleId;
    expect([inv(null, 5), inv(0, 0), inv(5, null), inv(5, 4, 'none'), inv(1000, 1001), inv(20, 10), inv(10, 20)]).toEqual(['inv.empty', 'inv.empty', 'inv.noBase', 'inv.noBase', 'inv.same', 'inv.more', 'inv.less']);
    const mkt = (measured: boolean, visits: number | null, previous: number | null) => T.marketingLead({ measured, visits, previous, compare: 'year', basis: 'complete' }).ruleId;
    expect([mkt(false, 5, 5), mkt(true, null, 5), mkt(true, 0, 0), mkt(true, 9, null), mkt(true, 1000, 1001), mkt(true, 20, 10), mkt(true, 1, 10)]).toEqual([
      'mkt.unmeasured',
      'mkt.unmeasured',
      'mkt.empty',
      'mkt.noBase',
      'mkt.same',
      'mkt.more',
      'mkt.less',
    ]);
  });
});

describe('Historia de inventario, origen de pedido y periodos cerrados del export', () => {
  const m = (day: string, fromStatus: InventoryStatus | null, toStatus: InventoryStatus | null) => ({ day, fromStatus, toStatus });

  it('reconstruye la condición por día y detecta la historia que no cuadra', () => {
    const h = pieceHistory('2026-01-10', true, [m('2026-02-01', 'listed', 'damaged'), m('2026-03-01', 'damaged', 'in_stock')]);
    expect(h.explained).toBe(true);
    expect(['2026-01-09', '2026-01-10', '2026-01-31', '2026-02-01', '2026-03-01'].map((d) => inStockAt(h, d))).toEqual([false, true, true, false, true]);
    expect(pieceHistory('2026-01-10', false, []).explained).toBe(false);
    expect(pieceHistory('2026-01-10', true, []).explained).toBe(true);
    expect(pieceHistory('2026-01-10', true, [m('2026-02-01', 'listed', 'lost')]).explained).toBe(false);
    expect(pieceHistory('2026-01-10', false, [m('2026-02-01', 'listed', 'lost'), m('2026-03-01', 'listed', 'lost')]).explained).toBe(false);
    expect([unavailableAt(99, 1), unavailableAt(98, 1), unavailableAt(0, 0)]).toEqual([false, true, false]);
  });

  it('bóveda `recuperada`: la entrada sale de la bitácora (el primer registro tras el `refund_return`), sin duplicar', () => {
    const at = (d: string) => new Date(`2026-${d}T18:00:00Z`);
    const row = (d: string, fromStatus: InventoryStatus, toStatus: InventoryStatus, reason = 'adjustment') => ({ createdAt: at(d), fromStatus, toStatus, reason });
    const back = [row('01-10', 'listed', 'in_custody', 'sale'), row('02-01', 'in_custody', 'picking', 'refund_return')];
    const added = (rows: ReturnType<typeof row>[], logs: string[]) => withRecoveries(rows, logs.map(at)).filter((m) => m.reason === 'inferred_recovery').map((m) => m.createdAt);
    expect(added(back, ['02-05', '02-09'])).toEqual([at('02-05')]);
    expect(added(back, [])).toEqual([]);
    expect(added(back, ['01-20'])).toEqual([]);
    expect(added([row('01-10', 'picking', 'picking')], ['02-05'])).toEqual([]);
    expect(added([...back, row('02-05', 'picking', 'listed')], ['02-05'])).toEqual([]);
    expect(withRecoveries([...back, row('03-01', 'listed', 'lost', 'lost')], [at('02-05')]).map((m) => m.toStatus)).toEqual(['in_custody', 'picking', 'listed', 'lost']);
  });

  it('variación por fila y paso del embudo', () => {
    expect([changeBpsOf(150, 100), changeBpsOf(50, -100), changeBpsOf(5, 0), changeBpsOf(5, null), changeBpsOf(null, 5)]).toEqual([5000, 15000, null, null, null]);
    const f = funnelOf([
      { step: 'sessions', count: 200, previous: 100 },
      { step: 'view_item', count: 50, previous: 0 },
      { step: 'add_to_cart', count: 0, previous: null },
      { step: 'purchase', count: 0, previous: 3 },
    ]);
    expect(f.map((s) => [s.changeBps, s.passBps])).toEqual([[10000, null], [null, 2500], [null, 0], [-10000, null]]);
  });

  it('origen del pedido: los cinco grupos', () => {
    expect([originOfOrder('chatgpt', ''), originOfOrder('chatgpt.com', 'referral'), originOfOrder('google', ''), originOfOrder('instagram', 'paid'), originOfOrder('', '')]).toEqual([
      'ai',
      'ai',
      'google',
      'instagram_paid',
      'direct_other',
    ]);
  });

  // Al 2-ene, diciembre aún no está cerrado para Marketing (misma regla que la exportación de hoy).
  it('Marketing en el export: solo meses o semanas CERRADOS completos; tope 12 meses / 26 semanas (los más recientes)', () => {
    const svc = new DashboardExportService({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const months = svc.closedPeriods({ from: '2025-01-01', to: '2027-01-02', groupBy: 'month' } as never, NOW);
    expect([months.periods.length, months.cut, months.periods[0].from, months.periods[11].from]).toEqual([12, true, '2025-12-01', '2026-11-01']);
    expect(svc.closedPeriods({ from: '2026-12-02', to: '2026-12-31', groupBy: 'month' } as never, NOW).periods).toEqual([]);
    const weeks = svc.closedPeriods({ from: '2026-12-01', to: '2027-01-02', groupBy: 'day' } as never, NOW);
    expect(weeks.periods.map((p) => p.from)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21']);
  });
});
