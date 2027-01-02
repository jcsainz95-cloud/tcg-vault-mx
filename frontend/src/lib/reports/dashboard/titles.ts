/**
 * §REPORTES-TABLERO §4 — el SERVIDOR elige la conclusión (`ruleId` + `vars`); aquí solo se escriben sus valores para la
 * frase completa de `es`/`en` (`admin.dash.title.<ruleId>`, con ICU). ⛔ Ninguna regla de título se decide en el navegador.
 */
import type { AppLocale } from '@/i18n/routing';
import { changeFromBps, dayMonth, fmtValue, monthName, moneyShort, moneyWhole, pct, type Unit } from './format';
import type {
  BridgeTitle,
  BuyTitle,
  ChartTitle,
  CustomersTitle,
  InventoryLeadTitle,
  LeadTitle,
  MarketingLeadTitle,
  OpsTitle,
  OrdersBridgeTitle,
  ProductsTitle,
  ShipTitle,
  SubTitle,
  WaterfallTitle,
} from '@/types/reports-dashboard';

export type AnyTitle = LeadTitle | SubTitle | ChartTitle | BridgeTitle | OrdersBridgeTitle | WaterfallTitle | ProductsTitle | CustomersTitle | BuyTitle | InventoryLeadTitle | OpsTitle | ShipTitle | MarketingLeadTitle;

export type Args = Record<string, string | number>;

export interface TitleCtx {
  locale: AppLocale;
  /** Nombre de la métrica (`admin.dash.metric.*`). */
  metric: (id: string) => string;
  /** Nombre de línea, «Otras» o «Sin colección». */
  line: (key: string) => string;
  /** Filtros activos ya escritos («Sellado, Pitch Black»); vacío sin filtros. */
  scope?: string;
}

const periodName = (from: string, grain: string, l: AppLocale) => {
  if (grain === 'month') return monthName(from, l);
  return dayMonth(from, l);
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** «1 decimal sin .0» para «veces». */
const ratioText = (r: number) => `×${Math.round(r * 10) / 10}`;

export function titleArgs(title: AnyTitle, ctx: TitleCtx): Args {
  const l = ctx.locale;
  const v = title.vars as Record<string, unknown>;
  const a: Args = {};
  const scope = ctx.scope ?? '';
  a.scoped = scope ? 'yes' : 'no';
  a.scope = scope;
  for (const [k, val] of Object.entries(v)) {
    if (typeof val === 'string' || typeof val === 'number') a[k] = val;
    // Conteos escritos como en México (el ICU de `es` usaría punto de millar).
    if (typeof val === 'number') a[`${k}Text`] = new Intl.NumberFormat(l === 'en' ? 'en-US' : 'es-MX').format(val);
    else if (val === null || val === undefined) a[k] = 'none';
  }

  if (title.ruleId.startsWith('chart.')) {
    const c = title as ChartTitle;
    const vars = c.vars as Record<string, unknown>;
    const grain = String(vars.grain);
    a.metric = ctx.metric(String(vars.metric));
    const unit = vars.unit as Unit | undefined;
    // Las razones «por cada $100» viajan en centavos.
    const u: Unit = String(vars.metric) === 'replenishPer100' ? 'per100' : (unit ?? 'count');
    const value = (x: unknown) => fmtValue(x as number, u, l);
    if ('value' in vars) a.value = value(vars.value);
    if ('from' in vars) a.period = periodName(String(vars.from), grain, l);
    // Un mes recortado por el periodo («7 días» a caballo de dos meses) no es «diciembre»: se dice desde qué día.
    const day = grain === 'month' && 'from' in vars ? Number(String(vars.from).substring(8, 10)) : 1;
    a.partial = day > 1 ? 'yes' : 'no';
    a.fromDay = day;
    if ('bestFrom' in vars) {
      a.best = periodName(String(vars.bestFrom), grain, l);
      a.Best = cap(String(a.best));
      a.bestValue = value(vars.bestValue);
    }
    if ('worstFrom' in vars) {
      a.worst = periodName(String(vars.worstFrom), grain, l);
      a.Worst = cap(String(a.worst));
      a.worstValue = value(vars.worstValue);
    }
    return a;
  }

  const money = (k: string) => (typeof v[k] === 'number' ? moneyShort(v[k] as number, l) : 'none');
  const whole = (k: string) => (typeof v[k] === 'number' ? moneyWhole(v[k] as number, l) : 'none');
  switch (title.ruleId) {
    case 'lead.noBase':
    case 'lead.same':
      a.amount = money('cents');
      break;
    case 'lead.more':
    case 'lead.less': {
      a.amount = money('cents');
      const bps = v.deltaBps as number | null;
      const ratio = v.ratio as number | undefined;
      a.size = ratio !== undefined ? 'ratio' : bps === null ? 'money' : 'pct';
      a.delta = ratio !== undefined ? ratioText(ratio) : bps === null ? moneyShort(v.deltaCents as number, l) : `${Math.round(bps / 100)}%`;
      break;
    }
    case 'sub.noBase':
    case 'sub.up':
    case 'sub.down':
    case 'sub.flat':
      a.profit = money('grossProfitCents');
      a.delta = whole('deltaCents');
      a.margin = typeof v.margin === 'string' ? v.margin : 'none';
      a.marginText = typeof v.marginBps === 'number' ? pct(v.marginBps, l) : 'none';
      a.hasMargin = typeof v.marginBps === 'number' ? 'yes' : 'no';
      a.points = typeof v.marginDiffBps === 'number' ? new Intl.NumberFormat(l === 'en' ? 'en-US' : 'es-MX', { maximumFractionDigits: 1 }).format(v.marginDiffBps / 100) : 'none';
      a.min = typeof v.minMarginBps === 'number' ? pct(v.minMarginBps, l) : 'none';
      break;
    case 'bridge.flat':
      a.total = money('totalCents');
      break;
    case 'bridge.partOf':
    case 'bridge.drives': {
      a.name = (v.label as string | null) ?? ctx.line(String(v.key));
      a.share = typeof v.shareBps === 'number' ? `${Math.round((v.shareBps as number) / 100)}%` : 'none';
      break;
    }
    case 'ordersBridge.byOrders':
    case 'ordersBridge.byTicket':
      a.orders = money('ordersCents');
      a.ticket = money('ticketCents');
      break;
    case 'waterfall.keeps':
    case 'waterfall.loses':
      a.per100 = moneyWhole(Math.abs(v.perHundredCents as number), l);
      break;
    case 'products.top':
      a.amount = money('netSalesCents');
      break;
    case 'customers.returning':
      a.per100 = Math.round((v.returningBps as number) / 100);
      break;
    case 'buy.over':
    case 'buy.under':
    case 'buy.equal':
      a.per100 = moneyWhole(v.perHundredCents as number, l);
      break;
    case 'inv.noBase':
    case 'inv.same':
    case 'inv.more':
    case 'inv.less': {
      const cents = v.unit === 'cents';
      a.value = cents ? moneyShort(v.value as number, l) : new Intl.NumberFormat(l === 'en' ? 'en-US' : 'es-MX').format(v.value as number);
      a.one = v.value === 1 ? 'yes' : 'no';
      const bps = v.deltaBps as number | null | undefined;
      a.delta = typeof bps === 'number' ? (changeFromBps(Math.abs(bps), l)?.text.replace('+', '') ?? '') : cents ? moneyShort((v.delta as number) ?? 0, l) : String(v.delta ?? '');
      break;
    }
    case 'ship.pays':
    case 'ship.costs':
      a.amount = money('cents');
      break;
    case 'mkt.same':
    case 'mkt.more':
    case 'mkt.less': {
      const bps = v.deltaBps as number | null;
      a.size = bps === null ? 'count' : bps >= 90_000 ? 'ratio' : 'pct';
      a.delta = bps === null ? String(v.delta) : bps >= 90_000 ? ratioText(bps / 10_000 + 1) : `${Math.round(Math.abs(bps) / 100)}%`;
      break;
    }
  }
  return a;
}
