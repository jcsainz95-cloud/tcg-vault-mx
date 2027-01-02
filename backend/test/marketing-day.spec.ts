/**
 * §MKT.I · `aggregates?day=` (PROJECT.md §6 criterio 27): resolutor propio, lista blanca EXACTA (tabla, fila) y bordes de
 * `final`. Servicio real sobre dobles; HTTP, Σ 7 días = semana y bordes CDMX en `integration/marketing-day.e2e-spec.ts`.
 * Mutaciones que deben ponerlo rojo: quitar el filtro; filtrar solo por tabla; aceptar hoy; dejar `notes`; correr un umbral.
 */
import { MarketingAnalyticsService } from '../src/modules/marketing/marketing-analytics.service';
import {
  resolveAggregatesPeriod,
  resolveMarketingPeriod,
  resolvePanelPeriod,
  type MarketingAggregatesDay,
  type MarketingScreen,
} from '../src/modules/marketing/marketing-period';
import type { Ga4ReportSpec } from '../src/modules/marketing/marketing-external-sources';
import type { AggTable } from '../src/modules/marketing/marketing-aggregates.types';

/** 2027-03-10 12:00 CDMX. */
const NOW = new Date('2027-03-10T18:00:00.000Z');
const day = (d: string): MarketingAggregatesDay => resolveAggregatesPeriod({ day: d }, 'a', NOW) as MarketingAggregatesDay;

const error = (fn: () => unknown): { status: number; body: { code: string; details?: unknown } } => {
  try {
    fn();
  } catch (e) {
    const x = e as { getStatus: () => number; getResponse: () => never };
    return { status: x.getStatus(), body: x.getResponse() };
  }
  throw new Error('no lanzó');
};

describe('§MKT.I · resolveAggregatesPeriod', () => {
  it('ayer ⇒ el día, con el anterior como prev; sin límite de antigüedad', () => {
    expect(resolveAggregatesPeriod({ day: '2027-03-09' }, 'a', NOW)).toEqual({
      kind: 'day',
      from: '2027-03-09',
      to: '2027-03-09',
      prev: { from: '2027-03-08', to: '2027-03-08' },
    });
    expect(resolveAggregatesPeriod({ day: '2019-01-01' }, 'f', NOW)).toMatchObject({ from: '2019-01-01', prev: { from: '2018-12-31' } });
  });

  it('«hoy» es el de CDMX: a las 23:59 CDMX del 10 (05:59Z del 11) el 10 sigue abierto; a las 00:00 ya está cerrado', () => {
    expect(error(() => resolveAggregatesPeriod({ day: '2027-03-10' }, 'a', new Date('2027-03-11T05:59:59.999Z'))).status).toBe(400);
    expect(resolveAggregatesPeriod({ day: '2027-03-10' }, 'a', new Date('2027-03-11T06:00:00.000Z'))).toMatchObject({ from: '2027-03-10' });
  });

  it.each(['2027-03-10', '2027-03-11', '2028-01-01', '2027-02-30', '2027-3-9', 'ayer'])('400 · day=%s', (d) => {
    expect(error(() => resolveAggregatesPeriod({ day: d }, 'a', NOW))).toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
  });

  it.each(['week', 'weekStart', 'month', 'from', 'to', 'preset'])('400 · day junto a %s', (k) => {
    expect(error(() => resolveAggregatesPeriod({ day: '2027-03-09', [k]: '2027-03-01' }, 'a', NOW)).status).toBe(400);
  });

  it('400 · day repetido', () => {
    expect(error(() => resolveAggregatesPeriod({ day: ['2027-03-08', '2027-03-09'] }, 'a', NOW)).status).toBe(400);
  });

  it.each(['r', 'b', 'c', 'd', 'e', 'g', 'h'] as const)('400 · pantalla=%s con day ⇒ {field, allowed}', (s) => {
    expect(error(() => resolveAggregatesPeriod({ day: '2027-03-09' }, s, NOW)).body.details).toEqual({ field: 'pantalla', allowed: ['a', 'f'] });
  });

  it('sin day nada cambia; panel y exports siguen rechazando day', () => {
    const q = { weekStart: '2027-03-01' };
    expect(resolveAggregatesPeriod(q, 'b', NOW)).toEqual(resolveMarketingPeriod(q, NOW));
    expect(error(() => resolveMarketingPeriod({ day: '2027-03-09' }, NOW)).status).toBe(400);
    expect(error(() => resolvePanelPeriod({ day: '2027-03-09' }, NOW)).status).toBe(400);
  });
});

// ──────────────────────────────── Payload del día ────────────────────────────────

function service(opts: { ga4?: boolean } = {}) {
  const zero = { _count: { _all: 0 }, _sum: {} };
  const prisma = {
    order: { fields: { totalCents: 'totalCents' }, findMany: jest.fn(async () => []), count: jest.fn(async () => 3), aggregate: jest.fn(async () => zero) },
    sellRequest: { findMany: jest.fn(async () => []), aggregate: jest.fn(async () => ({ _count: { _all: 2 }, _sum: { quotedTotalCents: 500, payoutNetCents: 400 } })) },
    marketingBannerConsentCounter: { count: jest.fn(async () => 1), groupBy: jest.fn(async () => []) },
  };
  const totals = { orders: 3, chargedCents: 12345, avgTicketCents: 4115, piecesPerOrder: 1 };
  const sales = {
    report: jest.fn(async () => ({ totals, previousTotals: totals, comparison: { orders: { diff: 0, pct: 0 }, chargedCents: { diff: 0, pct: 0 } } })),
  };
  const external = {
    ga4Configured: () => opts.ga4 !== false,
    searchConsoleConfigured: () => false,
    ga4Report: jest.fn(async (spec: Ga4ReportSpec) => ({
      ok: true,
      unfiltered: true,
      rows:
        spec.dimensions.join() === 'eventName'
          ? ['view_item', 'add_to_cart', 'begin_checkout', 'add_payment_info', 'purchase', 'search', 'buy_button_visible'].map((e) => ({ dimensions: [e], metrics: [7] }))
          : [{ dimensions: [], metrics: [9, 8] }],
    })),
  };
  const annotations = { forPeriod: jest.fn(async () => []) };
  return new MarketingAnalyticsService(prisma as never, sales as never, annotations as never, { mode: 'on' } as never, external as never);
}
const shape = (tables: AggTable[]) => tables.map((t) => [t.id, t.rows.map((r) => r[t.columns[0].key])]);

const A: [string, string[]][] = [
  ['a1', ['Periodo actual', 'Periodo anterior']],
  ['a2', ['Periodo actual', 'Periodo anterior']],
  ['a3', ['Solicitudes enviadas (generate_lead)']],
  ['a5', ['Sesiones', 'view_item', 'add_to_cart', 'begin_checkout', 'add_payment_info', 'purchase', 'Compras (BD)']],
  ['a6', ['Pagos iniciados', 'De esos, pagados']],
];
const F: [string, string[]][] = [['f3', ['Pedidos pagados del periodo']]];

describe('§MKT.I · lista blanca de tabla y fila', () => {
  it('a: exactamente estas tablas y filas, sin notes, period sin label, previousPeriod = el día anterior', async () => {
    const p = await service().screen('a', day('2027-03-09'), NOW, 'small_cells');
    expect(shape(p.tables)).toEqual(A);
    expect(p.tables.filter((t) => 'notes' in t)).toEqual([]);
    expect(p.period).toEqual({ kind: 'day', from: '2027-03-09', to: '2027-03-09', complete: true, timezone: 'America/Mexico_City' });
    expect(p.previousPeriod).toEqual({ from: '2027-03-08', to: '2027-03-08' });
    expect(p.privacy).toBe('small_cells');
    expect(p.tables[0].title).toBe('Ventas del día (nº de pedidos pagados y MX$ con IVA)');
    expect(Object.keys(p).sort()).toEqual(['annotations', 'final', 'notFinalReasons', 'notes', 'period', 'previousPeriod', 'privacy', 'screen', 'sourceLegend', 'tables']);
  });

  it('f: solo f3 «pedidos pagados», sin notes ni previousPeriod', async () => {
    const p = await service().screen('f', day('2027-03-09'), NOW, 'small_cells');
    expect(shape(p.tables)).toEqual(F);
    expect(p.tables.filter((t) => 'notes' in t)).toEqual([]);
    expect(p).not.toHaveProperty('previousPeriod');
  });

  it('GA4 apagada ⇒ a5 sale como en la semana: measured:false, rows [] y motivo', async () => {
    const p = await service({ ga4: false }).screen('a', day('2027-03-09'), NOW, 'small_cells');
    expect(p.tables.find((t) => t.id === 'a5')).toMatchObject({ measured: false, rows: [], notMeasuredReason: 'NO MEDIDO — GA4 sin conectar' });
  });

  it.each(['a', 'f'] as MarketingScreen[])('%s: una tabla y una fila futuras de screen() NO salen (también en tablas permitidas)', async (screen) => {
    const svc = service();
    const raw = (svc as unknown as { screenRaw: (...a: unknown[]) => Promise<{ tables: AggTable[] }> }).screenRaw.bind(svc);
    jest.spyOn(svc as unknown as { screenRaw: () => unknown }, 'screenRaw').mockImplementation((async (...a: unknown[]) => {
      const out = await raw(...a);
      const invented = (id: string): AggTable => ({ ...out.tables[0], id, rows: [{ ...out.tables[0].rows[0] }], notes: ['x'] });
      for (const t of out.tables) t.rows.push({ [t.columns[0].key]: 'Fila inventada' });
      return { ...out, tables: [...out.tables, invented('w1'), invented('constructor'), invented(screen === 'a' ? 'f3' : 'a1')] };
    }) as never);
    const p = await svc.screen(screen, day('2027-03-09'), NOW, 'small_cells');
    expect(shape(p.tables)).toEqual(screen === 'a' ? A : F);
  });

  it('la semana sigue completa (el filtro es solo del día)', async () => {
    const p = await service().screen('a', resolveMarketingPeriod({ weekStart: '2027-03-01' }, NOW), NOW, 'small_cells');
    expect(p.tables.map((t) => t.id)).toEqual(['a1', 'a2', 'a3', 'a4', 'a5', 'a6']);
    expect(p.tables.find((t) => t.id === 'a3')!.rows).toHaveLength(2);
    expect(p).not.toHaveProperty('final');
  });
});

describe('§MKT.I §4 · final y notFinalReasons (N = hoy CDMX − day)', () => {
  it.each([
    [1, '2027-03-09', ['ga4_processing', 'late_payments']],
    [3, '2027-03-07', ['ga4_processing', 'late_payments']],
    [4, '2027-03-06', ['late_payments']],
    [7, '2027-03-03', ['late_payments']],
    [8, '2027-03-02', []],
  ])('a, N=%i (%s)', async (_n, d, reasons) => {
    const p = await service().screen('a', day(d), NOW, 'small_cells');
    expect([p.final, p.notFinalReasons]).toEqual([reasons.length === 0, reasons]);
  });

  it('f siempre final, aun con N=1', async () => {
    const p = await service().screen('f', day('2027-03-09'), NOW, 'small_cells');
    expect([p.final, p.notFinalReasons]).toEqual([true, []]);
  });
});
