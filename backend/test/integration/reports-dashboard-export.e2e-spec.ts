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
import { AdminService } from '../../src/modules/admin/admin.service';
import { MarketingDashboardService } from '../../src/modules/marketing/marketing-dashboard.service';
import { MarketingAnalyticsService } from '../../src/modules/marketing/marketing-analytics.service';
import { MarketingExternalSources } from '../../src/modules/marketing/marketing-external-sources';
import { resolveMarketingPeriod } from '../../src/modules/marketing/marketing-period';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { Role } from '@prisma/client';

const STALE = 'dashx-stale';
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

type Unit = 'money' | 'pct' | 'int' | 'dec';
const FMT: Record<Unit, string> = { money: '"$"#,##0.00', pct: '0.00%', int: '#,##0', dec: '#,##0.0' };
const scaled = (unit: Unit, v: number) => (unit === 'money' ? v / 100 : unit === 'pct' ? v / 10000 : v);
const shown = (unit: Unit, v: number | null) => (v === null ? ['no disponible', null] : [scaled(unit, v), FMT[unit]]);
/** Unidad de cada cifra por su nombre en la respuesta (oráculo propio, no el del exportador). */
const unitOfKey = (key: string, inherited: Unit): Unit => {
  if (/bps$/i.test(key)) return 'pct';
  if (/cents$/i.test(key)) return 'money';
  if (/^(netSales|grossProfit|result|contribution|avgTicket|purchasesPaid|cogs|paymentFee|shipping|fixedCosts|paid|paidCredit|replenishPer100|cost|shippingResult)$/.test(key)) return 'money';
  if (key === 'resultBps') return 'pct';
  if (/^(hoursToShip|monthsOfInventory)$/.test(key)) return 'dec';
  if (/^(pieces|stalePieces|orders|shipmentsIn|shipmentsOut|returningOrders|newOrders|score)$/.test(key)) return 'int';
  return inherited;
};
/** Todos los números de la respuesta como `formato|valor de celda`. En la matriz de Inventario las filas son líneas: manda `matrixUnit`. */
function collect(x: unknown, key: string, inherited: Unit, matrixCents: boolean, out: Set<string>): void {
  const unit = unitOfKey(key, inherited);
  if (typeof x === 'number') out.add(`${FMT[unit]}|${scaled(unit, x)}`);
  else if (Array.isArray(x)) x.forEach((v) => collect(v, key, unit, matrixCents, out));
  else if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    // Fila de matriz `{ key, values, change }`: la unidad la da `key` (o `matrixUnit`); la variación es % salvo el anterior.
    const row = typeof o.key === 'string' && Array.isArray(o.values) ? unitOfKey(o.key, matrixCents ? 'money' : unit) : unit;
    for (const [k, v] of Object.entries(o)) collect(v, k, k === 'previous' || k === 'values' ? row : unit, matrixCents, out);
  }
}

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
    // Una pieza parada (más de `idleDays` a la fecha) con costo: sin ella «Costo parado» y «Porcentaje parado» valen 0 y no delatan nada.
    await h.prisma.inventoryItem.deleteMany({ where: { id: STALE } });
    await h.prisma.inventoryItem.create({
      data: { id: STALE, folio: 'DASHX-STALE', cardId: SID.cardX, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 1234567, status: 'listed', ownerType: 'platform', createdAt: new Date('2021-01-15T18:00:00Z') } as never,
    });
    setName = (await h.prisma.cardSet.findUniqueOrThrow({ where: { id: SID.set1 } })).name;
  }, 180000);

  afterAll(async () => {
    jest.restoreAllMocks();
    if (h) {
      await h.prisma.cardSet.update({ where: { id: SID.set1 }, data: { name: setName } });
      await h.prisma.inventoryItem.deleteMany({ where: { id: STALE } });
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

  it('RT-C1: en TODAS las hojas cada número lleva la unidad y el formato de su cifra en pantalla', async () => {
    const q = { ...RANGE, groupBy: 'month', compare: 'prev' };
    const fin = await h.app.get(FinanceDashboardService).dashboard(q, NOW);
    const buy = await h.app.get(PurchasesDashboardService).dashboard(q, NOW);
    const inv = await h.app.get(InventoryDashboardService).dashboard(owner, q, NOW);
    const ops = await h.app.get(OperationsDashboardService).dashboard(owner, q, NOW);
    expect(inv.figures.staleCostCents!.cents).toBeGreaterThanOrEqual(1234567);
    expect(inv.figures.staleBps.value).toBeGreaterThan(0);
    const wb = await book((await exporter.build(owner, { report: 'all', ...RANGE, groupBy: 'month' }, NOW)).body);

    // 1) Renglón a renglón, la tira de cifras de cada hoja: valor, anterior, variación y formato.
    type Want = [string, Unit, number | null, number | null, number | null];
    const m = (label: string, d: { cents: number | null; previousCents: number | null; deltaBps: number | null }): Want => [label, 'money', d.cents, d.previousCents, d.deltaBps];
    const c = (label: string, d: { value: number | null; previousValue: number | null; deltaBps: number | null }): Want => [label, 'int', d.value, d.previousValue, d.deltaBps];
    const b = (label: string, d: { value: number | null; previous: number | null; diffBps: number | null }): Want => [label, 'pct', d.value, d.previous, d.diffBps];
    const f = fin.figures;
    const sheets: Record<string, Want[]> = {
      Resumen: [m('Ventas netas', f.netSalesCents), m('Ganancia bruta', f.grossProfitCents), b('Margen', f.marginBps), m('Resultado', f.resultCents!), c('Pedidos', f.orders), m('Ticket promedio', f.avgTicketCents)],
      Finanzas: [m('Ventas netas', f.netSalesCents), m('Ganancia bruta', f.grossProfitCents), b('Margen', f.marginBps), m('Resultado', f.resultCents!)],
      Ventas: [m('Ventas netas', f.netSalesCents), c('Pedidos', f.orders), m('Ticket promedio', f.avgTicketCents), c('Piezas', f.pieces), b('Margen', f.marginBps)],
      Compras: [m('Pagado a vendedores (efectivo)', buy.figures.paidCents), m('Pagado en crédito', buy.figures.paidCreditCents), c('Piezas', buy.figures.pieces), m('Entraron por cada $100 de costo vendido', buy.figures.replenishPer100Cents)],
      Inventario: [
        m('Inventario a costo', inv.figures.costCents!),
        c('Piezas', inv.figures.pieces),
        c('Piezas paradas', inv.figures.stalePieces),
        m('Costo parado', inv.figures.staleCostCents!),
        b('Porcentaje parado', inv.figures.staleBps),
        ['Meses de inventario', 'dec', inv.figures.monthsOfInventory!.value, inv.figures.monthsOfInventory!.previous, null],
      ],
      'Operación': [c('Envíos que entran', ops.figures.shipmentsIn), c('Envíos que salen', ops.figures.shipmentsOut), ['Horas para enviar', 'dec', ops.figures.hoursToShip.value, ops.figures.hoursToShip.previous, ops.figures.hoursToShip.deltaBps], m('Lo que deja el envío (incluye guías de compras a vendedores)', ops.figures.shippingResultCents!)],
    };
    for (const [name, wants] of Object.entries(sheets)) {
      const ws = wb.getWorksheet(name)!;
      for (const [label, unit, value, previous, delta] of wants) {
        let row: ExcelJS.Row | undefined;
        ws.eachRow((r) => {
          if (!row && r.getCell(1).value === label) row = r;
        });
        const got = [2, 3, 4].map((i) => [row!.getCell(i).value, typeof row!.getCell(i).value === 'number' ? row!.getCell(i).numFmt : null]);
        expect([name, label, got]).toEqual([name, label, [shown(unit, value), shown(unit, previous), shown('pct', delta)]]);
      }
    }

    // 2) Barrido: ningún número del libro (tablas, cubos y matrices) sin una cifra de la respuesta con esa unidad y formato.
    const source: Record<string, unknown> = { Resumen: fin, Finanzas: fin, Ventas: fin, Compras: buy, Inventario: inv, 'Operación': ops };
    let swept = 0;
    for (const [name, response] of Object.entries(source)) {
      const known = new Set<string>();
      collect(response, '', 'int', (response as { matrixUnit?: string }).matrixUnit === 'cents', known);
      const orphans = cells(wb)
        .filter((x) => x.sheet === name && typeof x.value === 'number')
        .filter((x) => !known.has(`${x.fmt}|${x.value}`))
        .map((x) => [x.row[0], x.value, x.fmt]);
      expect([name, orphans]).toEqual([name, []]);
      swept += cells(wb).filter((x) => x.sheet === name && typeof x.value === 'number').length;
    }
    expect(swept).toBeGreaterThanOrEqual(200);
  }, 120000);

  it('§7: un libro a la vez — el que espera de más recibe 429 EXPORT_IN_PROGRESS con Retry-After, y el turno se libera si falla', async () => {
    const url = '/admin/reports/export.xlsx?report=operations&from=2021-03-01&to=2021-03-31';
    const release = await exporter.takeTurn();
    const t0 = Date.now();
    const busy = await h.api('GET', url, { token: tokens.admin });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(4900);
    expect([busy.status, busy.body.error.code, busy.body.error.details.retryAfterSeconds, busy.headers['retry-after']]).toEqual([429, 'EXPORT_IN_PROGRESS', 10, '10']);
    // Quien espera menos que eso, entra en cuanto se suelta.
    const waiting = h.api('GET', url, { token: tokens.admin });
    setTimeout(release, 300);
    expect((await waiting).status).toBe(200);
    // Un fallo dentro del turno (colección inexistente) lo suelta.
    await expect(exporter.build(owner, { report: 'sales', ...RANGE, setId: 'no-existe' }, NOW)).rejects.toMatchObject({ status: 404 });
    (await exporter.takeTurn(10))();
    // Dos a la vez: en serie, los dos salen; nunca dos dentro.
    const write = jest.spyOn(exporter as never, 'write' as never);
    let inside = 0;
    let peak = 0;
    const original = (exporter as unknown as { write: (...a: unknown[]) => Promise<unknown> }).constructor.prototype.write;
    write.mockImplementation((async (...a: unknown[]) => {
      peak = Math.max(peak, ++inside);
      try {
        return await original.apply(exporter, a);
      } finally {
        inside -= 1;
      }
    }) as never);
    await Promise.all([1, 2, 3].map(() => exporter.build(owner, { report: 'finance', ...RANGE }, NOW)));
    expect(peak).toBe(1);
    write.mockRestore();
  }, 60000);

  it('§7: «los 7» avisa en la Portada que es de uso interno; un reporte suelto no', async () => {
    const note = 'Uso interno. Para compartir con Marketing, exporta solo el reporte de Marketing';
    const has = async (report: string) => cells(await book((await exporter.build(owner, { report, ...RANGE }, NOW)).body)).some((x) => x.sheet === 'Portada' && x.value === note);
    expect([await has('all'), await has('marketing'), await has('finance')]).toEqual([true, false, false]);
  }, 60000);

  it('QA-TB-8: en bloques mensuales la hoja Marketing rotula «mes», no «semana»', async () => {
    const analytics = h.app.get(MarketingAnalyticsService);
    const real = analytics.screen.bind(analytics);
    const spy = jest.spyOn(analytics, 'screen').mockImplementation(async (...a: Parameters<typeof real>) => {
      const payload = await real(...a);
      const columns = [{ key: 'actual', labelEs: 'Esta semana', kind: 'number' }, { key: 'anterior', labelEs: 'Semana anterior', kind: 'number' }];
      return { ...payload, tables: [{ ...payload.tables[0], columns: columns as never, rows: [] }] };
    });
    const labels = async (groupBy: string) => cells(await book((await exporter.build(owner, { report: 'marketing', ...RANGE, groupBy }, NOW)).body)).map((x) => x.value).filter((v) => typeof v === 'string' && /^(Esta semana|Semana anterior|Este mes|Mes anterior)$/.test(v));
    expect(new Set(await labels('month'))).toEqual(new Set(['Este mes', 'Mes anterior']));
    expect(new Set(await labels('week'))).toEqual(new Set(['Esta semana', 'Semana anterior']));
    spy.mockRestore();
  }, 120000);

  it('QA-TB-8: con los textos REALES de las pantallas, la hoja mensual dice «mes» en títulos, columnas y notas (es/en) y la exportación de hoy no cambia', async () => {
    const analytics = h.app.get(MarketingAnalyticsService);
    const texts = async (locale: string, groupBy: string) =>
      cells(await book((await exporter.build(owner, { report: 'marketing', ...RANGE, groupBy, locale }, NOW)).body))
        .filter((x) => x.sheet === 'Marketing' && typeof x.value === 'string')
        .map((x) => x.value as string);
    const WEEK = /(esta|la) semana|semana anterior/i;
    for (const locale of ['es', 'en']) {
      const month = await texts(locale, 'month');
      expect([locale, month.filter((v) => WEEK.test(v))]).toEqual([locale, []]);
      expect(month.some((v) => v.endsWith('Cifras del mes'))).toBe(true);
      expect(month).toEqual(expect.arrayContaining(['Este mes', 'Mes anterior']));
      expect((await texts(locale, 'week')).some((v) => v.endsWith('Cifras de la semana'))).toBe(true);
    }
    const today = await analytics.screen('r', resolveMarketingPeriod({ month: '2021-03' }, NOW), NOW, 'small_cells');
    expect(today.tables.some((table) => table.title === 'Cifras de la semana')).toBe(true);
  }, 120000);

  it('RT-S3: un `setId` con byte nulo o de control ⇒ 400, nunca 500', async () => {
    for (const path of ['finance/dashboard', 'purchases/dashboard', 'inventory/dashboard']) {
      for (const bad of ['%00', 'a%00b', '%01']) {
        const res = await h.api('GET', `/admin/reports/${path}?from=2021-03-01&to=2021-03-31&setId=${bad}`, { token: tokens.admin });
        expect([path, bad, res.status, res.body.error.details.field]).toEqual([path, bad, 400, 'setId']);
      }
    }
    expect((await h.api('GET', '/admin/reports/export.xlsx?report=sales&from=2021-03-01&to=2021-03-31&setId=%00', { token: tokens.admin })).status).toBe(400);
  }, 60000);

  it('QA-TB-2: la ganancia si se vende solo resta el costo de las piezas con precio y dice cuántas faltan', async () => {
    const db = h.prisma;
    const set = await db.cardSet.findUniqueOrThrow({ where: { id: SID.set1 } });
    const card = await db.card.findUniqueOrThrow({ where: { id: SID.cardX } });
    await db.cardSet.create({ data: { ...set, id: 'dashx-set', externalId: 'dashx-set' } as never });
    await db.card.create({ data: { ...card, id: 'dashx-card', externalId: 'dashx-card', setId: 'dashx-set' } as never });
    try {
      await db.inventoryItem.create({
        data: { id: 'dashx-unpriced', folio: 'DASHX-UNPRICED', cardId: 'dashx-card', productType: 'graded', gradingCompany: 'PSA', gradeValue: '10', acquisitionType: 'compra', acquisitionCostCents: 900000, status: 'listed', ownerType: 'platform', createdAt: new Date('2021-02-01T18:00:00Z') } as never,
      });
      const admin = h.app.get(AdminService);
      const inventory = h.app.get(InventoryDashboardService);
      const valued = await admin.valuedInventoryItems();
      const priced = valued.filter((v) => v.referenceCents !== null);
      expect(valued.length - priced.length).toBeGreaterThanOrEqual(1);
      const expected = priced.length ? priced.reduce((t, v) => t + v.referenceCents! - (v.acquisitionCostCents ?? 0), 0) : null;
      const q = { from: '2021-12-01', to: '2021-12-15' };
      const all = await inventory.dashboard(owner, q, NOW);
      expect([all.figures.potentialProfitCents, all.figures.pendingPriceCount]).toEqual([expected, valued.length - priced.length]);
      const value = await admin.inventoryValue();
      expect([value.potentialCents, value.pendingPriceCount]).toEqual([expected, valued.length - priced.length]);
      expect(value.atCostCents).toBe(valued.reduce((t, v) => t + (v.acquisitionCostCents ?? 0), 0));
      const none = await inventory.dashboard(owner, { ...q, setId: 'dashx-set' }, NOW);
      expect([none.figures.potentialProfitCents, none.figures.pendingPriceCount, none.figures.saleValueCents]).toEqual([null, 1, 0]);
      expect((await inventory.dashboard(Role.vault_operator, { ...q, setId: 'dashx-set' }, NOW)).figures.pendingPriceCount).toBe(1);
      const wb = await book((await exporter.build(owner, { report: 'inventory', ...q, setId: 'dashx-set' }, NOW)).body);
      expect(rowOf(wb, 'Inventario', 'Ganancia si se vende (hoy, estimada, antes de comisiones e impuestos)')![1]).toBe('no disponible');
      expect(rowOf(wb, 'Inventario', 'Piezas sin precio, fuera del cálculo (hoy)')![1]).toBe(1);
    } finally {
      await db.inventoryItem.deleteMany({ where: { cardId: 'dashx-card' } });
      await db.card.deleteMany({ where: { id: 'dashx-card' } });
      await db.cardSet.deleteMany({ where: { id: 'dashx-set' } });
    }
  }, 60000);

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
