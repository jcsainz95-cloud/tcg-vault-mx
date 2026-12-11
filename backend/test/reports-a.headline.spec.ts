/**
 * §REPORTES-A (RA-1, RA-2) — `buildHeadline` (función pura): reglas, bordes ±U, caída de margen = M, `deltaBps:null`, basis,
 * apoyos, etiquetas, determinismo, frases es/en con las mismas variables.
 */
import {
  buildHeadline,
  HEADLINE_AREAS,
  labelOf,
  marginLabel,
  roundHalfAway,
  type HeadlineArea,
  type HeadlineSettings,
  type PeriodIn,
  type PnlHeadlineIn,
  type VentasHeadlineIn,
} from '../src/modules/admin/reports-a/headline';
import { fmtPct, HEADLINE_TEMPLATES, renderHeadlineItem, templateVars } from '../src/modules/admin/reports-a/headline-phrases';

const S: HeadlineSettings = { attentionBps: 500, marginDropBps: 100, minMarginBps: null, idleDays: 90 };
const period = (basis: PeriodIn['basis'] = 'complete'): PeriodIn => ({ basis, dataSince: basis === 'partial' ? '2026-09-01' : null, kind: 'month', clamped: false, toDate: false });
const delta = (value: number, deltaBps: number | null) => ({ value, previous: deltaBps === null ? null : 1000, deltaBps });

function pnl(deltaBps: number | null, over: Partial<PnlHeadlineIn> = {}): PnlHeadlineIn {
  return {
    period: period(),
    netSales: delta(100_000, deltaBps),
    grossProfit: delta(40_000, 0),
    result: delta(30_000, 0),
    resultAfterFixed: false,
    marginBps: 4000,
    previousMarginBps: 4000,
    lines: [],
    ops: null,
    goal: null,
    ...over,
  };
}
const ventas = (d: number | null, over: Partial<VentasHeadlineIn> = {}): VentasHeadlineIn => ({
  ...pnl(d),
  orders: delta(10, 0),
  avgTicket: delta(10_000, 0),
  refunds: delta(0, 0),
  ...over,
});
const compras = (d: number | null, p: PeriodIn | null = period()) => ({
  period: p,
  paid: delta(50_000, d),
  profit: delta(1, 0),
  recoveredBps: delta(1, 0),
  retainedFee: delta(1, 0),
  guideMarginCents: 100,
});
const marketing = (d: number | null, p: PeriodIn | null = period()) => ({
  period: p,
  visitors: delta(300, d),
  igSessions: delta(10, 0),
  carts: delta(5, 0),
  orders: delta(1, 0),
  funnel: [
    { step: 'view_item', value: 100 },
    { step: 'add_to_cart', value: 40 },
    { step: 'begin_checkout', value: 30 },
    { step: 'orders', value: 3 },
  ],
});
const run = (area: HeadlineArea, input: unknown, s = S) => buildHeadline(area, input as never, s);
const rule = (area: HeadlineArea, input: unknown, s = S) => run(area, input, s).headline?.ruleId;

describe('buildHeadline — 5 reglas × áreas con comparación (RA-1)', () => {
  const builders: Record<string, (d: number | null, p?: PeriodIn | null) => unknown> = {
    junta: (d, p) => pnl(d, p === undefined ? {} : { period: p }),
    finanzas: (d, p) => pnl(d, p === undefined ? {} : { period: p }),
    ventas: (d, p) => ventas(d, p === undefined ? {} : { period: p }),
    compras: (d, p) => compras(d, p),
    marketing: (d, p) => marketing(d, p),
  };
  // [Δ, regla esperada]: bordes exactos de U=500 (Δ=+U ⇒ up; Δ=−U ⇒ down; Δ=−U+1 ⇒ flat; Δ=+U−1 ⇒ flat).
  const table: [number, string][] = [
    [500, 'up'],
    [499, 'flat'],
    [0, 'flat'],
    [-499, 'flat'],
    [-500, 'down'],
    [-501, 'down'],
    [2500, 'up'],
    [-2500, 'down'],
  ];
  for (const area of Object.keys(builders)) {
    for (const [d, expected] of table) {
      it(`${area}: Δ=${d} ⇒ ${expected}`, () => {
        expect(rule(area as HeadlineArea, builders[area](d))).toBe(expected);
      });
    }
    it(`${area}: deltaBps null ⇒ noBase`, () => expect(rule(area as HeadlineArea, builders[area](null))).toBe('noBase'));
    it(`${area}: basis none ⇒ noBase aunque haya Δ`, () => expect(rule(area as HeadlineArea, builders[area](900, period('none')))).toBe('noBase'));
    it(`${area}: sin periodo ⇒ noBase`, () => expect(rule(area as HeadlineArea, builders[area](900, null))).toBe('noBase'));
    it(`${area}: basis partial compara y añade partialNote`, () => {
      const out = run(area as HeadlineArea, builders[area](900, period('partial')));
      expect(out.headline?.ruleId).toBe('up');
      expect(out.supporting[out.supporting.length - 1]).toEqual({ ruleId: 'partialNote', vars: { since: '2026-09-01' } });
    });
  }
});

describe('regla 2 moreButLessMargin (solo P&L: Junta, Finanzas, Ventas)', () => {
  for (const area of ['junta', 'finanzas'] as const) {
    it(`${area}: Δ ≥ 0 y caída de margen = M ⇒ moreButLessMargin (borde)`, () => {
      expect(rule(area, pnl(0, { marginBps: 3900, previousMarginBps: 4000 }))).toBe('moreButLessMargin');
      expect(rule(area, pnl(2000, { marginBps: 3900, previousMarginBps: 4000 }))).toBe('moreButLessMargin');
    });
    it(`${area}: caída de margen = M−1 ⇒ NO (cae a up)`, () => {
      expect(rule(area, pnl(2000, { marginBps: 3901, previousMarginBps: 4000 }))).toBe('up');
    });
    it(`${area}: Δ < 0 ⇒ la regla 2 no aplica aunque caiga el margen`, () => {
      expect(rule(area, pnl(-1, { marginBps: 3000, previousMarginBps: 4000 }))).toBe('flat');
      expect(rule(area, pnl(-900, { marginBps: 3000, previousMarginBps: 4000 }))).toBe('down');
    });
    it(`${area}: margen null ⇒ la regla 2 no aplica`, () => {
      expect(rule(area, pnl(2000, { marginBps: null, previousMarginBps: 4000 }))).toBe('up');
    });
  }
  it('ventas también usa la regla 2', () => {
    expect(rule('ventas', ventas(0, { marginBps: 100, previousMarginBps: 4000 }))).toBe('moreButLessMargin');
  });
  it('compras y marketing NO usan la regla 2', () => {
    expect(rule('compras', compras(900))).toBe('up');
    expect(rule('marketing', marketing(900))).toBe('up');
  });
});

describe('cambiar U/M cambia la regla del mismo caso (≥ 4 casos)', () => {
  const cases: [string, () => PnlHeadlineIn, HeadlineSettings, string, string][] = [
    ['Δ=+300: U=500 flat ⇒ U=300 up', () => pnl(300), { ...S, attentionBps: 300 }, 'flat', 'up'],
    ['Δ=-300: U=500 flat ⇒ U=300 down', () => pnl(-300), { ...S, attentionBps: 300 }, 'flat', 'down'],
    ['Δ=+700: U=500 up ⇒ U=800 flat', () => pnl(700), { ...S, attentionBps: 800 }, 'up', 'flat'],
    ['margen −50: M=100 up ⇒ M=50 moreButLessMargin', () => pnl(1000, { marginBps: 3950, previousMarginBps: 4000 }), { ...S, marginDropBps: 50 }, 'up', 'moreButLessMargin'],
    ['margen −150: M=100 moreButLessMargin ⇒ M=200 up', () => pnl(1000, { marginBps: 3850, previousMarginBps: 4000 }), { ...S, marginDropBps: 200 }, 'moreButLessMargin', 'up'],
  ];
  for (const [name, mk, s2, a, b] of cases) {
    it(name, () => {
      expect(rule('junta', mk())).toBe(a);
      expect(rule('junta', mk(), s2)).toBe(b);
    });
  }
});

describe('áreas sin comparación', () => {
  it('inventario: stock + idle (si hay piezas paradas)', () => {
    const inp = { atReferenceCents: 5_000_00, atCostCents: 3_000_00, pendingPriceCount: 2, potentialCents: 2_000_00, custodyCents: 1, idle: { days: 90, pieces: 4, costCents: 800_00, shareBps: 2666 } };
    const out = run('inventario', inp);
    expect(out.headline?.ruleId).toBe('stock');
    expect(out.supporting.map((x) => x.ruleId)).toEqual(['idle']);
    expect(Object.values(out.figures).every((f) => f.label === 'snapshot')).toBe(true);
    expect(run('inventario', { ...inp, idle: { ...inp.idle, pieces: 0 } }).supporting).toEqual([]);
  });
  it('operación: opsClear / opsOverdue (+ reembolsos atorados)', () => {
    expect(run('operacion', { toReplaceOverdue: 0, ship: 3, vault: 1, stuckRefunds: 0, oldestOverdueDays: null }).headline?.ruleId).toBe('opsClear');
    const o = run('operacion', { toReplaceOverdue: 2, ship: 3, vault: 1, stuckRefunds: 1, oldestOverdueDays: 9 });
    expect(o.headline).toEqual({ ruleId: 'opsOverdue', vars: { n: 2, days: 9 } });
    expect(o.supporting.map((x) => x.ruleId)).toEqual(['ops']);
  });
});

describe('apoyos (máx. 2 + partialNote) y variantes por área', () => {
  const lines = [
    { line: 'sealed', netSalesCents: 60_000, contributionCents: 20_000, marginBps: 3000, contributionDeltaCents: -500 },
    { line: 'raw', netSalesCents: 40_000, contributionCents: 5_000, marginBps: 1000, contributionDeltaCents: 100 },
    { line: 'graded', netSalesCents: 0, contributionCents: 0, marginBps: null, contributionDeltaCents: -9999 },
  ];
  it('topLine (mayor contribución y menor margen; líneas sin venta no entran) + lineDown + ops: solo 2', () => {
    const out = run('junta', pnl(900, { lines, ops: { toReplaceOverdue: 1, stuckRefunds: 0, oldestOverdueDays: 3 } }));
    expect(out.supporting.map((x) => x.ruleId)).toEqual(['topLine', 'lineDown']);
    expect(out.supporting[0].vars).toMatchObject({ line: 'sealed', shareBps: 6000, lowLine: 'raw', lowMarginBps: 1000 });
    expect(out.supporting[1].vars).toMatchObject({ line: 'graded', deltaCents: -9999 });
  });
  it('sin líneas con venta: solo ops', () => {
    const out = run('junta', pnl(900, { lines: [], ops: { toReplaceOverdue: 0, stuckRefunds: 2, oldestOverdueDays: null } }));
    expect(out.supporting.map((x) => x.ruleId)).toEqual(['ops']);
  });
  it('finanzas: perHundred primero; se omite con ventas netas ≤ 0', () => {
    expect(run('finanzas', pnl(900, { lines })).supporting.map((x) => x.ruleId)).toEqual(['perHundred', 'topLine']);
    expect(run('finanzas', pnl(900, { netSales: delta(0, 900), lines: [] })).supporting).toEqual([]);
    expect(run('finanzas', pnl(900, { result: delta(25_000, 0), resultAfterFixed: true })).supporting[0].vars).toEqual({ x: 25, afterFixed: true });
  });
  it('ventas: moreOrders / higherTicket al llegar a U', () => {
    expect(run('ventas', ventas(900, { orders: delta(10, 500), avgTicket: delta(1, 499) })).supporting.map((x) => x.ruleId)).toEqual(['moreOrders']);
    expect(run('ventas', ventas(900, { orders: delta(10, 500), avgTicket: delta(1, 500) })).supporting.map((x) => x.ruleId)).toEqual(['moreOrders', 'higherTicket']);
  });
  it('compras: guidesPay con margen ≥ 0, guidesCost con margen < 0', () => {
    expect(run('compras', { ...compras(0), guideMarginCents: 0 }).supporting[0].ruleId).toBe('guidesPay');
    expect(run('compras', { ...compras(0), guideMarginCents: -1 }).supporting[0].ruleId).toBe('guidesCost');
  });
  it('marketing: funnelDrop = paso con mayor caída', () => {
    expect(run('marketing', marketing(0)).supporting[0]).toEqual({ ruleId: 'funnelDrop', vars: { fromStep: 'begin_checkout', toStep: 'orders', lostBps: 9000 } });
  });
  it('marketing: empate en el embudo ⇒ gana el primer paso', () => {
    const m = { ...marketing(0), funnel: [{ step: 'a', value: 100 }, { step: 'b', value: 50 }, { step: 'c', value: 25 }] };
    expect(run('marketing', m).supporting[0].vars).toMatchObject({ fromStep: 'a', toStep: 'b', lostBps: 5000 });
  });
  it('marketing sin medición: notMeasured, sin cifra ni funnelDrop (nunca 0)', () => {
    const o = run('marketing', { ...marketing(0), measured: false, visitors: { value: 0, previous: null, deltaBps: null } });
    expect(o.headline).toEqual({ ruleId: 'notMeasured', vars: {} });
    expect(o.supporting).toEqual([]);
    expect(o.figures).toEqual({});
  });
  it('roundHalfAway: -2.5 ⇒ -3, 2.5 ⇒ 3, -2.4 ⇒ -2', () => {
    expect([roundHalfAway(-2.5), roundHalfAway(2.5), roundHalfAway(-2.4), roundHalfAway(0)]).toEqual([-3, 3, -2, 0]);
  });
  it('finanzas: perHundred con resultado negativo redondea alejándose del cero', () => {
    const o = run('finanzas', pnl(0, { result: { value: -25, previous: 0, deltaBps: null }, netSales: delta(1000, 0) }));
    expect(o.supporting[0].vars.x).toBe(-3);
  });
  it('compras sin compras: no dice «guías se pagan solas»; con pérdida de guías sí', () => {
    const none = { ...compras(0), paid: delta(0, 0), guideMarginCents: 0 };
    expect(run('compras', none).supporting.map((x) => x.ruleId)).not.toContain('guidesPay');
    expect(run('compras', { ...none, guideMarginCents: -5 }).supporting[0].ruleId).toBe('guidesCost');
  });
  it('restock: la frase de referencia muestra el entero (0 incluido)', () => {
    expect(renderHeadlineItem('es', { ruleId: 'restock', vars: { toRestockCount: 0 } })).toBe('0 por reponer.');
    expect(renderHeadlineItem('en', { ruleId: 'restock', vars: { toRestockCount: 4 } })).toBe('4 to restock.');
  });
  it('0 apoyos posible', () => {
    expect(run('junta', pnl(900)).supporting).toEqual([]);
  });
});

describe('etiquetas (RA-2)', () => {
  const U = { attentionBps: 500 };
  const deltas = [-501, -500, -1, 0, 1];
  const basisList: PeriodIn['basis'][] = ['complete', 'partial', 'none'];
  for (const basis of basisList) {
    for (const d of deltas) {
      it(`subir es bueno · Δ=${d} · ${basis}`, () => {
        const exp = basis === 'none' ? 'noCompare' : d <= -500 ? 'attention' : d < 0 ? 'flat' : 'good';
        expect(labelOf('upGood', d, basis, U)).toBe(exp);
      });
      it(`subir es malo · Δ=${d} · ${basis}`, () => {
        // ef = −Δ: Δ=+1 ⇒ ef=−1 flat; Δ=−501 ⇒ ef=+501 good.
        const ef = -d;
        const exp = basis === 'none' ? 'noCompare' : ef >= 0 ? 'good' : ef <= -500 ? 'attention' : 'flat';
        expect(labelOf('upBad', d, basis, U)).toBe(exp);
      });
    }
  }
  it('Δ +500 con subir malo ⇒ attention; foto ⇒ snapshot; compras pagadas ⇒ info; Δ null ⇒ noCompare', () => {
    expect(labelOf('upBad', 500, 'complete', U)).toBe('attention');
    expect(labelOf('snapshot', 900, 'complete', U)).toBe('snapshot');
    expect(labelOf('info', 900, 'complete', U)).toBe('info');
    expect(labelOf('upGood', null, 'complete', U)).toBe('noCompare');
  });
  it('margen: caída ≥ M attention, menor flat, ≥ 0 good; minMarginBps gana', () => {
    const m = { marginDropBps: 100, minMarginBps: null };
    expect(marginLabel(3900, 4000, 'complete', m)).toBe('attention');
    expect(marginLabel(3901, 4000, 'complete', m)).toBe('flat');
    expect(marginLabel(4000, 4000, 'complete', m)).toBe('good');
    expect(marginLabel(4100, 4000, 'complete', m)).toBe('good');
    expect(marginLabel(null, 4000, 'complete', m)).toBe('noCompare');
    expect(marginLabel(4000, 4000, 'none', m)).toBe('noCompare');
    expect(marginLabel(3999, 4000, 'complete', { marginDropBps: 100, minMarginBps: 4000 })).toBe('belowMinMargin');
    expect(marginLabel(4000, 4000, 'complete', { marginDropBps: 100, minMarginBps: 4000 })).toBe('good');
    expect(marginLabel(1000, null, 'none', { marginDropBps: 100, minMarginBps: 2000 })).toBe('belowMinMargin');
  });
  it('meta: con meta, ventas netas = aboveGoal / belowGoal (sustituye a la etiqueta de Δ)', () => {
    const g = (progress: number, target: number) => run('junta', pnl(900, { netSales: delta(progress, 900), goal: { monthlyCents: 1, targetCents: target } }));
    expect(g(100, 100).figures.netSalesCents.label).toBe('aboveGoal');
    expect(g(99, 100).figures.netSalesCents.label).toBe('belowGoal');
    expect(g(99, 100).goal).toEqual({ monthlyCents: 1, targetCents: 100, progressCents: 99, progressBps: 9900 });
    expect(run('junta', pnl(900)).goal).toBeNull();
    expect(run('junta', pnl(900)).figures.netSalesCents.label).toBe('good');
  });
  it('minMarginBps en el titular de Junta: etiqueta del margen', () => {
    expect(run('junta', pnl(0, { marginBps: 1000, previousMarginBps: 1000 }), { ...S, minMarginBps: 1500 }).figures.marginBps.label).toBe('belowMinMargin');
    expect(run('junta', pnl(0, { marginBps: 1000, previousMarginBps: 1000 })).figures.marginBps.label).toBe('good');
  });
  it('ventas: reembolsos subir es malo; compras: pagado = info', () => {
    expect(run('ventas', ventas(0, { refunds: delta(5, 600) })).figures.refundsCents.label).toBe('attention');
    expect(run('compras', compras(900)).figures.paidCents).toEqual({ valueKind: 'cents', label: 'info' });
  });
});

describe('determinismo y frases (RA-1, RA-2)', () => {
  it('dos corridas con el mismo input ⇒ salida idéntica (profunda)', () => {
    for (const area of HEADLINE_AREAS) {
      const inp =
        area === 'ventas' ? ventas(777) : area === 'compras' ? compras(777) : area === 'marketing' ? marketing(777) : area === 'inventario' ? { atReferenceCents: 1, atCostCents: 1, pendingPriceCount: 0, potentialCents: 0, custodyCents: 0, idle: { days: 90, pieces: 0, costCents: 0, shareBps: null } } : area === 'operacion' ? { toReplaceOverdue: 1, ship: 0, vault: 0, stuckRefunds: 0, oldestOverdueDays: 2 } : pnl(777);
      expect(JSON.stringify(run(area, inp))).toBe(JSON.stringify(run(area, JSON.parse(JSON.stringify(inp)))));
    }
  });
  it('cada ruleId tiene es y en con las MISMAS variables; sin vacío', () => {
    for (const [id, t] of Object.entries(HEADLINE_TEMPLATES)) {
      expect(t.es.length).toBeGreaterThan(0);
      expect(t.en.length).toBeGreaterThan(0);
      expect(templateVars(t.es)).toEqual(templateVars(t.en));
      expect(id).toMatch(/^[a-zA-Z.]+$/);
    }
  });
  it('todo ruleId que emite buildHeadline tiene frase y se renderiza sin undefined ni llaves', () => {
    const outs = [
      run('junta', pnl(null)), run('junta', pnl(900)), run('junta', pnl(-900)), run('junta', pnl(0)), run('junta', pnl(900, { marginBps: 100, previousMarginBps: 4000 })),
      run('finanzas', pnl(900, { lines: [{ line: 'sealed', netSalesCents: 1, contributionCents: 1, marginBps: 1, contributionDeltaCents: -1 }], ops: { toReplaceOverdue: 1, stuckRefunds: 1, oldestOverdueDays: 1 } })),
      run('ventas', ventas(900, { orders: delta(1, 900), avgTicket: delta(1, 900) })),
      run('compras', compras(900)), run('compras', { ...compras(0), guideMarginCents: -5 }), run('marketing', marketing(900, period('partial'))), run('marketing', marketing(-900)),
      run('inventario', { atReferenceCents: 12345, atCostCents: 999, pendingPriceCount: 3, potentialCents: 0, custodyCents: 0, idle: { days: 90, pieces: 2, costCents: 50, shareBps: 1234 } }),
      run('operacion', { toReplaceOverdue: 3, ship: 1, vault: 1, stuckRefunds: 2, oldestOverdueDays: 12 }), run('operacion', { toReplaceOverdue: 0, ship: 1, vault: 1, stuckRefunds: 0, oldestOverdueDays: null }),
    ];
    const seen = new Set<string>();
    for (const o of outs) {
      for (const item of [o.headline, ...o.supporting]) {
        if (!item) continue;
        seen.add(item.ruleId);
        for (const lang of ['es', 'en'] as const) {
          for (const area of [undefined, 'compras', 'marketing'] as const) {
            const text = renderHeadlineItem(lang, item, area, '2026-11');
            expect(text).not.toBeNull();
            expect(text).not.toMatch(/undefined|NaN|\{|\}/);
          }
        }
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(18);
  });
  it('fmtPct: SIEMPRE un decimal fijo (barrido de bps)', () => {
    for (let bps = -20000; bps <= 20000; bps += 7) {
      for (const lang of ['es', 'en'] as const) {
        expect(fmtPct(bps, lang)).toMatch(lang === 'es' ? /^−?\d+,\d %$/ : /^−?\d+\.\d %$/);
      }
    }
    expect(fmtPct(500, 'en')).toBe('5.0 %');
    expect(fmtPct(-1234, 'es')).toBe('−12,3 %');
  });
});
