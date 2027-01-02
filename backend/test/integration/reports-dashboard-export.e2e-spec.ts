/**
 * reports-dashboard-export.e2e-spec.ts — §REPORTES-TABLERO-2 §4 y §7 (TB-21/22/24/26/27/28/29) con Postgres REAL.
 * GA4 es un doble (aquí no hay red a Google).
 */
import * as ExcelJS from 'exceljs';
import { E2EHarness } from './helpers/e2e-app';
import { cleanupSales, SID, seedSales } from './helpers/sales-db';
import { DashboardExportService } from '../../src/modules/admin/reports-dashboard/dashboard-export.service';
import { FinanceDashboardService } from '../../src/modules/admin/reports-dashboard/finance-dashboard.service';
import { InventoryDashboardService } from '../../src/modules/admin/reports-dashboard/inventory-dashboard.service';
import { OperationsDashboardService } from '../../src/modules/admin/reports-dashboard/operations-dashboard.service';
import { PurchasesDashboardService } from '../../src/modules/admin/reports-dashboard/purchases-dashboard.service';
import { MarketingDashboardService } from '../../src/modules/marketing/marketing-dashboard.service';
import { MarketingAnalyticsService } from '../../src/modules/marketing/marketing-analytics.service';
import { MarketingExternalSources } from '../../src/modules/marketing/marketing-external-sources';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { Role } from '@prisma/client';

const NOW = new Date('2021-12-15T18:00:00Z');
const RANGE = { from: '2021-03-01', to: '2021-09-30' };

async function book(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as never);
  return wb;
}
function cells(wb: ExcelJS.Workbook) {
  const out: { sheet: string; value: ExcelJS.CellValue; fmt: string | undefined; row: ExcelJS.CellValue[] }[] = [];
  wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => out.push({ sheet: ws.name, value: c.value, fmt: c.numFmt, row: (row.values as ExcelJS.CellValue[]).slice(1) }))));
  return out;
}
const rowOf = (wb: ExcelJS.Workbook, sheet: string, first: string) => {
  const ws = wb.getWorksheet(sheet)!;
  let found: ExcelJS.CellValue[] | null = null;
  ws.eachRow((r) => {
    if (!found && r.getCell(1).value === first) found = (r.values as ExcelJS.CellValue[]).slice(1);
  });
  return found as ExcelJS.CellValue[] | null;
};

describe('§REPORTES-TABLERO-2 — exportación y Marketing (Postgres)', () => {
  let h: E2EHarness;
  let exporter: DashboardExportService;
  let tokens: Record<'admin' | 'operator' | 'customer', string>;
  let setName: string;

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedSales(h.prisma);
    exporter = h.app.get(DashboardExportService);
    tokens = {
      admin: await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password),
      operator: await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password),
      customer: await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password),
    };
    setName = (await h.prisma.cardSet.findUniqueOrThrow({ where: { id: SID.set1 } })).name;
  }, 180000);

  afterAll(async () => {
    jest.restoreAllMocks();
    if (h) {
      await h.prisma.cardSet.update({ where: { id: SID.set1 }, data: { name: setName } });
      await cleanupSales(h.prisma);
    }
    await h?.close();
  });

  const owner = Role.super_admin;

  it('TB-24: las cifras y la tabla por cubo del libro = el dashboard con los mismos parámetros, al centavo', async () => {
    const out = await exporter.build(owner, { report: 'all', ...RANGE, groupBy: 'month' }, NOW);
    expect(out.filename).toBe('tcghunt-todos-2021-03-01_2021-09-30.xlsx');
    const wb = await book(out.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Portada', 'Resumen', 'Finanzas', 'Ventas', 'Compras', 'Inventario', 'Operación', 'Marketing']);
    const q = { ...RANGE, groupBy: 'month', compare: 'prev' };
    const fin = await h.app.get(FinanceDashboardService).dashboard(q, NOW);
    const buy = await h.app.get(PurchasesDashboardService).dashboard(q, NOW);
    let n = 0;
    const eq = (cell: ExcelJS.CellValue, cents: number | null) => {
      expect(cell).toBe(cents === null ? 'no disponible' : cents / 100);
      n += 1;
    };
    eq(rowOf(wb, 'Finanzas', 'Ventas netas')![1], fin.figures.netSalesCents.cents);
    eq(rowOf(wb, 'Finanzas', 'Ganancia bruta')![1], fin.figures.grossProfitCents.cents);
    eq(rowOf(wb, 'Finanzas', 'Resultado')![1], fin.figures.resultCents!.cents);
    eq(rowOf(wb, 'Compras', 'Pagado a vendedores (efectivo)')![1], buy.figures.paidCents.cents);
    for (const b of fin.buckets) {
      const r = rowOf(wb, 'Finanzas', b.from)!;
      eq(r[2], b.values.netSales);
      eq(r[4], b.values.grossProfit);
    }
    for (const b of buy.buckets) eq(rowOf(wb, 'Compras', b.from)![2], b.values.paid);
    const cascade: Record<string, string> = { netSales: 'Ventas netas', cogs: 'Costo de lo vendido', paymentFee: 'Comisión de pago', shipping: 'Resultado del envío', fixedCosts: 'Gastos fijos', result: 'Resultado' };
    const ws = wb.getWorksheet('Finanzas')!;
    let start = 0;
    ws.eachRow((r, i) => {
      if (r.getCell(1).value === 'Cascada') start = i + 2;
    });
    fin.waterfall.forEach((step, i) => {
      expect(ws.getRow(start + i).getCell(1).value).toBe(cascade[step.key]);
      eq(ws.getRow(start + i).getCell(2).value, step.cents);
    });
    // Los otros reportes: Resumen y Ventas (mismo servicio), Inventario y Operación.
    const inv = await h.app.get(InventoryDashboardService).dashboard(owner, q, NOW);
    const ops = await h.app.get(OperationsDashboardService).dashboard(owner, q, NOW);
    for (const sheet of ['Resumen', 'Ventas']) eq(rowOf(wb, sheet, 'Ventas netas')![1], fin.figures.netSalesCents.cents);
    for (const b of fin.buckets) for (const sheet of ['Resumen', 'Ventas']) eq(rowOf(wb, sheet, b.from)![2], b.values.netSales);
    eq(rowOf(wb, 'Inventario', 'Inventario a costo')![1], inv.figures.costCents!.cents);
    for (const b of inv.buckets) eq(rowOf(wb, 'Inventario', b.from)![2], b.values.cost);
    expect(rowOf(wb, 'Inventario', 'Piezas')![1]).toBe(inv.figures.pieces.value ?? 'no disponible');
    expect(rowOf(wb, 'Operación', 'Envíos que entran')![1]).toBe(ops.figures.shipmentsIn.value);
    for (const b of ops.buckets) expect(rowOf(wb, 'Operación', b.from)![2]).toBe(b.values.shipmentsIn ?? 'no disponible');
    eq(rowOf(wb, 'Operación', 'Lo que deja el envío (incluye guías de compras a vendedores)')![1], ops.figures.shippingResultCents!.cents);
    // §8: las variaciones por fila viajan al libro (número en %, o «no disponible»).
    const bps = (v: number | null) => (v === null ? 'no disponible' : v / 10000);
    const names: Record<string, string> = { sealed: 'Sellado', raw: 'Sueltas', graded: 'Gradeadas', accessory: 'Accesorios', unassigned: 'Sin línea' };
    for (const l of fin.byLine) expect(rowOf(wb, 'Finanzas', names[l.line])!.slice(5, 8)).toEqual([bps(l.changeBps), bps(l.grossProfitChangeBps), bps(l.marginDiffBps)]);
    for (const l of buy.byLine) expect(rowOf(wb, 'Compras', names[l.line])![3]).toBe(bps(l.changeBps));
    for (const l of inv.byLine) expect([rowOf(wb, 'Inventario', names[l.line])![3], rowOf(wb, 'Inventario', names[l.line])![6]]).toEqual([bps(l.costChangeBps), bps(l.piecesChangeBps)]);
    expect(rowOf(wb, 'Ventas', 'Pedidos de quien regresa')![3]).toBe(bps(fin.customers.returningChangeBps));
    expect(n).toBeGreaterThanOrEqual(50);
    const money = cells(wb).filter((c) => c.fmt === '"$"#,##0.00');
    expect(money.length).toBeGreaterThanOrEqual(50);
  }, 120000);

  it('TB-26: operador solo Inventario y Operación, sin un solo importe; dinero y `all` ⇒ 403; otros 403/401', async () => {
    for (const report of ['inventory', 'operations']) {
      const out = await exporter.build(Role.vault_operator, { report, ...RANGE }, NOW);
      const all = cells(await book(out.body));
      expect(all.filter((c) => c.fmt === '"$"#,##0.00')).toEqual([]);
      expect(all.filter((c) => typeof c.value === 'string' && /costo|valor|ganancia|deja el envío/i.test(c.value) && c.sheet !== 'Portada')).toEqual([]);
      const dueno = cells(await book((await exporter.build(owner, { report, ...RANGE }, NOW)).body));
      expect(dueno.filter((c) => c.fmt === '"$"#,##0.00').length).toBeGreaterThan(0);
    }
    const url = (report: string) => `/admin/reports/export.xlsx?report=${report}&from=2021-03-01&to=2021-03-31`;
    for (const report of ['summary', 'finance', 'sales', 'purchases', 'marketing', 'all']) {
      expect([report, (await h.api('GET', url(report), { token: tokens.operator })).status]).toEqual([report, 403]);
    }
    expect((await h.api('GET', url('inventory'), { token: tokens.operator })).status).toBe(200);
    expect((await h.api('GET', url('inventory'), { token: tokens.customer })).status).toBe(403);
    expect((await h.api('GET', url('inventory'))).status).toBe(401);
    const audit = await h.prisma.auditLog.findFirst({ where: { action: 'report.exported' }, orderBy: { createdAt: 'desc' } });
    expect(audit).not.toBeNull();
    expect((await h.api('GET', url('marketing'), { token: tokens.admin })).status).toBe(200);
    expect(await h.prisma.marketingAccessLog.count({ where: { screen: 'reports-export', format: 'xlsx' } })).toBeGreaterThan(0);
  }, 120000);

  it('TB-27: una colección que empieza con = + - @, tabulador o salto sale como texto y no hay fórmulas', async () => {
    for (const bad of ['=1+1', '+SUM(A1)', '-2', '@x', '\tx', '\nx']) {
      await h.prisma.cardSet.update({ where: { id: SID.set1 }, data: { name: bad } });
      const wb = await book((await exporter.build(owner, { report: 'sales', ...RANGE }, NOW)).body);
      const all = cells(wb);
      expect(all.filter((c) => c.value !== null && typeof c.value === 'object' && 'formula' in (c.value as object))).toEqual([]);
      expect(all.filter((c) => typeof c.value === 'string' && /^[=+\-@\t\r]/.test(c.value))).toEqual([]);
      // Un salto de línea inicial no dispara fórmulas (`cell-safety.ts`): viaja como texto tal cual.
      expect(all.some((c) => c.value === (bad.startsWith('\n') ? bad : `'${bad}`))).toBe(true);
    }
    await h.prisma.cardSet.update({ where: { id: SID.set1 }, data: { name: setName } });
  }, 120000);

  it('TB-28: Marketing solo periodos cerrados completos, con la misma llamada que la exportación de hoy (small_cells)', async () => {
    const spy = jest.spyOn(h.app.get(MarketingAnalyticsService), 'screen');
    await exporter.build(owner, { report: 'marketing', from: '2021-03-15', to: '2021-05-31', groupBy: 'month' }, NOW);
    expect(spy.mock.calls.map((c) => [c[0], c[1].from, c[3]])).toEqual([
      ['r', '2021-04-01', 'small_cells'],
      ['b', '2021-04-01', 'small_cells'],
      ['r', '2021-05-01', 'small_cells'],
      ['b', '2021-05-01', 'small_cells'],
    ]);
    spy.mockClear();
    const weeks = exporter.closedPeriods({ from: '2021-01-01', to: '2021-12-15', groupBy: 'week' } as never, NOW);
    expect([weeks.periods.length, weeks.cut]).toEqual([26, true]);
    expect(weeks.periods.every((p) => p.kind === 'week')).toBe(true);
    const none = await exporter.build(owner, { report: 'marketing', from: '2021-03-02', to: '2021-03-05', groupBy: 'day' }, NOW);
    expect(spy).not.toHaveBeenCalled();
    expect(cells(await book(none.body)).some((c) => typeof c.value === 'string' && c.value.startsWith('Marketing: no disponible'))).toBe(true);
    spy.mockRestore();
  }, 120000);

  it('TB-29: GA4 sin responder ⇒ el libro sale; tope rebasado ⇒ 400 sin archivo; `null` nunca es 0', async () => {
    const src = h.app.get(MarketingExternalSources);
    const slow = jest.spyOn(src as never, 'ga4Read' as never).mockImplementation((() => new Promise(() => undefined)) as never);
    const ga4 = { dimensions: ['date'], metrics: ['sessions'], limit: 10 };
    const t0 = Date.now();
    await src.withGa4Deadline(50, 80, async () => {
      expect(await src.ga4Report(ga4, '2021-03-01', '2021-03-02')).toEqual({ ok: false });
      expect(await src.ga4Report(ga4, '2021-03-01', '2021-03-02')).toEqual({ ok: false });
      expect(await src.ga4Report(ga4, '2021-03-01', '2021-03-02')).toEqual({ ok: false });
    });
    expect(Date.now() - t0).toBeLessThan(1000);
    slow.mockRestore();
    const url = '/admin/reports/export.xlsx?report=finance&from=2020-01-01&to=2021-12-01&groupBy=day';
    const res = await h.api('GET', url, { token: tokens.admin });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toMatchObject({ field: 'groupBy' });
    const out = await exporter.build(owner, { report: 'finance', from: '2021-12-01', to: '2021-12-15' }, NOW);
    const margin = rowOf(await book(out.body), 'Finanzas', 'Margen')!;
    expect(margin[1]).toBe('no disponible');
  }, 120000);

  it('TB-21/TB-22: Marketing solo dueño; GA4 caído responde sin ceros falsos y los pedidos siguen', async () => {
    const url = '/admin/reports/marketing/dashboard?from=2021-03-01&to=2021-03-31';
    expect((await h.api('GET', url, { token: tokens.admin })).status).toBe(200);
    expect((await h.api('GET', url, { token: tokens.operator })).status).toBe(403);
    expect((await h.api('GET', url, { token: tokens.customer })).status).toBe(403);
    expect((await h.api('GET', url)).status).toBe(401);
    const svc = h.app.get(MarketingDashboardService);
    jest.spyOn(h.app.get(MarketingAnalyticsService), 'ga4Live').mockReturnValue(true);
    jest.spyOn(h.app.get(MarketingExternalSources), 'ga4Report').mockResolvedValue({ ok: false });
    const d = await svc.dashboard({ from: '2021-03-01', to: '2021-03-31' }, NOW);
    expect([d.measured, d.figures.visits.value, d.figures.conversionBps.value]).toEqual([false, null, null]);
    expect(d.funnel.every((f) => f.count === null)).toBe(true);
    expect(d.byOrigin.every((o) => o.visits === null)).toBe(true);
    expect(d.figures.paidOrders.value).toBe(await h.prisma.order.count({ where: { status: { in: ['settled', 'refunded', 'chargeback'] }, settledAt: { gte: new Date('2021-03-01T06:00:00Z'), lt: new Date('2021-04-01T06:00:00Z') } } }));
    jest.restoreAllMocks();
  }, 60000);
});
