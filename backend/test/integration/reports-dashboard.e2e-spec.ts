/**
 * reports-dashboard.e2e-spec.ts — 💰 §REPORTES-TABLERO (docs/API_CONTRACT_REPORTES_TABLERO{,_2}.md §8/§5) con Postgres REAL.
 * «Igualdad con los endpoints de hoy»: los tableros se comparan contra `finance/pnl`, `reports/sales`, `inventory-value`.
 * Fixture: la de ventas (`helpers/sales-db.ts`, feb–mar 2021) + pedidos propios con pedidos MIXTOS (líneas, colecciones,
 * accesorio, envío, comisión, reembolso parcial).
 */
import { E2EHarness } from './helpers/e2e-app';
import { cleanupSales, mkOrder, mx, SID, seedSales } from './helpers/sales-db';
import { FinanceDashboardService } from '../../src/modules/admin/reports-dashboard/finance-dashboard.service';
import { ReportsFinanceService } from '../../src/modules/admin/reports-finance.service';
import { SalesAnalyticsService } from '../../src/modules/sales-analytics/sales-analytics.service';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { Role } from '@prisma/client';

const P = 'dash-';
const ymdAdd = (ymd: string, n: number) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n)).toISOString().slice(0, 10);
const NOW = new Date('2021-07-15T18:00:00Z');

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Toda clave `*Cents` con valor distinto de `null` (incluye `cents` de un `MoneyDelta`). */
function moneyLeaks(x: unknown, path = '$'): string[] {
  const out: string[] = [];
  if (Array.isArray(x)) x.forEach((v, i) => out.push(...moneyLeaks(v, `${path}[${i}]`)));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      if (/cents$/i.test(k) && v !== null && typeof v !== 'object') out.push(`${path}.${k}`);
      else out.push(...moneyLeaks(v, `${path}.${k}`));
    }
  }
  return out;
}

describe('§REPORTES-TABLERO — tableros con dinero real (Postgres)', () => {
  let h: E2EHarness;
  let dash: FinanceDashboardService;
  let fin: ReportsFinanceService;
  let sales: SalesAnalyticsService;
  let adminToken: string;
  let operatorToken: string;
  let customerToken: string;

  async function wipeMine() {
    const db = h.prisma;
    await db.paymentRefund.deleteMany({ where: { id: { startsWith: P } } });
    await db.orderAccessoryLine.deleteMany({ where: { id: { startsWith: P } } });
    await db.orderItem.deleteMany({ where: { orderId: { startsWith: P } } });
    await db.order.deleteMany({ where: { id: { startsWith: P } } });
    await db.accessory.deleteMany({ where: { id: { startsWith: P } } });
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await wipeMine();
    await seedSales(h.prisma);
    dash = h.app.get(FinanceDashboardService);
    fin = h.app.get(ReportsFinanceService);
    sales = h.app.get(SalesAnalyticsService);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operatorToken = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customerToken = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    const db = h.prisma;
    await db.accessory.create({ data: { id: `${P}acc`, name: 'DASH funda', category: 'sleeves', lengthMm: 90, widthMm: 70, heightMm: 30, weightG: 120, priceCents: 2500, unitCostCents: 1200, stockQty: 50, reservedQty: 0 } });
    const x1 = await mkOrder(db, {
      id: `${P}x1`, userId: SID.userA, status: 'settled', settledAt: mx('2021-04-06', 12), conv: 'IVA_INCLUSIVE', mode: 'direct_ship', subtotal: 47500, shipping: 11600, iva: 9500, fee: 1701, total: 59100,
      items: [
        { card: SID.cardS, productType: 'sealed', unit: 12000, acq: 8000, sealedProductId: SID.sealed },
        { card: SID.cardX, productType: 'raw', unit: 8000, acq: 3000 },
        { card: SID.cardZ, productType: 'graded', unit: 20000, acq: 9000 },
      ],
    });
    await db.orderAccessoryLine.create({
      data: { id: `${P}accline`, orderId: `${P}x1`, kind: 'accessory', accessoryId: `${P}acc`, quantity: 3, unitPriceCents: 2500, unitCostCents: 1200, snapshot: { name: 'DASH funda', category: 'sleeves' }, status: 'sold', reservedUntil: mx('2021-04-06', 13), soldAt: mx('2021-04-06', 12) },
    });
    await db.paymentRefund.create({
      data: { id: `${P}ref1`, idempotencyKey: `${P}ref1`, kind: 'order_remaining', status: 'succeeded', orderId: `${P}x1`, orderItemId: x1[2], amountCents: 5300, merchandiseCents: 5000, merchandiseIvaCents: 690, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 300, compensationCents: 0, requestedByUserId: SID.userC, requestedByRole: 'super_admin', stripeRefundId: 're_dash_1', submittedAt: mx('2021-05-04', 11) },
    });
    await mkOrder(db, {
      id: `${P}x2`, userId: SID.userA, status: 'settled', settledAt: mx('2021-05-07', 9), conv: 'IVA_EXCLUSIVE', subtotal: 10000, iva: 1600, fee: 301, total: 11901,
      items: [
        { card: SID.cardY, productType: 'raw', unit: 5000, acq: 2000 },
        { card: SID.cardS, productType: 'sealed', unit: 5000, acq: 2500, sealedProductId: SID.sealed },
      ],
    });
    // TB-8: 23:30 de México del 31-may es 1-jun en UTC.
    await mkOrder(db, { id: `${P}x3`, userId: SID.userB, status: 'settled', settledAt: new Date('2021-06-01T04:30:00Z'), conv: 'IVA_INCLUSIVE', subtotal: 11600, iva: 1600, fee: 0, total: 11600, items: [{ card: SID.cardZ, productType: 'graded', unit: 11600, acq: 7000 }] });
  }, 180000);

  afterAll(async () => {
    if (h) {
      await wipeMine();
      await cleanupSales(h.prisma);
    }
    await h?.close();
  });

  const run = (q: Record<string, string | undefined>) => dash.dashboard(q, NOW);

  it('TB-1: sin filtros `total` = finance/pnl del rango (N = 200 rangos)', async () => {
    const r = rng(7);
    let n = 0;
    for (let i = 0; i < 200; i++) {
      const from = ymdAdd('2021-01-15', Math.floor(r() * 140));
      const raw = ymdAdd(from, Math.floor(r() * (i % 3 === 0 ? 2 : 90)));
      const to = raw > '2021-07-15' ? '2021-07-15' : raw;
      const d = await run({ from, to });
      const pnl = await fin.report({ from, to });
      const { fixedCostsCents, resultCents, ...rest } = d.total;
      const { fixedCostsCents: f2, resultCents: r2, netSalesShareBps: _a, contributionShareBps: _b, ...expected } = pnl.total as never as Record<string, unknown>;
      expect(rest).toEqual(expected);
      expect([fixedCostsCents, resultCents]).toEqual([f2, r2]);
      expect([d.costMissingCount, d.stripeFeeEstimatedOrders, d.allocationMismatchOrders]).toEqual([pnl.costMissingCount, pnl.stripeFeeEstimatedOrders, pnl.allocationMismatchOrders]);
      n += 1;
    }
    expect(n).toBe(200);
  }, 120000);

  it('TB-2: Σ cubos = total en day|week|month; columna de matriz = P&L de su mes; tira = matriz', async () => {
    for (const q of [
      { from: '2021-04-01', to: '2021-05-31', groupBy: 'day' },
      { from: '2021-02-10', to: '2021-07-15', groupBy: 'week' },
      { from: '2021-02-01', to: '2021-07-15', groupBy: 'month' },
    ]) {
      const d = await run(q);
      const sum = (k: 'netSales' | 'grossProfit' | 'result' | 'contribution' | 'orders' | 'pieces') => d.buckets.reduce((s, b) => s + (b.values[k] ?? 0), 0);
      expect([sum('netSales'), sum('grossProfit'), sum('result'), sum('contribution')]).toEqual([d.total.netSalesCents, d.total.grossProfitCents, d.total.resultCents, d.total.contributionCents]);
      expect([sum('orders'), sum('pieces')]).toEqual([d.figures.orders.value, d.figures.pieces.value]);
    }
    const d = await run({ from: '2021-04-01', to: '2021-05-31' });
    const strip = await dash.months(Role.super_admin, NOW);
    const row = (k: string) => d.matrix.rows.find((x) => x.key === k)!.values;
    expect(d.matrix.months.length).toBeGreaterThanOrEqual(4);
    for (const [i, ym] of d.matrix.months.entries()) {
      const last = ymdAdd(`${ym.slice(0, 5)}${String(Number(ym.slice(5)) + 1).padStart(2, '0')}-01`, -1);
      const pnl = await fin.report({ from: `${ym}-01`, to: last });
      expect([row('netSales')[i], row('cogs')[i], row('result')[i]]).toEqual([pnl.total.netSalesCents, pnl.total.cogsCents, pnl.total.resultCents]);
      expect(strip.months.find((m) => m.month === ym)!.netSalesCents).toBe(pnl.total.netSalesCents);
      // setRows suman las ventas netas del mes.
      expect(d.matrix.setRows.reduce((s, x) => s + (x.values[i] ?? 0), 0)).toBe(pnl.total.netSalesCents);
    }
  }, 60000);

  it('TB-3/TB-5: línea y colección devuelven su parte exacta; con filtro no hay resultado ni fijos', async () => {
    const q = { from: '2021-02-01', to: '2021-07-15' };
    const all = await run(q);
    const pnl = await fin.report(q);
    const lines = ['sealed', 'raw', 'graded', 'accessory', 'unassigned'] as const;
    let sum = 0;
    for (const line of lines) {
      const d = await run({ ...q, line });
      expect(d.total.netSalesCents).toBe(pnl.own[line].netSalesCents);
      expect(d.total.contributionCents).toBe(pnl.own[line].contributionCents);
      expect([d.total.resultCents, d.total.fixedCostsCents, d.figures.resultCents, d.fixedCosts.applied, d.ticketBasis]).toEqual([null, null, null, false, 'selection']);
      expect(d.waterfall[d.waterfall.length - 1].key).toBe('contribution');
      sum += d.total.netSalesCents;
    }
    expect(sum).toBe(all.total.netSalesCents);
    expect(all.byLine.reduce((s, l) => s + l.netSalesCents, 0)).toBe(all.total.netSalesCents);
    // Por colección: las partes (más lo sin colección) suman el total.
    let bySet = 0;
    for (const p of all.collections.points) bySet += (await run({ ...q, setId: p.setId })).total.netSalesCents;
    const noSet = all.matrix.setRows.length ? all.total.netSalesCents - bySet : 0;
    const acc = await run({ ...q, line: 'accessory' });
    const un = await run({ ...q, line: 'unassigned' });
    expect(noSet).toBe(acc.total.netSalesCents + un.total.netSalesCents);
    await expect(run({ ...q, setId: 'no-existe' })).rejects.toMatchObject({ status: 404 });
  }, 60000);

  it('TB-4/TB-6: pedidos, piezas y ticket = reports/sales.totals; un pedido con 2 líneas cuenta 1', async () => {
    for (const [from, to] of [['2021-02-01', '2021-03-31'], ['2021-04-01', '2021-06-30']]) {
      const d = await run({ from, to });
      const s = await sales.report({ from, to }, NOW);
      expect([d.figures.orders.value, d.figures.pieces.value, d.figures.avgTicketCents.cents]).toEqual([s.totals.orders, s.totals.pieces, s.totals.avgTicketCents]);
    }
    const q = { from: '2021-04-06', to: '2021-04-06' };
    const counts = await Promise.all(['all', 'raw', 'sealed', 'graded', 'accessory'].map(async (line) => (await run({ ...q, line })).figures.orders.value));
    expect(counts).toEqual([1, 1, 1, 1, 1]);
  });

  it('TB-8: un pedido 23:30 MX cae en su día, mes y bloque', async () => {
    const d = await run({ from: '2021-05-01', to: '2021-05-31', groupBy: 'day' });
    expect(d.buckets.find((b) => b.from === '2021-05-31')!.values.orders).toBe(1);
    expect(d.hours.find((x) => x.weekday === 1 && x.block === 7)!.orders).toBe(1);
    expect((await run({ from: '2021-06-01', to: '2021-06-01' })).figures.orders.value).toBe(0);
  });

  it('TB-14: los puentes cierran al centavo', async () => {
    let n = 0;
    for (const q of [
      { from: '2021-05-01', to: '2021-05-31' },
      { from: '2021-04-01', to: '2021-04-30', line: 'raw' },
      { from: '2021-05-01', to: '2021-07-15', line: 'graded' },
      { from: '2021-03-01', to: '2021-03-31' },
    ]) {
      const d = await run(q);
      const delta = d.figures.netSalesCents.deltaCents!;
      expect(d.salesBridge.reduce((s, x) => s + x.cents, 0)).toBe(delta);
      if (d.ordersBridge) expect(d.ordersBridge.reduce((s, x) => s + x.cents, 0)).toBe(delta);
      n += 1;
    }
    expect(n).toBe(4);
  });

  it('HTTP: 400 por `to` futuro y groupBy fuera de rango; TB-9 roles', async () => {
    const path = '/admin/reports/finance/dashboard?from=2021-04-01&to=2021-04-30';
    const get = <T = any>(url: string, token?: string) => h.api<T>('GET', url, token ? { token } : {});
    const ok = await get(path, adminToken);
    expect(ok.status).toBe(200);
    expect(ok.body.total.netSalesCents).toBeGreaterThan(0);
    for (const [url, field] of [
      ['/admin/reports/finance/dashboard?from=2021-04-01&to=2099-01-01', 'to'],
      ['/admin/reports/finance/dashboard?from=2021-01-01&to=2021-04-30&groupBy=day', 'groupBy'],
      ['/admin/reports/finance/dashboard?from=2021-04-01&to=2021-04-30&compare=none', 'compare'],
    ]) {
      const res = await get(url, adminToken);
      expect([res.status, res.body.error.details.field]).toEqual([400, field]);
    }
    expect((await get(path, operatorToken)).status).toBe(403);
    expect((await get(path, customerToken)).status).toBe(403);
    expect((await get(path)).status).toBe(401);
    const months = await get('/admin/reports/months', operatorToken);
    expect(months.status).toBe(200);
    expect(months.body.months.length).toBeGreaterThan(0);
    expect(moneyLeaks(months.body)).toEqual([]);
    expect((await get('/admin/reports/months', customerToken)).status).toBe(403);
    expect((await get('/admin/reports/months')).status).toBe(401);
  });
});
