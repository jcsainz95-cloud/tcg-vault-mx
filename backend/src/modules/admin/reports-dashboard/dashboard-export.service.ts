/**
 * dashboard-export.service.ts — 💰 §REPORTES-TABLERO-2 §7: `GET /admin/reports/export.xlsx`. Llama a los MISMOS servicios de
 * los tableros y solo da formato (ninguna cifra nueva). Marketing NO copia la pantalla: usa las lecturas de las exportaciones
 * de hoy (`screen('r'|'b', …, 'small_cells')`), solo semanas o meses CERRADOS completos, porque el archivo se comparte.
 */
import { HttpStatus, Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { BusinessException } from '../../../common/business.exception';
import { parseEnumFilter } from '../../../common/enum-filter';
import type { ScreenPayload } from '../../marketing/marketing-aggregates.types';
import { MarketingExportService } from '../../marketing/export/marketing-export.service';
import { MarketingAnalyticsService } from '../../marketing/marketing-analytics.service';
import { MarketingExternalSources } from '../../marketing/marketing-external-sources';
import { resolveMarketingPeriod, type MarketingPeriod } from '../../marketing/marketing-period';
import { addDays, isoWeekday, type Ymd } from '../../sales-analytics/sales-period';
import { daysInMonth, monthsOfRange } from '../reports-a/proration';
import { EXPORT_LIMITS, Frame, readFrame } from './dashboard-period';
import { CellKind, dec, int, money, pct, ReportSheet, text, Value } from './export-sheet';
import { FinanceDashboardService, DashboardQuery } from './finance-dashboard.service';
import { InventoryDashboardService } from './inventory-dashboard.service';
import { OperationsDashboardService } from './operations-dashboard.service';
import { PurchasesDashboardService } from './purchases-dashboard.service';
import type {
  DashBucket,
  DashCompareInfo,
  ExportReport,
  FinanceDashboardResponse,
  FinanceMatrixKey,
  InventoryDashboardResponse,
  MatrixRow,
  OperationsDashboardResponse,
  PurchasesDashboardResponse,
} from './dashboard.types';

export const EXPORT_REPORT_VALUES: readonly ExportReport[] = ['summary', 'finance', 'sales', 'purchases', 'inventory', 'operations', 'marketing', 'all'];
export const OPERATOR_REPORTS: readonly ExportReport[] = ['inventory', 'operations'];
const LOCALES = ['es', 'en'] as const;
type Locale = (typeof LOCALES)[number];
const ALL_REPORTS = EXPORT_REPORT_VALUES.filter((r): r is Exclude<ExportReport, 'all'> => r !== 'all');
export const MARKETING_MAX_MONTHS = 12;
export const MARKETING_MAX_WEEKS = 26;
/** §REPORTES-TABLERO-2 §7: un libro a la vez por proceso; el siguiente espera este tiempo y luego `429`. */
export const EXPORT_WAIT_MS = 5000;
export const EXPORT_RETRY_AFTER_SECONDS = 10;

/** `[es, en]`. */
const L = {
  cover: ['Portada', 'Cover'],
  summary: ['Resumen', 'Summary'],
  finance: ['Finanzas', 'Finance'],
  sales: ['Ventas', 'Sales'],
  purchases: ['Compras', 'Purchases'],
  inventory: ['Inventario', 'Inventory'],
  operations: ['Operación', 'Operations'],
  marketing: ['Marketing', 'Marketing'],
  na: ['no disponible', 'not available'],
  figures: ['Cifras', 'Figures'],
  figure: ['Cifra', 'Figure'],
  value: ['Periodo', 'Period'],
  previous: ['Comparación', 'Comparison'],
  change: ['Variación', 'Change'],
  changePts: ['Variación (puntos)', 'Change (points)'],
  byBucket: ['Por cubo', 'By bucket'],
  from: ['Desde', 'From'],
  to: ['Hasta', 'To'],
  matrix: ['Matriz por mes', 'Monthly matrix'],
  concept: ['Concepto', 'Item'],
  netSales: ['Ventas netas', 'Net sales'],
  grossProfit: ['Ganancia bruta', 'Gross profit'],
  marginBps: ['Margen', 'Margin'],
  result: ['Resultado', 'Result'],
  contribution: ['Antes de gastos fijos', 'Before fixed costs'],
  orders: ['Pedidos', 'Orders'],
  avgTicket: ['Ticket promedio', 'Average ticket'],
  pieces: ['Piezas', 'Pieces'],
  purchasesPaid: ['Pagado a vendedores', 'Paid to sellers'],
  cogs: ['Costo de lo vendido', 'Cost of goods sold'],
  paymentFee: ['Comisión de pago', 'Payment fees'],
  shipping: ['Resultado del envío', 'Shipping result'],
  fixedCosts: ['Gastos fijos', 'Fixed costs'],
  resultBps: ['Resultado / ventas', 'Result / sales'],
  bridge: ['Puente de ventas', 'Sales bridge'],
  ordersBridge: ['Puente pedidos y venta por pedido', 'Orders and sales-per-order bridge'],
  byOrders: ['Más/menos pedidos', 'More/fewer orders'],
  byTicket: ['Más/menos venta neta por pedido', 'Higher/lower net sales per order'],
  waterfall: ['Cascada', 'Waterfall'],
  amount: ['Importe', 'Amount'],
  byLine: ['Por línea', 'By line'],
  line: ['Línea', 'Line'],
  collections: ['Colecciones', 'Collections'],
  collection: ['Colección', 'Collection'],
  others: ['Otras', 'Others'],
  noCollection: ['Sin colección', 'No collection'],
  products: ['Productos', 'Products'],
  product: ['Producto', 'Product'],
  hours: ['Pedidos por día y hora', 'Orders by weekday and hour'],
  weekday: ['Día', 'Day'],
  customers: ['Clientes', 'Customers'],
  returning: ['Pedidos de quien regresa', 'Orders from returning customers'],
  fresh: ['Pedidos de clientes nuevos', 'Orders from new customers'],
  returningShare: ['Regresan de cada 100', 'Returning share'],
  sealed: ['Sellado', 'Sealed'],
  raw: ['Sueltas', 'Singles'],
  graded: ['Gradeadas', 'Graded'],
  accessory: ['Accesorios', 'Accessories'],
  unassigned: ['Sin línea', 'Unassigned'],
  total: ['Total', 'Total'],
  paid: ['Pagado a vendedores (efectivo)', 'Paid to sellers (cash)'],
  paidCredit: ['Pagado en crédito', 'Paid in store credit'],
  replenishPer100: ['Entraron por cada $100 de costo vendido', 'Restocked per $100 of cost sold'],
  cost: ['Inventario a costo', 'Inventory at cost'],
  stalePieces: ['Piezas paradas', 'Stale pieces'],
  staleCost: ['Costo parado', 'Stale cost'],
  staleShare: ['Porcentaje parado', 'Stale share'],
  monthsOfInventory: ['Meses de inventario', 'Months of inventory'],
  saleValue: ['Valor a precio de venta (hoy)', 'Value at sale price (today)'],
  pendingPrice: ['Piezas sin precio, fuera del cálculo (hoy)', 'Pieces without a price, left out of the calculation (today)'],
  potential: ['Ganancia si se vende (hoy, estimada, antes de comisiones e impuestos)', 'Profit if sold (today, estimate, before fees and taxes)'],
  aging: ['Antigüedad (hoy)', 'Aging (today)'],
  days: ['Días', 'Days'],
  demand: ['Lo más pedido sin existencia (hoy)', 'Most wanted out of stock (today)'],
  score: ['Puntaje', 'Score'],
  accessoryUnits: ['Accesorios en existencia (hoy, unidades)', 'Accessory units in stock (today)'],
  shipmentsIn: ['Envíos que entran', 'Shipments in'],
  shipmentsOut: ['Envíos que salen', 'Shipments out'],
  hoursToShip: ['Horas para enviar', 'Hours to ship'],
  shippingResult: ['Lo que deja el envío (incluye guías de compras a vendedores)', 'Shipping result (includes inbound labels)'],
  report: ['Reporte', 'Report'],
  period: ['Periodo', 'Period'],
  detail: ['Detalle', 'Detail'],
  day: ['día', 'day'],
  week: ['semana', 'week'],
  month: ['mes', 'month'],
  comparison: ['Comparación', 'Comparison'],
  prev: ['periodo anterior', 'previous period'],
  year: ['año anterior', 'previous year'],
  basis: ['Cobertura de la comparación', 'Comparison coverage'],
  complete: ['completa', 'complete'],
  partial: ['contra lo que hay (parcial)', 'partial data'],
  none: ['sin periodo anterior', 'no previous period'],
  filters: ['Filtros aplicados', 'Filters applied'],
  noFilters: ['sin filtros', 'no filters'],
  origin: ['Origen', 'Origin'],
  generated: ['Generado (hora de México)', 'Generated (Mexico City time)'],
  costMissing: ['Costos faltantes', 'Missing costs'],
  unavailableMonths: ['Meses no disponibles', 'Months not available'],
  unexplained: ['Piezas sin historia que cuadre', 'Pieces with unexplained history'],
  todayPhotos: ['Fotos de hoy (no cambian con el periodo)', 'Snapshots of today (not affected by the period)'],
  todayList: ['valor de venta, ganancia si se vende, antigüedad, lo más pedido y accesorios', 'sale value, potential profit, aging, demand and accessories'],
  internal: ['Uso interno. Para compartir con Marketing, exporta solo el reporte de Marketing', 'Internal use. To share with Marketing, export only the Marketing report'],
  mktNote: ['Marketing: solo semanas o meses cerrados completos; sin días, sin origen y sin año anterior; celdas pequeñas ocultas.', 'Marketing: only full closed weeks or months; no days, origin or previous year; small cells hidden.'],
  mktNone: ['Marketing: no disponible (ningún periodo cerrado completo dentro del rango).', 'Marketing: not available (no full closed period inside the range).'],
  mktCut: ['Marketing: se incluyen solo los periodos cerrados más recientes', 'Marketing: only the most recent closed periods are included'],
  mktGa4: ['Lo que dependa de GA4 y no respondió sale «NO MEDIDO».', 'GA4-based tables that did not answer show as not measured.'],
} satisfies Record<string, [string, string]>;
type Key = keyof typeof L;
type Tr = (k: Key) => string;

export interface ExportQueryInput {
  report?: unknown;
  from?: unknown;
  to?: unknown;
  groupBy?: unknown;
  compare?: unknown;
  line?: unknown;
  setId?: unknown;
  origin?: unknown;
  locale?: unknown;
}

export interface ExportResult {
  filename: string;
  body: Buffer;
  report: ExportReport;
  from: Ymd;
  to: Ymd;
  filters: Record<string, string>;
  withMarketing: boolean;
}

const WEEKDAYS: Record<Locale, string[]> = {
  es: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
};

/**
 * La unidad de CADA métrica que el libro escribe (RT-C1). Es una lista cerrada: una métrica sin unidad aquí no compila, y cada
 * constructor de cifra solo admite las métricas de su unidad (dinero en centavos, porcentaje en puntos base, conteo, decimal).
 */
const METRIC_KIND = {
  netSales: 'money',
  grossProfit: 'money',
  result: 'money',
  contribution: 'money',
  avgTicket: 'money',
  purchasesPaid: 'money',
  cogs: 'money',
  paymentFee: 'money',
  shipping: 'money',
  fixedCosts: 'money',
  paid: 'money',
  paidCredit: 'money',
  replenishPer100: 'money',
  cost: 'money',
  staleCost: 'money',
  shippingResult: 'money',
  marginBps: 'pct',
  resultBps: 'pct',
  staleShare: 'pct',
  orders: 'int',
  pieces: 'int',
  stalePieces: 'int',
  shipmentsIn: 'int',
  shipmentsOut: 'int',
  hoursToShip: 'dec',
  monthsOfInventory: 'dec',
} as const satisfies Record<string, Exclude<CellKind, 'text'>>;
type Metric = keyof typeof METRIC_KIND;
type MetricOf<K extends CellKind> = { [M in Metric]: (typeof METRIC_KIND)[M] extends K ? M : never }[Metric];
const CELL: Record<Exclude<CellKind, 'text'>, (v: number | null) => Value> = { money, pct, int, dec };
const cellOf = (metric: Metric, v: number | null): Value => CELL[METRIC_KIND[metric]](v);

/** Tabla por cubo: una columna por métrica y su variación. */
function bucketTable<M extends Metric>(sh: ReportSheet, t: Tr, buckets: DashBucket<M>[], metrics: M[]): void {
  sh.table(
    t('byBucket'),
    [t('from'), t('to'), ...metrics.flatMap((m) => [t(m), `${t('change')} ${t(m)}`])],
    buckets.map((b) => [
      text(b.from),
      text(b.to),
      ...metrics.flatMap((m) => {
        const c = b.change[m];
        return [cellOf(m, b.values[m]), pct('diffBps' in c ? c.diffBps : c.deltaBps)];
      }),
    ]),
  );
}

function matrixTable(sh: ReportSheet, t: Tr, months: string[], rows: { label: string; metric: Metric; row: Pick<MatrixRow, 'values' | 'change'> }[]): void {
  sh.table(
    t('matrix'),
    [t('concept'), ...months, t('change')],
    rows.map(({ label, metric, row }) => [text(label), ...row.values.map((v) => cellOf(metric, v)), pct('diffBps' in row.change ? row.change.diffBps : row.change.deltaBps)]),
  );
}

interface Fig {
  metric: Metric;
  value: number | null;
  previous: number | null;
  delta: number | null;
}
function figuresTable(sh: ReportSheet, t: Tr, figs: Fig[]): void {
  sh.table(
    t('figures'),
    [t('figure'), t('value'), t('previous'), t('change')],
    figs.map((f) => [text(t(f.metric)), cellOf(f.metric, f.value), cellOf(f.metric, f.previous), pct(f.delta)]),
  );
}
const ofMoney = (metric: MetricOf<'money'>, d: { cents: number | null; previousCents: number | null; deltaBps: number | null }): Fig => ({ metric, value: d.cents, previous: d.previousCents, delta: d.deltaBps });
const ofCount = (metric: MetricOf<'int'>, d: { value: number | null; previousValue: number | null; deltaBps: number | null }): Fig => ({ metric, value: d.value, previous: d.previousValue, delta: d.deltaBps });
const ofBps = (metric: MetricOf<'pct'>, d: { value: number | null; previous: number | null; diffBps: number | null }): Fig => ({ metric, value: d.value, previous: d.previous, delta: d.diffBps });

const filtersText = (t: Tr, f: { line: string; setName: string | null }) =>
  [f.line !== 'all' ? `${t('line')}: ${t(f.line as Key)}` : '', f.setName ? `${t('collection')}: ${f.setName}` : ''].filter(Boolean).join(' · ') || t('noFilters');

/**
 * Las pantallas redactan por semana; en un bloque mensual el libro dice «mes» (QA-TB-8). Solo en ESTE libro: se copia la carga,
 * las exportaciones de marketing de hoy no cambian. El orden importa (concordancia); «fin de semana» no casa con ninguna.
 */
const MONTH_WORDING: [RegExp, string][] = [
  [/esta semana y la anterior/g, 'este mes y el anterior'],
  [/Esta semana/g, 'Este mes'],
  [/esta semana/g, 'este mes'],
  [/Semana anterior/g, 'Mes anterior'],
  [/semana anterior/g, 'mes anterior'],
  [/de la semana/g, 'del mes'],
];
const monthly = (v: string) => MONTH_WORDING.reduce((out, [from, to]) => out.replace(from, to), v);
const monthLabels = (p: ScreenPayload): ScreenPayload => ({
  ...p,
  tables: p.tables.map((table) => ({
    ...table,
    title: monthly(table.title),
    columns: table.columns.map((c) => ({ ...c, labelEs: monthly(c.labelEs) })),
    // Las celdas de texto de «Resumen» (r) son frases del servidor; las de otras pantallas pueden ser datos (utm) y no se tocan.
    rows: p.screen === 'r' ? table.rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === 'string' ? monthly(v) : v]))) : table.rows,
    ...(table.notes ? { notes: table.notes.map(monthly) } : {}),
    ...(table.notMeasuredReason ? { notMeasuredReason: monthly(table.notMeasuredReason) } : {}),
  })),
});

@Injectable()
export class DashboardExportService {
  constructor(
    private readonly finance: FinanceDashboardService,
    private readonly purchases: PurchasesDashboardService,
    private readonly inventory: InventoryDashboardService,
    private readonly operations: OperationsDashboardService,
    private readonly analytics: MarketingAnalyticsService,
    private readonly marketingExport: MarketingExportService,
    private readonly external: MarketingExternalSources,
  ) {}

  private busy = false;
  private readonly waiting: (() => void)[] = [];

  /** Toma el turno y devuelve cómo soltarlo. El servicio es único por proceso, así que el turno también. */
  async takeTurn(waitMs = EXPORT_WAIT_MS): Promise<() => void> {
    if (this.busy) {
      await new Promise<void>((resolve, reject) => {
        const go = () => {
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          this.waiting.splice(this.waiting.indexOf(go), 1);
          reject(new BusinessException('EXPORT_IN_PROGRESS', HttpStatus.TOO_MANY_REQUESTS, 'Another export is being generated', { retryAfterSeconds: EXPORT_RETRY_AFTER_SECONDS }));
        }, waitMs);
        this.waiting.push(go);
      });
    }
    this.busy = true;
    return () => {
      const next = this.waiting.shift();
      if (next) next();
      else this.busy = false;
    };
  }

  /** Lee `report` (obligatorio). El controlador decide el rol con él ANTES de leer nada más. */
  readReport(raw: unknown): ExportReport {
    return parseEnumFilter('report', raw, EXPORT_REPORT_VALUES) ?? 'all';
  }

  async build(role: Role, q: ExportQueryInput, now: Date = new Date()): Promise<ExportResult> {
    const report = this.readReport(q.report);
    const locale: Locale = parseEnumFilter('locale', q.locale, LOCALES) ?? 'es';
    // Validación completa (periodo y topes) ANTES de generar: rebasar ⇒ 400 sin archivo.
    const frame = readFrame(q, now, report === 'marketing' ? { day: Infinity, week: Infinity, month: Infinity } : EXPORT_LIMITS);
    const release = await this.takeTurn();
    try {
      return await this.write(role, q, now, report, locale, frame);
    } finally {
      release();
    }
  }

  private async write(role: Role, q: ExportQueryInput, now: Date, report: ExportReport, locale: Locale, frame: Frame): Promise<ExportResult> {
    const owner = role === Role.super_admin;
    const t: Tr = (k) => L[k]?.[locale === 'es' ? 0 : 1] ?? String(k);
    const wanted = report === 'all' ? ALL_REPORTS : [report];
    const base: DashboardQuery = { from: q.from, to: q.to, groupBy: frame.groupBy, compare: frame.mode };
    const filtered: DashboardQuery = { ...base, line: q.line, setId: q.setId };

    const wb = new ExcelJS.Workbook();
    wb.creator = 'TCG HUNT';
    wb.created = now;
    const coverWs = wb.addWorksheet(t('cover'));
    const cover: string[][] = [];
    const add = (name: string) => new ReportSheet(wb.addWorksheet(name), t('na'));
    let compare: DashCompareInfo | null = null;
    let filters: Record<string, string> = {};
    let filterLabel: string | null = null;
    let finance: Promise<FinanceDashboardResponse> | null = null;
    const financeData = () => (finance ??= this.finance.dashboard(filtered, now, EXPORT_LIMITS));

    for (const name of wanted) {
      if (name === 'marketing') {
        await this.writeMarketing(wb, t, frame, now, cover);
        continue;
      }
      const sh = add(t(name));
      if (name === 'summary' || name === 'finance' || name === 'sales') {
        const d = await financeData();
        compare = d.compare;
        filters = this.filtersOf(d.filters);
        filterLabel = filtersText(t, d.filters);
        sh.note(t('filters'), filtersText(t, d.filters));
        sh.blank();
        this.writeFinance(sh, t, locale, name, d);
        cover.push([`${t(name)} · ${t('costMissing')}`, String(d.costMissingCount)]);
      } else if (name === 'purchases') {
        const d = await this.purchases.dashboard(filtered, now, EXPORT_LIMITS);
        compare = d.compare;
        filters = this.filtersOf(d.filters);
        filterLabel = filtersText(t, d.filters);
        sh.note(t('filters'), filtersText(t, d.filters));
        sh.blank();
        this.writePurchases(sh, t, d);
        cover.push([`${t(name)} · ${t('costMissing')}`, String(d.costMissingCount)]);
      } else if (name === 'inventory') {
        const d = await this.inventory.dashboard(role, filtered, now, EXPORT_LIMITS);
        compare = d.compare;
        filters = this.filtersOf(d.filters);
        filterLabel = filtersText(t, d.filters);
        sh.note(t('filters'), filtersText(t, d.filters));
        sh.blank();
        this.writeInventory(sh, t, d, owner);
        cover.push([`${t(name)} · ${t('costMissing')}`, String(d.costMissingCount)]);
        cover.push([t('unavailableMonths'), d.unavailableMonths.join(', ') || '—']);
        cover.push([t('unexplained'), String(d.unexplainedPieces)]);
        cover.push([t('todayPhotos'), owner ? t('todayList') : t('accessoryUnits')]);
      } else {
        const d = await this.operations.dashboard(role, base, now, EXPORT_LIMITS);
        compare = d.compare;
        sh.note(t('filters'), t('noFilters'));
        sh.blank();
        this.writeOperations(sh, t, d, owner);
      }
    }

    this.writeCover(new ReportSheet(coverWs, t('na')), t, locale, report, frame, compare, filterLabel ?? t('noFilters'), cover, now);
    const body = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      filename: `tcghunt-${report === 'all' ? 'todos' : report}-${frame.from}_${frame.to}.xlsx`,
      body,
      report,
      from: frame.from,
      to: frame.to,
      filters,
      withMarketing: wanted.includes('marketing'),
    };
  }

  private filtersOf(f: { line: string; setId: string | null }): Record<string, string> {
    return { ...(f.line !== 'all' ? { line: f.line } : {}), ...(f.setId ? { setId: f.setId } : {}) };
  }

  private writeCover(sh: ReportSheet, t: Tr, locale: Locale, report: ExportReport, f: Frame, compare: DashCompareInfo | null, filterLabel: string, extra: string[][], now: Date): void {
    sh.note('TCG HUNT');
    if (report === 'all') sh.note(t('internal'));
    sh.note(t('report'), report === 'all' ? ALL_REPORTS.map((r) => t(r)).join(', ') : t(report));
    sh.note(t('period'), `${f.from} → ${f.to}`);
    sh.note(t('detail'), t(f.groupBy));
    sh.note(t('comparison'), `${t(f.mode)}: ${f.cmp.from} → ${f.cmp.to}`);
    if (compare) sh.note(t('basis'), `${t(compare.basis)}${compare.dataSince ? ` (${compare.dataSince})` : ''}`);
    sh.note(t('filters'), filterLabel);
    sh.note(t('generated'), new Intl.DateTimeFormat(locale === 'es' ? 'es-MX' : 'en-US', { timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' }).format(now));
    for (const [k, v] of extra) sh.note(k, v ?? '');
  }

  private writeFinance(sh: ReportSheet, t: Tr, locale: Locale, name: 'summary' | 'finance' | 'sales', d: FinanceDashboardResponse): void {
    const f = d.figures;
    const net = ofMoney('netSales', f.netSalesCents);
    const gross = ofMoney('grossProfit', f.grossProfitCents);
    const margin = ofBps('marginBps', f.marginBps);
    const result = f.resultCents ? ofMoney('result', f.resultCents) : ofMoney('contribution', f.contributionCents);
    const orders = ofCount('orders', f.orders);
    const ticket = ofMoney('avgTicket', f.avgTicketCents);
    const pieces = ofCount('pieces', f.pieces);
    const resultMetric = d.figures.resultCents ? ('result' as const) : ('contribution' as const);
    const label = (key: string, name_: string | null) => name_ ?? (key === 'others' ? t('others') : key === 'none' ? t('noCollection') : t(key as Key));
    const matrixOf = (keys: FinanceMatrixKey[]) =>
      matrixTable(
        sh,
        t,
        d.matrix.months,
        keys.map((k) => ({ label: t(k as Key), metric: k, row: d.matrix.rows.find((r) => r.key === k)! })),
      );
    const lines = () =>
      sh.table(
        t('byLine'),
        [t('line'), t('netSales'), t('grossProfit'), t('marginBps'), `${t('netSales')} · ${t('previous')}`, `${t('change')} ${t('netSales')}`, `${t('change')} ${t('grossProfit')}`, `${t('changePts')} · ${t('marginBps')}`],
        d.byLine.map((l) => [text(t(l.line)), money(l.netSalesCents), money(l.grossProfitCents), pct(l.marginBps), money(l.previous.netSalesCents), pct(l.changeBps), pct(l.grossProfitChangeBps), pct(l.marginDiffBps)]),
      );
    const bridge = () =>
      sh.table(
        t('bridge'),
        [t('concept'), t('amount')],
        d.salesBridge.map((s) => [text(label(s.key, s.label)), money(s.cents)]),
      );

    if (name === 'summary') {
      figuresTable(sh, t, [net, gross, margin, result, orders, ticket]);
      bucketTable(sh, t, d.buckets, ['netSales', 'grossProfit', 'marginBps', resultMetric, 'orders', 'avgTicket']);
      bridge();
      lines();
      matrixOf(['netSales', 'grossProfit', 'marginBps', resultMetric, 'orders', 'avgTicket', 'purchasesPaid']);
    } else if (name === 'finance') {
      figuresTable(sh, t, [net, gross, margin, result]);
      bucketTable(sh, t, d.buckets, ['netSales', 'grossProfit', 'marginBps', resultMetric]);
      sh.table(
        t('waterfall'),
        [t('concept'), t('amount')],
        d.waterfall.map((w) => [text(t((w.key === 'shipping' ? 'shipping' : w.key) as Key)), money(w.cents)]),
      );
      lines();
      matrixOf(['netSales', 'cogs', 'grossProfit', 'paymentFee', 'shipping', 'fixedCosts', 'result', 'contribution', 'resultBps']);
    } else {
      figuresTable(sh, t, [net, orders, ticket, pieces, margin]);
      bucketTable(sh, t, d.buckets, ['netSales', 'orders', 'avgTicket', 'pieces', 'marginBps']);
      sh.table(
        t('ordersBridge'),
        [t('concept'), t('amount')],
        (d.ordersBridge ?? []).map((s) => [text(t(s.key === 'orders' ? 'byOrders' : 'byTicket')), money(s.cents)]),
      );
      sh.table(
        t('collections'),
        [t('collection'), t('netSales'), t('marginBps'), t('pieces')],
        d.collections.points.map((p) => [text(p.name), money(p.netSalesCents), pct(p.marginBps), int(p.pieces)]),
      );
      sh.table(
        t('products'),
        [t('product'), t('collection'), t('line'), t('pieces'), t('netSales'), t('previous'), t('change')],
        d.products.map((p) => [text(p.name), text(p.setName ?? '—'), text(t(p.line)), int(p.pieces), money(p.netSalesCents), money(p.previousNetSalesCents), pct(p.changeBps)]),
      );
      matrixTable(
        sh,
        t,
        d.matrix.months,
        d.matrix.setRows.map((r) => ({ label: r.name ?? t('others'), metric: 'netSales', row: r })),
      );
      sh.table(
        t('hours'),
        [t('weekday'), ...Array.from({ length: 8 }, (_, b) => `${String(b * 3).padStart(2, '0')}–${String(b * 3 + 3).padStart(2, '0')}`)],
        WEEKDAYS[locale].map((day, i) => [text(day), ...d.hours.filter((h) => h.weekday === i + 1).map((h) => int(h.orders))]),
      );
      sh.table(
        t('customers'),
        [t('figure'), t('value'), t('previous'), t('change')],
        [
          [text(t('returning')), int(d.customers.returningOrders), int(d.customers.previousReturningOrders), pct(d.customers.returningChangeBps)],
          [text(t('fresh')), int(d.customers.newOrders), int(d.customers.previousNewOrders), pct(d.customers.newChangeBps)],
          [text(t('returningShare')), pct(d.customers.returningBps), text('—'), text('—')],
        ],
      );
    }
  }

  private writePurchases(sh: ReportSheet, t: Tr, d: PurchasesDashboardResponse): void {
    const f = d.figures;
    figuresTable(sh, t, [ofMoney('paid', f.paidCents), ofMoney('paidCredit', f.paidCreditCents), ofCount('pieces', f.pieces), ofMoney('replenishPer100', f.replenishPer100Cents)]);
    bucketTable(sh, t, d.buckets, ['paid', 'paidCredit', 'pieces', 'replenishPer100']);
    sh.table(
      t('byLine'),
      [t('line'), t('paid'), t('previous'), t('change')],
      d.byLine.map((l) => [text(t(l.line)), money(l.paidCents), money(l.previousPaidCents), pct(l.changeBps)]),
    );
    matrixTable(sh, t, d.matrix.months, d.matrix.rows.map((r) => ({ label: t(r.key), metric: 'paid', row: r })));
  }

  private writeInventory(sh: ReportSheet, t: Tr, d: InventoryDashboardResponse, owner: boolean): void {
    const f = d.figures;
    figuresTable(sh, t, [
      ...(owner && f.costCents ? [ofMoney('cost', f.costCents)] : []),
      ofCount('pieces', f.pieces),
      ofCount('stalePieces', f.stalePieces),
      ...(owner && f.staleCostCents ? [ofMoney('staleCost', f.staleCostCents)] : []),
      ofBps('staleShare', f.staleBps),
      ...(owner && f.monthsOfInventory ? [{ metric: 'monthsOfInventory' as const, value: f.monthsOfInventory.value, previous: f.monthsOfInventory.previous, delta: null }] : []),
    ]);
    if (owner) {
      sh.line(text(t('saleValue')), money(f.saleValueCents));
      sh.line(text(t('potential')), money(f.potentialProfitCents));
    }
    sh.line(text(t('pendingPrice')), int(f.pendingPriceCount));
    sh.line(text(t('accessoryUnits')), int(d.accessoryUnits));
    sh.blank();
    bucketTable(sh, t, d.buckets, owner ? ['cost', 'pieces', 'stalePieces', 'monthsOfInventory'] : ['pieces', 'stalePieces']);
    sh.table(
      t('byLine'),
      [t('line'), ...(owner ? [t('cost'), `${t('cost')} · ${t('previous')}`, `${t('change')} ${t('cost')}`, t('monthsOfInventory')] : []), t('pieces'), `${t('change')} ${t('pieces')}`, t('stalePieces')],
      d.byLine.map((l) => [text(t(l.line)), ...(owner ? [money(l.costCents), money(l.previousCostCents), pct(l.costChangeBps), dec(l.monthsOfInventory)] : []), int(l.pieces), pct(l.piecesChangeBps), int(l.stalePieces)]),
    );
    sh.table(
      t('aging'),
      [t('days'), t('pieces'), ...(owner ? [t('cost'), t('saleValue')] : [])],
      d.aging.buckets.map((b) => [text(b.key), int(b.pieces), ...(owner ? [money(b.costCents), money(b.valueCents)] : [])]),
    );
    if (owner) {
      sh.table(
        t('demand'),
        [t('product'), t('collection'), t('score')],
        (d.demand ?? []).map((r) => [text(r.cardName), text(r.setName ?? '—'), int(r.score)]),
      );
    }
    matrixTable(sh, t, d.matrix.months, d.matrix.rows.map((r) => ({ label: t(r.key), metric: d.matrixUnit === 'cents' ? 'cost' : 'pieces', row: r })));
  }

  private writeOperations(sh: ReportSheet, t: Tr, d: OperationsDashboardResponse, owner: boolean): void {
    const f = d.figures;
    figuresTable(sh, t, [
      ofCount('shipmentsIn', f.shipmentsIn),
      ofCount('shipmentsOut', f.shipmentsOut),
      { metric: 'hoursToShip' as const, value: f.hoursToShip.value, previous: f.hoursToShip.previous, delta: f.hoursToShip.deltaBps },
      ...(owner && f.shippingResultCents ? [ofMoney('shippingResult', f.shippingResultCents)] : []),
    ]);
    const metrics = owner ? (['shipmentsIn', 'shipmentsOut', 'hoursToShip', 'shippingResult'] as const) : (['shipmentsIn', 'shipmentsOut', 'hoursToShip'] as const);
    bucketTable(sh, t, d.buckets, [...metrics]);
    matrixTable(sh, t, d.matrix.months, metrics.map((k) => ({ label: t(k), metric: k, row: d.matrix.rows.find((r) => r.key === k)! })));
  }

  /** Los periodos CERRADOS completos dentro de `[from, to]` (meses con `groupBy=month`, si no semanas). */
  closedPeriods(f: Frame, now: Date): { periods: MarketingPeriod[]; cut: boolean } {
    const candidates: Record<string, string>[] = [];
    if (f.groupBy === 'month') {
      for (const ym of monthsOfRange(f.from, f.to)) {
        if (f.from <= `${ym}-01` && f.to >= `${ym}-${String(daysInMonth(ym)).padStart(2, '0')}`) candidates.push({ month: ym });
      }
    } else {
      for (let d = addDays(f.from, (8 - isoWeekday(f.from)) % 7); addDays(d, 6) <= f.to; d = addDays(d, 7)) candidates.push({ weekStart: d });
    }
    const max = f.groupBy === 'month' ? MARKETING_MAX_MONTHS : MARKETING_MAX_WEEKS;
    const periods: MarketingPeriod[] = [];
    // De lo más reciente hacia atrás: los que no están cerrados no entran (los decide la misma regla que la exportación de hoy).
    let cut = false;
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
      let p: MarketingPeriod;
      try {
        p = resolveMarketingPeriod(candidates[i], now);
      } catch {
        continue;
      }
      if (periods.length === max) {
        cut = true;
        break;
      }
      periods.unshift(p);
    }
    return { periods, cut };
  }

  private async writeMarketing(wb: ExcelJS.Workbook, t: Tr, f: Frame, now: Date, cover: string[][]): Promise<void> {
    const ws = wb.addWorksheet(t('marketing'));
    const sh = new ReportSheet(ws, t('na'));
    sh.note(t('filters'), t('noFilters'));
    const { periods, cut } = this.closedPeriods(f, now);
    cover.push(['Marketing', t('mktNote')]);
    if (periods.length === 0) {
      sh.note(t('mktNone'));
      cover.push(['Marketing', t('mktNone')]);
      return;
    }
    if (cut) {
      const note = `${t('mktCut')} (${periods.length})`;
      sh.note(note);
      cover.push(['Marketing', note]);
    }
    sh.note(t('mktGa4'));
    await this.external.withGa4Deadline(5000, 20000, async () => {
      for (const p of periods) {
        sh.blank();
        sh.note(`${p.from} → ${p.to} (${p.label})`);
        for (const screen of ['r', 'b'] as const) {
          const payload = await this.analytics.screen(screen, p, now, 'small_cells');
          this.marketingExport.writeScreenSheet(ws, p.kind === 'month' ? monthLabels(payload) : payload);
        }
      }
    });
  }
}
