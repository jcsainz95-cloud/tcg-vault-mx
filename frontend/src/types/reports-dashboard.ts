/**
 * dashboard.types.ts — §REPORTES-TABLERO (docs/API_CONTRACT_REPORTES_TABLERO{,_2}.md). FUENTE DE VERDAD de las respuestas:
 * el front lo copia tal cual. Sin imports a propósito.
 *
 * Unidades: `*Cents` = centavos MXN enteros; `*Bps` = puntos base enteros (12.5 % = 1250); conteos = enteros.
 * `null` = no disponible / no aplica (nunca se sustituye por 0). Operador (`vault_operator`): todo `*Cents` en `null`.
 * Días `YYYY-MM-DD` y meses `YYYY-MM` civiles de México.
 */

export type Ymd = string;
export type Ym = string;
export type DashLine = 'sealed' | 'raw' | 'graded' | 'accessory' | 'unassigned';
export type DashLineFilter = DashLine | 'all';
export type DashGroupBy = 'day' | 'week' | 'month';
export type DashCompare = 'prev' | 'year';
export type DashBasis = 'complete' | 'partial' | 'none';
export type DashOrigin = 'instagram_organic' | 'instagram_paid' | 'google' | 'ai' | 'direct_other';

// ── GET /admin/reports/months (staff) ──
export interface MonthsResponse {
  firstDataDay: Ymd | null;
  /** Del primer mes con datos al actual (máx. 60), en orden; `[]` sin datos. */
  months: { month: Ym; netSalesCents: number | null; orders: number }[];
}

// ── Marco común ──
export interface DashPeriod {
  from: Ymd;
  to: Ymd;
  days: number;
  /** `to` es hoy (periodo «a la fecha»). */
  toDate: boolean;
  groupBy: DashGroupBy;
}
export interface DashCompareInfo {
  mode: DashCompare;
  from: Ymd;
  to: Ymd;
  clamped: boolean;
  basis: DashBasis;
  /** Solo con `basis:'partial'`. */
  dataSince: Ymd | null;
}
/** Con `compare.basis:'none'`: `previousCents`, `deltaCents`, `deltaBps` = `null`. */
export interface MoneyDelta {
  cents: number | null;
  previousCents: number | null;
  deltaCents: number | null;
  deltaBps: number | null;
}
export interface CountDelta {
  value: number | null;
  previousValue: number | null;
  deltaValue: number | null;
  deltaBps: number | null;
}
export interface BpsDelta {
  value: number | null;
  previous: number | null;
  diffBps: number | null;
}
/** Variación de un cubo o de una fila de matriz. Métricas en bps traen `diffBps`; las demás `deltaBps`. */
export interface ChangeValue {
  previous: number | null;
  deltaBps?: number | null;
  diffBps?: number | null;
}
export interface DashBucket<M extends string> {
  from: Ymd;
  to: Ymd;
  /** Cubo en curso (contiene hoy y no ha terminado). */
  inProgress: boolean;
  /** Entero antes del primer dato: todos los `values` en `null`. */
  beforeData: boolean;
  values: Record<M, number | null>;
  change: Record<M, ChangeValue>;
  basis: DashBasis;
}
export interface MatrixRow<K extends string = string> {
  key: K;
  /** Alineado con `matrix.months`. */
  values: (number | null)[];
  /** Periodo elegido contra su comparación (no depende de las columnas). */
  change: ChangeValue;
}
export interface DashMatrix<K extends string = string> {
  /** Hasta 12 meses que terminan en el mes de `to`, desde el primer mes con datos. */
  months: Ym[];
  rows: MatrixRow<K>[];
}

// ── Títulos (`ruleId` + `vars`) ──
export type Grain = DashGroupBy;
export type Direction = 'up' | 'down';
export type Flag = 'yes' | 'no';
/** Unidad de los valores de un título de gráfica: cómo formatearlos. `hours` y `months` traen 1 decimal. */
export type Unit = 'cents' | 'count' | 'bps' | 'hours' | 'months';

/** Frase principal de Resumen/Finanzas/Ventas (sobre ventas netas). */
export type LeadTitle =
  | { ruleId: 'lead.empty'; vars: Record<string, never> }
  | { ruleId: 'lead.noBase'; vars: { cents: number; orders: number } }
  | { ruleId: 'lead.same'; vars: { cents: number; orders: number; compare: DashCompare; partial: Flag } }
  | {
      ruleId: 'lead.more' | 'lead.less';
      /** `deltaCents`/`deltaBps` en valor absoluto. `ratio` (veces, 1 decimal) solo si la variación ≥ 900 %. */
      vars: { cents: number; orders: number; deltaCents: number; deltaBps: number | null; compare: DashCompare; partial: Flag; ratio?: number };
    };

/** Subtítulo: ganancia (ruleId) + margen (`margin`) + aviso de margen bajo (`belowMin`). */
export type SubTitle =
  | { ruleId: 'sub.empty'; vars: Record<string, never> }
  | { ruleId: 'sub.noBase'; vars: { grossProfitCents: number; marginBps: number | null; belowMin: Flag; minMarginBps: number } }
  | {
      ruleId: 'sub.up' | 'sub.down' | 'sub.flat';
      /** `deltaCents`/`deltaBps`/`marginDiffBps` en valor absoluto. `margin:'none'` = sin margen comparable. */
      vars: {
        grossProfitCents: number;
        deltaCents: number;
        deltaBps: number | null;
        marginBps: number | null;
        margin: 'held' | 'up' | 'down' | 'none';
        marginDiffBps: number | null;
        belowMin: Flag;
        minMarginBps: number;
      };
    };

export type ChartTitle =
  | { ruleId: 'chart.empty'; vars: { metric: string; grain: Grain } }
  | { ruleId: 'chart.single' | 'chart.onlyClosed'; vars: { metric: string; grain: Grain; unit: Unit; from: Ymd; to: Ymd; value: number } }
  | { ruleId: 'chart.flat'; vars: { metric: string; grain: Grain; unit: Unit; value: number } }
  /** `leastBad`: el mejor es negativo. `peak`: métrica neutra (el mayor). */
  | { ruleId: 'chart.leastBad' | 'chart.peak'; vars: { metric: string; grain: Grain; unit: Unit; bestFrom: Ymd; bestTo: Ymd; bestValue: number } }
  | {
      ruleId: 'chart.bestWorst';
      vars: {
        metric: string; grain: Grain; unit: Unit; lowerIsBetter: Flag;
        bestFrom: Ymd; bestTo: Ymd; bestValue: number;
        worstFrom: Ymd; worstTo: Ymd; worstValue: number;
      };
    };

export type BridgeTitle =
  | { ruleId: 'bridge.noBase'; vars: Record<string, never> }
  | { ruleId: 'bridge.flat'; vars: { totalCents: number } }
  /**
   * `key` = línea (`DashLine`), `setId`, `'others'` o `'none'`; `label` = nombre de la colección o `null` (traducir `key`).
   * `stepCents`/`totalCents` en valor absoluto. `shareBps` solo en `partOf` (en `drives` es `null`).
   */
  | { ruleId: 'bridge.partOf' | 'bridge.drives'; vars: { direction: Direction; key: string; label: string | null; stepCents: number; totalCents: number; shareBps: number | null } };

export type OrdersBridgeTitle =
  | { ruleId: 'ordersBridge.noBase' | 'ordersBridge.flat'; vars: Record<string, never> }
  /** `ordersCents`/`ticketCents` CON signo; `direction` = signo del efecto que manda. */
  | { ruleId: 'ordersBridge.byOrders' | 'ordersBridge.byTicket'; vars: { direction: Direction; ordersCents: number; ticketCents: number } };

export type WaterfallTitle =
  | { ruleId: 'waterfall.empty'; vars: Record<string, never> }
  /** «De cada $100 te quedan $N»: `perHundredCents` = N en centavos. `beforeFixed:'yes'` = con filtro (antes de gastos fijos). */
  | { ruleId: 'waterfall.keeps'; vars: { perHundredCents: number; resultCents: number; beforeFixed: Flag } }
  | { ruleId: 'waterfall.loses'; vars: { perHundredCents: number; resultCents: number; beforeFixed: Flag } };

export type ProductsTitle =
  | { ruleId: 'products.empty'; vars: Record<string, never> }
  | { ruleId: 'products.top'; vars: { name: string; line: DashLine; pieces: number; netSalesCents: number } };

export type CustomersTitle =
  | { ruleId: 'customers.empty'; vars: Record<string, never> }
  | { ruleId: 'customers.returning'; vars: { returningBps: number; returningOrders: number; orders: number } };

// ── GET /admin/reports/finance/dashboard (super_admin) ──
/** `contribution` = «antes de gastos fijos» (la que se dibuja con filtro, cuando `result` viene en `null`). */
export type FinanceMetric = 'netSales' | 'grossProfit' | 'marginBps' | 'result' | 'contribution' | 'orders' | 'avgTicket' | 'pieces';
export type FinanceMatrixKey =
  | 'netSales' | 'grossProfit' | 'marginBps' | 'result' | 'contribution' | 'orders' | 'avgTicket' | 'purchasesPaid'
  | 'cogs' | 'paymentFee' | 'shipping' | 'fixedCosts' | 'resultBps';
/** Costos (`cogs`, `paymentFee`, `fixedCosts`) positivos; `shipping` con signo (+ = ganó). Igual que `finance/pnl`. */
export interface DashPnlColumn {
  grossSalesCents: number;
  discountsCents: number;
  refundsCents: number;
  netSalesCents: number;
  cogsCents: number;
  grossProfitCents: number;
  marginBps: number | null;
  sellingCosts: { paymentFeeCents: number; shippingResultCents: number };
  contributionCents: number;
  /** `null` con filtro de línea o colección. */
  fixedCostsCents: number | null;
  resultCents: number | null;
}
export interface FinanceDashboardResponse {
  period: DashPeriod;
  compare: DashCompareInfo;
  filters: { line: DashLineFilter; setId: string | null; setName: string | null };
  firstDataDay: Ymd | null;
  figures: {
    netSalesCents: MoneyDelta;
    grossProfitCents: MoneyDelta;
    /** `null` con filtro (mostrar `contributionCents`, «antes de gastos fijos»). */
    resultCents: MoneyDelta | null;
    contributionCents: MoneyDelta;
    orders: CountDelta;
    /** `cents: null` sin pedidos. */
    avgTicketCents: MoneyDelta;
    pieces: CountDelta;
    marginBps: BpsDelta;
  };
  ticketBasis: 'order' | 'selection';
  /** Mismo bloque que `finance/pnl`; `applied:false` con filtro. */
  fixedCosts: {
    configured: number;
    missingCount: number;
    concepts: number;
    labelKey: string;
    label: string;
    applied: boolean;
  };
  total: DashPnlColumn;
  buckets: DashBucket<FinanceMetric>[];
  salesBridge: { key: string; label: string | null; cents: number }[];
  ordersBridge: { key: 'orders' | 'ticket'; cents: number }[] | null;
  /** Totales (`netSales`, `result`|`contribution`): `startCents` 0. Pasos: `cents` con signo, de `startCents` a `endCents`. */
  waterfall: { key: 'netSales' | 'cogs' | 'paymentFee' | 'shipping' | 'fixedCosts' | 'result' | 'contribution'; cents: number; startCents: number; endCents: number }[];
  byLine: {
    line: DashLine;
    netSalesCents: number;
    grossProfitCents: number;
    marginBps: number | null;
    previous: { netSalesCents: number | null; grossProfitCents: number | null; marginBps: number | null };
    /** Ventas netas por cubo (alineado con `buckets`; `null` = antes del primer dato). */
    series: (number | null)[];
    /** Variación por fila (fórmula de `deltaBps`; `null` si el anterior es 0/`null` o `basis: 'none'`): ventas netas. */
    changeBps: number | null;
    grossProfitChangeBps: number | null;
    /** Margen actual − anterior, en puntos base; `null` si falta alguno. */
    marginDiffBps: number | null;
  }[];
  collections: {
    points: { setId: string; name: string; netSalesCents: number; marginBps: number | null; pieces: number }[];
    avgNetSalesCents: number | null;
    avgMarginBps: number | null;
  };
  products: { key: string; name: string; setName: string | null; line: DashLine; pieces: number; netSalesCents: number; previousNetSalesCents: number | null; changeBps: number | null }[];
  /** 56 celdas: `weekday` 1..7 (1 = lunes), `block` 0..7 (bloques de 3 h: 0 = 00–03). */
  hours: { weekday: number; block: number; orders: number }[];
  customers: { returningOrders: number; newOrders: number; previousReturningOrders: number | null; previousNewOrders: number | null; returningBps: number | null; returningChangeBps: number | null; newChangeBps: number | null };
  purchasesPaidCents: MoneyDelta;
  matrix: {
    months: Ym[];
    rows: MatrixRow<FinanceMatrixKey>[];
    /** `values` = ventas netas. `setId:null` y `name:null` = «Otras» (incluye sin colección). Σ filas = ventas netas del mes. */
    setRows: { setId: string | null; name: string | null; values: (number | null)[]; change: ChangeValue }[];
  };
  titles: {
    lead: LeadTitle;
    sub: SubTitle;
    chart: Record<FinanceMetric, ChartTitle>;
    bridge: BridgeTitle;
    ordersBridge: OrdersBridgeTitle;
    waterfall: WaterfallTitle;
    products: ProductsTitle;
    customers: CustomersTitle;
  };
  costMissingCount: number;
  stripeFeeEstimatedOrders: number;
  allocationMismatchOrders: number;
}

// ── GET /admin/reports/purchases/dashboard (super_admin) ──
export type PurchasesMetric = 'paid' | 'paidCredit' | 'pieces' | 'replenishPer100';
export type BuyTitle =
  | { ruleId: 'buy.empty'; vars: Record<string, never> }
  /** «Por cada $100 de costo vendido entraron $N»: `perHundredCents` = N en centavos. */
  | { ruleId: 'buy.over' | 'buy.under' | 'buy.equal'; vars: { perHundredCents: number } };
export interface PurchasesDashboardResponse {
  period: DashPeriod;
  compare: DashCompareInfo;
  filters: { line: DashLineFilter; setId: string | null; setName: string | null };
  firstDataDay: Ymd | null;
  figures: {
    paidCents: MoneyDelta;
    paidCreditCents: MoneyDelta;
    pieces: CountDelta;
    /** Centavos por cada $100 (10000 = repuso lo vendido); `cents: null` sin venta. */
    replenishPer100Cents: MoneyDelta;
  };
  buckets: DashBucket<PurchasesMetric>[];
  /** Solo líneas con algo (periodo o comparación). `series` = pagado en efectivo por cubo. */
  byLine: { line: DashLine; paidCents: number; previousPaidCents: number | null; series: (number | null)[]; changeBps: number | null }[];
  matrix: DashMatrix<DashLine | 'total'>;
  titles: { lead: BuyTitle; chart: Record<PurchasesMetric, ChartTitle> };
  costMissingCount: number;
}

// ── GET /admin/reports/inventory/dashboard (staff) ──
/** Fila de `reports/demand-gaps` (mismos nombres de campo). */
export interface DashDemandRow {
  key: string;
  kind: 'card' | 'term' | 'pokemon';
  cardId: string | null;
  cardName: string;
  setName: string | null;
  finish: string | null;
  imageSmallUrl: string | null;
  signals: { kind: 'wishlist' | 'search'; count: number; unit: 'clientes' | 'personas'; windowDays: number | null; days?: number }[];
  score: number;
  lowSignal: boolean;
}
export type InventoryMetric = 'cost' | 'pieces' | 'stalePieces' | 'monthsOfInventory';
export type InventoryLeadTitle =
  | { ruleId: 'inv.empty'; vars: Record<string, never> }
  /** `unit` = `cents` (dueño) o `count` (operador, piezas). */
  | { ruleId: 'inv.noBase'; vars: { unit: 'cents' | 'count'; value: number } }
  | { ruleId: 'inv.same' | 'inv.more' | 'inv.less'; vars: { unit: 'cents' | 'count'; value: number; delta: number; deltaBps: number | null; compare: DashCompare; partial: Flag } };
export interface InventoryDashboardResponse {
  period: DashPeriod;
  compare: DashCompareInfo;
  filters: { line: DashLineFilter; setId: string | null; setName: string | null };
  firstDataDay: Ymd | null;
  idleDays: number;
  figures: {
    /** `null` para operador. Valor al FIN del periodo (si `to` = hoy, foto viva = `inventory-value`). */
    costCents: MoneyDelta | null;
    pieces: CountDelta;
    stalePieces: CountDelta;
    staleCostCents: MoneyDelta | null;
    /** Porcentaje de piezas paradas. */
    staleBps: BpsDelta;
    /** 1 decimal; `null` para operador. `value: null` sin ventas. */
    monthsOfInventory: { value: number | null; previous: number | null; diff: number | null } | null;
    /** Solo hoy (sin serie ni variación). `null` para operador. */
    saleValueCents: number | null;
    /** Σ (referencia − costo) SOLO de piezas con precio; `null` si ninguna lo tiene (y para operador). */
    potentialProfitCents: number | null;
    /** Piezas de hoy (con los filtros) sin precio de venta, fuera de la ganancia; también para operador. */
    pendingPriceCount: number;
  };
  /** `true` si hay menos de 90 días de datos antes de `to` («pocos datos»). */
  fewData: boolean;
  /** `cost` y `monthsOfInventory` en `null` para operador. Un cubo de un mes «no disponible» trae todo `null`. */
  buckets: DashBucket<InventoryMetric>[];
  byLine: {
    line: DashLine;
    costCents: number | null;
    previousCostCents: number | null;
    pieces: number;
    previousPieces: number | null;
    stalePieces: number;
    monthsOfInventory: number | null;
    costSeries: (number | null)[];
    pieceSeries: (number | null)[];
    /** Variación del costo (`null` para operador) y de las piezas; `null` sin anterior. */
    costChangeBps: number | null;
    piecesChangeBps: number | null;
  }[];
  /** Antigüedad de HOY (`_RA` §6.2, respeta filtros). `valueCents: null` para operador. */
  aging: { buckets: { key: '0-30' | '31-60' | '61-90' | '91-180' | '181+'; pieces: number; costCents: number | null; valueCents: number | null }[] };
  /** Accesorios en existencia hoy (fuera del valor). */
  accessoryUnits: number;
  excluded: ['accessory'];
  /** Primeras filas de `reports/demand-gaps`; `null` para operador. */
  demand: DashDemandRow[] | null;
  /** Filas por línea + `total`: a costo (dueño) o en piezas (operador) — ver `matrixUnit`. */
  matrix: DashMatrix<DashLine | 'total'>;
  matrixUnit: 'cents' | 'count';
  titles: { lead: InventoryLeadTitle; chart: Record<InventoryMetric, ChartTitle | null> };
  unexplainedPieces: number;
  /** Meses (`YYYY-MM`) «no disponible» por no cuadrar más del 1 %. */
  unavailableMonths: Ym[];
  costMissingCount: number;
}

// ── GET /admin/reports/operations/dashboard (staff) ──
export type OperationsMetric = 'shipmentsIn' | 'shipmentsOut' | 'hoursToShip' | 'shippingResult';
export type OpsTitle =
  | { ruleId: 'ops.empty'; vars: Record<string, never> }
  /** `backlog`: entraron más de los que salieron (`diff` = entran − salen > 0). */
  | { ruleId: 'ops.backlog' | 'ops.allOut'; vars: { shipmentsIn: number; shipmentsOut: number; diff: number } };
export type ShipTitle =
  /** `cents` en valor absoluto. */
  { ruleId: 'ship.pays' | 'ship.costs'; vars: { cents: number } };
export interface OperationsDashboardResponse {
  period: DashPeriod;
  compare: DashCompareInfo;
  firstDataDay: Ymd | null;
  figures: {
    shipmentsIn: CountDelta;
    shipmentsOut: CountDelta;
    /** Horas con 1 decimal; `value: null` sin envíos. */
    hoursToShip: { value: number | null; previous: number | null; diff: number | null; deltaBps: number | null };
    /** `null` para operador. */
    shippingResultCents: MoneyDelta | null;
  };
  /** `shippingResult` en `null` para operador. */
  buckets: DashBucket<OperationsMetric>[];
  matrix: DashMatrix<OperationsMetric>;
  titles: { lead: OpsTitle; sub: ShipTitle | null; chart: Record<OperationsMetric, ChartTitle | null> };
}

// ── GET /admin/reports/marketing/dashboard (super_admin) ──
export type MarketingMetric = 'visits' | 'conversion' | 'paidOrders';
export type FunnelStep = 'sessions' | 'view_item' | 'add_to_cart' | 'begin_checkout' | 'purchase';
export type MarketingLeadTitle =
  | { ruleId: 'mkt.unmeasured'; vars: Record<string, never> }
  | { ruleId: 'mkt.empty'; vars: Record<string, never> }
  | { ruleId: 'mkt.noBase'; vars: { visits: number } }
  | { ruleId: 'mkt.same' | 'mkt.more' | 'mkt.less'; vars: { visits: number; delta: number; deltaBps: number | null; compare: DashCompare; partial: Flag } };
export interface MarketingDashboardResponse {
  period: DashPeriod;
  compare: DashCompareInfo;
  filters: { origin: DashOrigin | 'all' };
  firstDataDay: Ymd | null;
  /** `false` = GA4 apagado, caído, lento o fuera de huso: lo de GA4 en `null` («sin datos de visitas»). */
  measured: boolean;
  /** Primer día de GA4 con sesiones dentro de lo consultado. */
  measuredSince: Ymd | null;
  /** Desde este día las cifras de GA4 están «aún procesando». */
  processingFrom: Ymd;
  figures: {
    visits: CountDelta;
    /** «Compran de cada 100» = compras GA4 ÷ sesiones, en bps. `null` con `origin`. */
    conversionBps: BpsDelta;
    /** Pedidos pagados de la base (respeta `origin`, solo con consentimiento cuando hay origen). */
    paidOrders: CountDelta;
  };
  buckets: DashBucket<MarketingMetric>[];
  /** Embudo TOTAL (no respeta `origin`). */
  funnel: { step: FunnelStep; count: number | null; previous: number | null; changeBps: number | null; /** Paso ÷ el anterior; `null` en el primero o si el anterior es 0. */ passBps: number | null }[];
  /** `paidOrders`: BD, solo quien aceptó la analítica. */
  byOrigin: { origin: DashOrigin; visits: number | null; previousVisits: number | null; paidOrders: number; previousPaidOrders: number | null; series: (number | null)[]; changeBps: number | null; paidOrdersChangeBps: number | null }[];
  matrix: DashMatrix<MarketingMetric>;
  titles: { lead: MarketingLeadTitle; chart: Record<MarketingMetric, ChartTitle> };
}

// ── GET /admin/reports/export.xlsx ──
export type ExportReport = 'summary' | 'finance' | 'sales' | 'purchases' | 'inventory' | 'operations' | 'marketing' | 'all';
export interface ExportQuery {
  report: ExportReport;
  from: Ymd;
  to: Ymd;
  /** Defecto como en pantalla. Topes: day ≤ 366 d, week ≤ 742 d, month ≤ 120 cubos. */
  groupBy?: DashGroupBy;
  compare?: DashCompare;
  line?: DashLineFilter;
  setId?: string;
  origin?: DashOrigin;
  locale?: 'es' | 'en';
}
