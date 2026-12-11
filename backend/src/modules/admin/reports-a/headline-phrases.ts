/**
 * headline-phrases.ts — §REPORTES-A (API_CONTRACT_REPORTES_A §2): las frases del titular en es y en, una por `ruleId` (con variantes
 * por área donde el contrato las pide). Las variables son las de `HeadlineItem.vars` (`{value}`, `{delta}`, `{prev}`…). La pantalla las
 * renderiza desde `messages/{es,en}.json`; esta tabla es la fuente del servidor (paridad es/en probada, sin `undefined` ni `{`
 * sin resolver) y sirve de referencia exacta del texto. Todo porcentaje sale de `fmtPct` (UN decimal fijo, §2 de `_R`).
 */
import type { HeadlineArea, HeadlineItem } from './headline';

export type Lang = 'es' | 'en';

/** `fmtPct(bps)` = 1 decimal fijo (`12.0 %`, es: `12,0 %`). 1 decimal = 10 bps. */
export function fmtPct(bps: number, lang: Lang): string {
  const tenths = Math.round(Math.abs(bps) / 10);
  const sign = bps < 0 && tenths !== 0 ? '−' : '';
  const int = Math.floor(tenths / 10);
  const dec = tenths % 10;
  return `${sign}${int}${lang === 'es' ? ',' : '.'}${dec} %`;
}

export function fmtMxn(cents: number, lang: Lang): string {
  void lang;
  const abs = Math.abs(cents);
  const pesos = Math.floor(abs / 100);
  const c = String(abs % 100).padStart(2, '0');
  const grouped = String(pesos).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${cents < 0 ? '−' : ''}$${grouped}.${c}`;
}

/** Rótulo del tramo anterior (`compare.*`). */
const PREV_LABEL: Record<Lang, Record<string, string>> = {
  es: { month: 'el mes pasado', quarter: 'el trimestre pasado', semester: 'el semestre pasado', year: 'el año pasado', day: 'el mismo día de la semana pasada', rolling: 'el tramo anterior', span: 'el tramo anterior', week: 'la semana pasada' },
  en: { month: 'last month', quarter: 'last quarter', semester: 'last semester', year: 'last year', day: 'the same day last week', rolling: 'the previous stretch', span: 'the previous stretch', week: 'last week' },
};

type Template = { es: string; en: string };
/** Plantillas por `ruleId`; `area.ruleId` tiene prioridad (variantes por área). */
export const HEADLINE_TEMPLATES: Record<string, Template> = {
  noBase: { es: 'Aún no hay con qué comparar: llevas {value} en {period}.', en: 'Nothing to compare with yet: you have {value} in {period}.' },
  moreButLessMargin: { es: 'Vendes más que {prev}, pero cada peso deja menos.', en: 'You sell more than {prev}, but each peso earns less.' },
  up: { es: 'Vas mejor que {prev}: vendes {delta} más.', en: 'You are ahead of {prev}: sales are {delta} higher.' },
  down: { es: 'Vas atrás de {prev}: vendes {delta} menos.', en: 'You are behind {prev}: sales are {delta} lower.' },
  flat: { es: 'Vas parejo con {prev}.', en: 'You are on par with {prev}.' },
  'compras.up': { es: 'Pagaste {delta} más a vendedores que {prev}.', en: 'You paid sellers {delta} more than {prev}.' },
  'compras.down': { es: 'Pagaste {delta} menos a vendedores que {prev}.', en: 'You paid sellers {delta} less than {prev}.' },
  'compras.flat': { es: 'Pagaste parecido a vendedores que {prev}.', en: 'You paid sellers about the same as {prev}.' },
  'marketing.up': { es: 'Tienes {delta} más visitantes que {prev}.', en: 'You have {delta} more visitors than {prev}.' },
  'marketing.down': { es: 'Tienes {delta} menos visitantes que {prev}.', en: 'You have {delta} fewer visitors than {prev}.' },
  'marketing.flat': { es: 'Tus visitantes van parejos con {prev}.', en: 'Your visitors are on par with {prev}.' },
  perHundred: { es: 'De cada $100 que vendes te quedan {x} {when} de gastos fijos.', en: 'Of every $100 you sell, {x} is left {when} fixed costs.' },
  moreOrders: { es: 'Tienes {delta} más pedidos.', en: 'You have {delta} more orders.' },
  higherTicket: { es: 'Cada pedido deja {delta} más de ticket.', en: 'Each order has a {delta} higher ticket.' },
  topLine: { es: '{line} es {pct} de la venta y deja {m} de margen.', en: '{line} is {pct} of sales and earns {m} margin.' },
  lineDown: { es: '{line} es la línea cuyo resultado más baja ({d}).', en: '{line} is the line whose result drops the most ({d}).' },
  ops: { es: 'Hay {n} por reponer vencidas y {r} reembolsos atorados.', en: 'There are {n} overdue to replenish and {r} stuck refunds.' },
  guidesPay: { es: 'La tarifa de envío retenida paga las guías de compra.', en: 'The retained shipping fee pays for the purchase labels.' },
  guidesCost: { es: 'Las guías de compra cuestan más que la tarifa retenida ({g}).', en: 'Purchase labels cost more than the retained fee ({g}).' },
  stock: { es: 'Tienes {ref} a referencia ({cost} a costo); {n} piezas sin precio.', en: 'You have {ref} at reference ({cost} at cost); {n} pieces without a price.' },
  idle: { es: '{pieces} piezas llevan más de {days} días paradas ({cost}, {share} del inventario).', en: '{pieces} pieces have been idle for more than {days} days ({cost}, {share} of inventory).' },
  stockPieces: { es: '{n} piezas sin precio; {idle} llevan más de {days} días paradas.', en: '{n} pieces without a price; {idle} have been idle for more than {days} days.' },
  opsClear: { es: 'Nada vencido por reponer.', en: 'Nothing overdue to replenish.' },
  opsOverdue: { es: '{n} por reponer vencidas; la más vieja, {days} días.', en: '{n} overdue to replenish; the oldest, {days} days.' },
  funnelDrop: { es: 'Donde más se cae el embudo de la semana: de {from} a {to} ({lost}).', en: 'Where the weekly funnel drops most: from {from} to {to} ({lost}).' },
  partialNote: { es: 'Contra lo que hay, datos desde {since}.', en: 'Against what exists, data since {since}.' },
};

const HOLE = /\{(\w+)\}/g;
export const templateVars = (t: string): string[] => [...new Set([...t.matchAll(HOLE)].map((m) => m[1]))].sort();

/** Renderiza un `HeadlineItem` (para pruebas y para quien necesite el texto del servidor). `null` si el `ruleId` no existe. */
export function renderHeadlineItem(lang: Lang, item: HeadlineItem, area?: HeadlineArea, periodLabel = ''): string | null {
  const tpl = (area ? HEADLINE_TEMPLATES[`${area}.${item.ruleId}`] : undefined) ?? HEADLINE_TEMPLATES[item.ruleId];
  if (!tpl) return null;
  const v = item.vars;
  const num = (k: string) => (typeof v[k] === 'number' ? (v[k] as number) : 0);
  const str = (k: string) => (v[k] === null || v[k] === undefined ? '—' : String(v[k]));
  const pct = (k: string) => (v[k] === null || v[k] === undefined ? '—' : fmtPct(num(k), lang));
  const vars: Record<string, string> = {
    value: v.valueKind === 'count' ? String(num('value')) : fmtMxn(num('value'), lang),
    period: periodLabel,
    prev: PREV_LABEL[lang][str('previousKind')] ?? PREV_LABEL[lang].span,
    delta: fmtPct(Math.abs(num('deltaBps')), lang),
    x: fmtMxn(num('x') * 100, lang),
    when: lang === 'es' ? (v.afterFixed ? 'después' : 'antes') : v.afterFixed ? 'after' : 'before',
    line: str('line'),
    pct: pct('shareBps'),
    m: pct('marginBps'),
    d: fmtMxn(num('deltaCents'), lang),
    n: String(item.ruleId === 'opsOverdue' ? num('n') : num('toReplaceOverdue')),
    r: String(num('stuckRefunds')),
    g: fmtMxn(num('guideMarginCents'), lang),
    ref: fmtMxn(num('atReferenceCents'), lang),
    cost: fmtMxn(num('atCostCents') || num('costCents'), lang),
    pieces: String(num('pieces')),
    days: item.ruleId === 'idle' ? String(num('idleDays')) : str('days'),
    share: pct('shareBps'),
    from: str('fromStep'),
    to: str('toStep'),
    lost: fmtPct(num('lostBps'), lang),
    since: str('since'),
  };
  if (item.ruleId === 'stock') vars.n = String(num('pendingPriceCount'));
  if (item.ruleId === 'stockPieces') {
    vars.n = String(num('pendingPriceCount'));
    vars.idle = String(num('idlePieces'));
    vars.days = String(num('idleDays'));
  }
  if (item.ruleId === 'moreOrders' || item.ruleId === 'higherTicket') vars.delta = fmtPct(num('deltaBps'), lang);
  return tpl[lang].replace(HOLE, (_m, k: string) => vars[k] ?? `{${k}}`);
}
