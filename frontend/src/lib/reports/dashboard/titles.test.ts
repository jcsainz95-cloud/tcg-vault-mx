import { describe, expect, it } from 'vitest';
import { createTranslator } from 'next-intl';
import es from '../../../../messages/es.json';
import en from '../../../../messages/en.json';
import { titleArgs, type AnyTitle } from './titles';

/**
 * TB-15: cada `ruleId` de §REPORTES-TABLERO §4 tiene al menos un caso, con sus bordes, en es y en (singular y plural).
 * El `Record` de abajo no compila si el tipo del servidor gana un `ruleId` sin caso.
 */
type RuleId = AnyTitle['ruleId'];
type Vars = Record<string, unknown>;

const chart = { metric: 'netSales', grain: 'month', unit: 'cents' };
const one = { ...chart, from: '2026-03-01', to: '2026-03-31', value: 123_456_00 };
const best = { ...chart, bestFrom: '2026-03-01', bestTo: '2026-03-31', bestValue: 500_000_00 };
const lead = { cents: 500_000_00, orders: 40, deltaCents: 20_000_00, compare: 'prev', partial: 'no' };
const sub = { grossProfitCents: 90_000_00, deltaCents: 5_000_00, deltaBps: 600, marginBps: 3200, margin: 'up', marginDiffBps: 120, belowMin: 'no', minMarginBps: 2000 };
const bridge = { direction: 'up', key: 'sealed', label: null, stepCents: 100_00, totalCents: 200_00, shareBps: 5000 };
const inv = { unit: 'cents', value: 900_000_00, delta: 10_000_00, deltaBps: 112, compare: 'prev', partial: 'no' };
const mkt = { visits: 1200, delta: 100, deltaBps: 900, compare: 'year', partial: 'yes' };

const CASES: Record<RuleId, Vars[]> = {
  'lead.empty': [{}],
  'lead.noBase': [{ cents: 100, orders: 1 }, { cents: 500_00, orders: 2000 }],
  'lead.same': [{ cents: 100, orders: 1, compare: 'year', partial: 'yes' }],
  'lead.more': [{ ...lead, deltaBps: 400 }, { ...lead, deltaBps: 95_000, ratio: 10.5 }, { ...lead, orders: 1, deltaBps: null }],
  'lead.less': [{ ...lead, deltaBps: 400, compare: 'year', partial: 'yes' }, { ...lead, deltaBps: null }],
  'sub.empty': [{}],
  'sub.noBase': [{ grossProfitCents: 100, marginBps: null, belowMin: 'no', minMarginBps: 0 }, { grossProfitCents: 100, marginBps: 900, belowMin: 'yes', minMarginBps: 2000 }],
  'sub.up': [sub, { ...sub, margin: 'held', deltaBps: null }, { ...sub, margin: 'none', marginBps: null, marginDiffBps: null }],
  'sub.down': [{ ...sub, margin: 'down', belowMin: 'yes' }],
  'sub.flat': [{ ...sub, margin: 'held' }],
  'chart.empty': [{ metric: 'netSales', grain: 'day' }, { metric: 'orders', grain: 'week' }, { metric: 'pieces', grain: 'month' }],
  'chart.single': [one, { ...one, grain: 'day', unit: 'count', metric: 'orders', value: 1 }],
  'chart.flat': [{ ...chart, value: 100_00 }],
  'chart.onlyClosed': [one],
  'chart.leastBad': [{ ...best, metric: 'result', bestValue: -100_00 }],
  'chart.peak': [best, { ...best, grain: 'week', metric: 'shipmentsIn', unit: 'count', bestValue: 1 }],
  'chart.bestWorst': [
    { ...best, lowerIsBetter: 'no', worstFrom: '2026-01-01', worstTo: '2026-01-31', worstValue: 100 },
    { ...best, metric: 'hoursToShip', unit: 'hours', bestValue: 12, lowerIsBetter: 'yes', worstFrom: '2026-01-01', worstTo: '2026-01-31', worstValue: 72 },
  ],
  'bridge.noBase': [{}],
  'bridge.flat': [{ totalCents: 0 }],
  'bridge.partOf': [bridge, { ...bridge, direction: 'down', key: 'x1', label: 'Pitch Black' }],
  'bridge.drives': [{ ...bridge, stepCents: 300_00, shareBps: null }, { ...bridge, direction: 'down', shareBps: null }],
  'ordersBridge.noBase': [{}],
  'ordersBridge.flat': [{}],
  'ordersBridge.byOrders': [{ direction: 'up', ordersCents: 100_00, ticketCents: -20_00 }, { direction: 'down', ordersCents: -100_00, ticketCents: 20_00 }],
  'ordersBridge.byTicket': [{ direction: 'down', ordersCents: 10_00, ticketCents: -200_00 }, { direction: 'up', ordersCents: -10_00, ticketCents: 200_00 }],
  'waterfall.empty': [{}],
  'waterfall.keeps': [{ perHundredCents: 1800, resultCents: 18_00, beforeFixed: 'no' }, { perHundredCents: 100, resultCents: 1_00, beforeFixed: 'yes' }],
  'waterfall.loses': [{ perHundredCents: 250, resultCents: -2_50, beforeFixed: 'no' }],
  'products.empty': [{}],
  'products.top': [{ name: 'Caja A', line: 'sealed', pieces: 1, netSalesCents: 100_00 }, { name: 'Caja B', line: 'raw', pieces: 14, netSalesCents: 900_00 }],
  'customers.empty': [{}],
  'customers.returning': [{ returningBps: 10_000, returningOrders: 1, orders: 1 }, { returningBps: 3300, returningOrders: 33, orders: 100 }],
  'buy.empty': [{}],
  'buy.over': [{ perHundredCents: 13_000 }],
  'buy.under': [{ perHundredCents: 7_000 }],
  'buy.equal': [{ perHundredCents: 10_000 }],
  'inv.empty': [{}],
  'inv.noBase': [{ unit: 'cents', value: 100 }, { unit: 'count', value: 1 }, { unit: 'count', value: 5000 }],
  'inv.same': [inv, { ...inv, unit: 'count', value: 1 }],
  'inv.more': [inv, { ...inv, unit: 'count', value: 2000, delta: 50, deltaBps: null }],
  'inv.less': [{ ...inv, deltaBps: null, partial: 'yes', compare: 'year' }],
  'ops.empty': [{}],
  'ops.backlog': [{ shipmentsIn: 2, shipmentsOut: 1, diff: 1 }, { shipmentsIn: 30, shipmentsOut: 1, diff: 29 }],
  'ops.allOut': [{ shipmentsIn: 1, shipmentsOut: 1, diff: 0 }, { shipmentsIn: 0, shipmentsOut: 5, diff: -5 }],
  'ship.pays': [{ cents: 100_00 }],
  'ship.costs': [{ cents: 100_00 }],
  'mkt.unmeasured': [{}],
  'mkt.empty': [{}],
  'mkt.noBase': [{ visits: 1 }, { visits: 5000 }],
  'mkt.same': [mkt],
  'mkt.more': [mkt, { ...mkt, deltaBps: 120_000 }, { ...mkt, deltaBps: null }],
  'mkt.less': [{ ...mkt, partial: 'no', compare: 'prev' }],
};

const messages = { es, en } as const;

function say(locale: 'es' | 'en', ruleId: RuleId, vars: Vars, scope = '') {
  const metric = createTranslator({ locale, messages: messages[locale], namespace: 'admin.dash.metric' });
  const t = createTranslator({
    locale,
    messages: messages[locale],
    namespace: 'admin.dash.title',
    onError: (e) => {
      throw e;
    },
  });
  const args = titleArgs({ ruleId, vars } as unknown as AnyTitle, { locale, scope, metric: (id) => metric(id as never), line: (k) => `linea:${k}` });
  return t(ruleId as never, args as never) as string;
}

describe('TB-15 · títulos: el servidor elige la regla y el front solo escribe la frase', () => {
  for (const locale of ['es', 'en'] as const) {
    it.each(Object.entries(CASES) as [RuleId, Vars[]][])(`${locale} · %s`, (ruleId, cases) => {
      for (const vars of cases) {
        for (const scope of ['', 'Sellado']) {
          const text = say(locale, ruleId, vars, scope);
          expect(text.length, ruleId).toBeGreaterThan(3);
          expect(text, ruleId).not.toMatch(/\{|\}|\bnone\b|undefined|null|NaN|admin\.dash/);
        }
      }
    });
  }

  it('cada número de una frase con dos plurales es el suyo', () => {
    expect(say('es', 'ops.backlog', { shipmentsIn: 2814, shipmentsOut: 2743, diff: 71 })).toBe('Entraron 2,814 envíos y salieron 2,743: se acumulan 71.');
    expect(say('en', 'ops.backlog', { shipmentsIn: 2814, shipmentsOut: 2743, diff: 71 })).toBe('2,814 shipments came in and 2,743 went out: 71 pile up.');
  });

  it('singular y plural, y los miles como en México', () => {
    expect(say('es', 'lead.noBase', { cents: 100, orders: 1 })).toMatch(/\b1 pedido\b/);
    expect(say('es', 'lead.noBase', { cents: 100, orders: 2000 })).toMatch(/2,000 pedidos/);
    expect(say('en', 'lead.noBase', { cents: 100, orders: 1 })).toMatch(/\b1 order\b/);
    expect(say('en', 'lead.noBase', { cents: 100, orders: 2000 })).toMatch(/2,000 orders/);
  });
});
