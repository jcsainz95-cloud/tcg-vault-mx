import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { screen, within } from '@testing-library/react';
import { renderWithIntl } from '@/test/render';
import es from '../../../messages/es.json';
import en from '../../../messages/en.json';
import { ReportHeadline } from './ReportHeadline';
import { KeyFigure, FigureLabel } from './KeyFigure';
import { HBars, PairedBars, GoalBar } from './charts/Bars';
import { Columns, Waterfall } from './charts/Columns';
import { LineCompare } from './charts/LineCompare';
import { TableFold } from './QuestionSection';
import type { HeadlineDTO, FigureLabelKey } from '@/types/reports-a';
import { stripComments } from '@/test/strip-comments';

const base = { period: { from: '2026-12-01', to: '2026-12-10' }, previousPeriod: { from: '2026-11-01', to: '2026-11-10' }, basis: 'complete', figures: {}, goal: null } as const;
type Case = { ruleId: string; area?: HeadlineDTO['area']; vars: Record<string, string | number | boolean | null>; es: string; en: string };
const cmp = (extra: Record<string, string | number | boolean | null> = {}) => ({ value: 20_400_000, valueKind: 'cents', deltaBps: 1250, previousKind: 'month', clamped: false, toDate: false, ...extra });
/** Una respuesta de servidor (forma de `API_CONTRACT_REPORTES_A` §2.1) por cada `ruleId` y variante por área; la frase esperada, en es y en. */
const CASES: Case[] = [
  { ruleId: 'noBase', vars: { value: 20_400_000, valueKind: 'cents', periodKind: 'month' }, es: 'llevas MX$204,000.00 en 1–10 dic', en: 'you have MX$204,000.00 in Dec 1–10' },
  { ruleId: 'moreButLessMargin', vars: cmp(), es: 'Vendes más que el mes pasado, pero cada peso deja menos.', en: 'You sell more than last month, but each peso earns less.' },
  { ruleId: 'up', vars: cmp(), es: 'Vas mejor que el mes pasado: vendes 12.5 % más.', en: 'You are ahead of last month: sales are 12.5 % higher.' },
  { ruleId: 'down', vars: cmp({ deltaBps: -700 }), es: 'vendes 7.0 % menos', en: 'sales are 7.0 % lower' },
  { ruleId: 'flat', vars: cmp({ deltaBps: 10, toDate: true }), es: 'Vas parejo con el mismo tramo del mes pasado.', en: 'You are on par with the same stretch of last month.' },
  { ruleId: 'up', area: 'compras', vars: cmp(), es: 'Pagaste 12.5 % más a vendedores que el mes pasado.', en: 'You paid sellers 12.5 % more than last month.' },
  { ruleId: 'down', area: 'compras', vars: cmp({ deltaBps: -900 }), es: 'Pagaste 9.0 % menos', en: 'paid sellers 9.0 % less' },
  { ruleId: 'flat', area: 'compras', vars: cmp({ deltaBps: 0 }), es: 'Pagaste parecido', en: 'about the same' },
  { ruleId: 'up', area: 'marketing', vars: cmp({ value: 320, valueKind: 'count', previousKind: 'week' }), es: 'Tienes 12.5 % más visitantes que la semana pasada.', en: 'You have 12.5 % more visitors than last week.' },
  { ruleId: 'down', area: 'marketing', vars: cmp({ deltaBps: -300, previousKind: 'week' }), es: '3.0 % menos visitantes', en: '3.0 % fewer visitors' },
  { ruleId: 'flat', area: 'marketing', vars: cmp({ previousKind: 'span' }), es: 'Tus visitantes van parejos con 1–10 nov', en: 'Your visitors are on par with Nov 1–10' },
  { ruleId: 'perHundred', vars: { x: 22, afterFixed: false }, es: 'te quedan $22 antes de gastos fijos', en: '$22 is left before fixed costs' },
  { ruleId: 'perHundred', vars: { x: -9, afterFixed: true }, es: 'pierdes $9 después de gastos fijos', en: 'you lose $9 after fixed costs' },
  { ruleId: 'perHundred', vars: { x: -9, afterFixed: false }, es: 'pierdes $9 antes de gastos fijos', en: 'you lose $9 before fixed costs' },
  { ruleId: 'restock', vars: { toRestockCount: 1 }, es: 'Por reponer: 1 unidad.', en: 'To restock: 1 unit.' },
  { ruleId: 'perHundred', vars: { x: 18, afterFixed: true }, es: 'te quedan $18 después de gastos fijos', en: '$18 is left after fixed costs' },
  { ruleId: 'moreOrders', vars: { deltaBps: 800 }, es: 'Tienes 8.0 % más pedidos.', en: 'You have 8.0 % more orders.' },
  { ruleId: 'higherTicket', vars: { deltaBps: 450 }, es: '4.5 % más de ticket', en: '4.5 % higher ticket' },
  { ruleId: 'topLine', vars: { line: 'sealed', shareBps: 4400, marginBps: 1700, lowLine: null, lowMarginBps: null }, es: 'El sellado es 44.0 % de la venta y deja 17.0 % de margen.', en: 'Sealed is 44.0 % of sales and earns 17.0 % margin.' },
  { ruleId: 'topLine', vars: { line: 'sealed', shareBps: 4400, marginBps: 1700, lowLine: 'raw', lowMarginBps: 600 }, es: 'la de menor margen son las cartas sueltas con 6.0 %', en: 'the lowest-margin line is single cards at 6.0 %' },
  { ruleId: 'topLine', vars: { line: 'raw', shareBps: 3000, marginBps: 900, lowLine: null, lowMarginBps: null }, es: 'Las cartas sueltas son 30.0 % de la venta y dejan 9.0 % de margen.', en: 'Single cards are 30.0 % of sales and earn 9.0 % margin.' },
  { ruleId: 'topLine', vars: { line: 'accessory', shareBps: 1000, marginBps: 900, lowLine: null, lowMarginBps: null }, es: 'Los accesorios son 10.0 % de la venta y dejan', en: 'Accessories are 10.0 % of sales and earn' },
  { ruleId: 'lineDown', vars: { line: 'raw', deltaCents: -250_000 }, es: 'En las cartas sueltas, el resultado es el que más baja (MX$2,500.00)', en: 'In single cards, the result is the one that drops the most (MX$2,500.00)' },
  { ruleId: 'lineDown', vars: { line: 'sealed', deltaCents: -100_000 }, es: 'En el sellado, el resultado es el que más baja (MX$1,000.00)', en: 'In sealed, the result is the one that drops the most (MX$1,000.00)' },
  { ruleId: 'restock', vars: { toRestockCount: 14 }, es: 'Por reponer: 14 unidades.', en: 'To restock: 14 units.' },
  { ruleId: 'restock', vars: { toRestockCount: null }, es: 'Por reponer: —', en: 'To restock: —' },
  { ruleId: 'notMeasured', area: 'marketing', vars: {}, es: 'Aún no medimos esta semana.', en: 'We have not measured this week yet.' },
  { ruleId: 'ops', vars: { toReplaceOverdue: 3, stuckRefunds: 1 }, es: '3 piezas por reponer vencidas y 1 reembolso detenido', en: 'are 3 overdue pieces to replenish and 1 stuck refund' },
  { ruleId: 'guidesPay', vars: { guideMarginCents: 120_000 }, es: '(MX$1,200.00 de sobra)', en: '(MX$1,200.00 to spare)' },
  { ruleId: 'guidesCost', vars: { guideMarginCents: -120_000 }, es: 'cuestan MX$1,200.00 más que la tarifa', en: 'cost MX$1,200.00 more than the retained fee' },
  { ruleId: 'stock', vars: { atReferenceCents: 128_640_000, atCostCents: 91_230_000, pendingPriceCount: 12 }, es: 'Tienes MX$1,286,400.00 a referencia (MX$912,300.00 a costo); 12 piezas sin precio.', en: 'You have MX$1,286,400.00 at reference (MX$912,300.00 at cost); 12 pieces without a price.' },
  { ruleId: 'idle', vars: { idleDays: 90, pieces: 68, costCents: 31_000_000, shareBps: 2400 }, es: '68 piezas llevan más de 90 días paradas (MX$310,000.00, 24.0 % del inventario)', en: '68 pieces have been idle for more than 90 days (MX$310,000.00, 24.0 % of inventory)' },
  { ruleId: 'opsClear', vars: {}, es: 'Nada vencido por reponer.', en: 'Nothing overdue to replenish.' },
  { ruleId: 'opsOverdue', vars: { n: 3, days: 6 }, es: '3 piezas por reponer vencidas; la más vieja, 6 días.', en: '3 overdue pieces to replenish; the oldest, 6 days.' },
  { ruleId: 'opsOverdue', vars: { n: 1, days: null }, es: '1 pieza por reponer vencida; la más vieja, — días.', en: '1 overdue piece to replenish; the oldest, — days.' },
  { ruleId: 'funnelDrop', vars: { fromStep: 'add_to_cart', toStep: 'orders', lostBps: 8500 }, es: 'de agregar al carrito a pedido (85.0 %)', en: 'from add to cart to order (85.0 %)' },
  { ruleId: 'funnelDrop', vars: { fromStep: 'view_item', toStep: 'begin_checkout', lostBps: 9000 }, es: 'de visitas a una ficha a iniciar el pago (90.0 %)', en: 'from product views to start checkout (90.0 %)' },
  { ruleId: 'partialNote', vars: { since: '2026-10-12' }, es: 'datos desde 12 oct 2026', en: 'data since Oct 12, 2026' },
];

describe('RA-2 · cada ruleId del servidor se arma en es y en con su frase, sin «undefined» ni llaves', () => {
  const ids = (o: Record<string, unknown>, pre = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v ? ids(v as Record<string, unknown>, `${pre}${k}.`) : [`${pre}${k}`]));
  it('los textos de es y en tienen las mismas claves y las mismas variables', () => {
    expect(ids(en.admin.reports.headline.rules).sort()).toEqual(ids(es.admin.reports.headline.rules).sort());
    expect(ids(en.admin.reports.headline.steps).sort()).toEqual(['add_to_cart', 'begin_checkout', 'orders', 'view_item']);
    const WORDS = new Set(['son', 'dejan', 'deja', 'es', 'are', 'earn', 'earns', 'is']); // opciones literales de un select (concordancia)
    const vars = (s: string) => [...s.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]!).filter((v) => !WORDS.has(v)).sort().join(',');
    const flat = (o: Record<string, unknown>, pre = ''): Record<string, string> => Object.assign({}, ...Object.entries(o).map(([k, v]) => (typeof v === 'object' && v ? flat(v as Record<string, unknown>, `${pre}${k}.`) : { [`${pre}${k}`]: String(v) })));
    const fe = flat(es.admin.reports.headline.rules);
    const fn = flat(en.admin.reports.headline.rules);
    for (const k of Object.keys(fe)) expect(vars(fn[k]!), k).toBe(vars(fe[k]!));
  });
  it('todo ruleId de los textos tiene al menos un caso', () => {
    const covered = new Set(CASES.map((c) => c.ruleId === 'notMeasured' ? 'notMeasured' : (c.area && ['compras', 'marketing'].includes(c.area) ? `${c.area}.${c.ruleId}` : c.ruleId === 'perHundred' && c.vars.afterFixed ? 'perHundredAfter' : c.ruleId)));
    for (const id of ids(es.admin.reports.headline.rules)) expect(covered.has(id), id).toBe(true);
  });
  it.each(CASES.map((c, i) => [`${i} ${c.area ?? 'junta'}/${c.ruleId}`, c] as const))('%s', (_n, c) => {
    for (const locale of ['es', 'en'] as const) {
      const d: HeadlineDTO = { ...base, area: c.area ?? 'junta', headline: { ruleId: c.ruleId, vars: c.vars }, supporting: [] };
      const { container, unmount } = renderWithIntl(<ReportHeadline data={d} />, locale);
      const txt = within(container).getByTestId('headline-main').textContent ?? '';
      expect(txt, `${locale}/${c.ruleId}`).not.toMatch(/undefined|[{}]|NaN/);
      expect(txt, `${locale}/${c.ruleId}`).toContain(c[locale]);
      unmount();
    }
  });
  it('headline null (operador) no pinta nada', () => {
    const { container } = renderWithIntl(<ReportHeadline data={{ ...base, area: 'junta', headline: null, supporting: [] }} />);
    expect(container.textContent).toBe('');
  });
  it('mismo dato ⇒ mismo texto (pura)', () => {
    const d: HeadlineDTO = { ...base, area: 'junta', headline: { ruleId: 'up', vars: cmp() }, supporting: [] };
    const a = renderWithIntl(<ReportHeadline data={d} />).container.textContent;
    const b = renderWithIntl(<ReportHeadline data={d} />).container.textContent;
    expect(a).toBe(b);
    expect(a).toContain('12.5 %');
  });
});

describe('cifra clave: nunca solo color', () => {
  it('flecha + % + «antes» + etiqueta en texto; la flecha es decorativa y hay texto para lector de pantalla', () => {
    renderWithIntl(<KeyFigure id="x" label="Ventas netas" value="$204,000" deltaBps={-250} before="$209,000" tag="attention" />);
    expect(screen.getByTestId('figure-label')).toHaveTextContent('Atención');
    const d = screen.getByTestId('figure-x-delta');
    expect(d).toHaveTextContent('▼');
    expect(d).toHaveTextContent('−2.5 %');
    expect(d).toHaveTextContent('antes $209,000');
    expect(d.querySelector('[aria-hidden]')).not.toBeNull();
    expect(d.querySelector('.sr-only')).not.toBeNull();
  });
  it('Δ null o basis none ⇒ «—», nunca 0 %', () => {
    renderWithIntl(<KeyFigure id="y" label="L" value="1" deltaBps={null} basis="complete" />);
    expect(screen.getByTestId('figure-y-delta')).toHaveTextContent('—');
    expect(screen.getByTestId('figure-y-delta')).not.toHaveTextContent('%');
  });
  it('cada etiqueta del contrato tiene texto en es y en en', () => {
    const labels: FigureLabelKey[] = ['good', 'flat', 'attention', 'noCompare', 'snapshot', 'info', 'aboveGoal', 'belowGoal', 'belowMinMargin'];
    for (const l of labels) {
      expect((es.admin.reports.figureLabel as Record<string, string>)[l]).toBeTruthy();
      expect((en.admin.reports.figureLabel as Record<string, string>)[l]).toBeTruthy();
    }
    renderWithIntl(<FigureLabel label="good" />);
    expect(screen.getByTestId('figure-label')).toHaveTextContent('Va bien');
  });
});

describe('gráficas accesibles', () => {
  it('cada gráfica es role=img con aria-label y escribe sus cifras', () => {
    renderWithIntl(
      <>
        <HBars ariaLabel="barras" rows={[{ id: 'a', label: 'A', value: 5, text: '$5' }]} />
        <PairedBars ariaLabel="pares" rows={[{ id: 'a', label: 'A', a: 3, aText: '33 % de la venta', b: 5, bText: '52 % del resultado', total: '$1' }]} />
        <GoalBar label="Meta" current={5} target={10} text="5 / 10" pctText="50.0 %" />
        <Columns ariaLabel="columnas" groups={[{ id: '1', label: 'dic', values: [3], texts: ['$3'], hatched: true }]} />
        <Waterfall ariaLabel="cascada" steps={[{ id: 'g', label: 'Bruta', from: 0, to: 10, text: '$10', kind: 'total' }]} />
        <LineCompare ariaLabel="línea" series={[{ id: 'a', label: 'Actual', values: [1, 2, 3] }, { id: 'b', label: 'Antes', values: [1, 1, 2], dashed: true }]} xTicks={['1', '3']} yText={(n) => String(n)} />
      </>,
    );
    expect(screen.getByTestId('goal-bar')).toHaveTextContent('5 / 10'); // la meta va escrita
    expect(screen.getByTestId('goal-bar')).toHaveTextContent('50.0 %');
    for (const l of ['barras', 'pares', 'columnas', 'cascada', 'línea']) expect(screen.getByRole('img', { name: l })).toBeInTheDocument();
    expect(screen.getByText('52 % del resultado')).toBeInTheDocument();
    expect(document.querySelector('[data-hatched="true"]')).not.toBeNull();
    expect(document.querySelector('polyline[stroke-dasharray]')).not.toBeNull(); // el anterior se distingue sin color
  });
  it('la tabla equivalente va plegada y el resumen es enfocable', () => {
    renderWithIntl(<TableFold id="t"><table><tbody><tr><td>x</td></tr></tbody></table></TableFold>);
    const f = screen.getByTestId('fold-t');
    expect(f.tagName).toBe('DETAILS');
    expect(f).not.toHaveAttribute('open');
    expect(within(f).getByText('Ver tabla').tagName).toBe('SUMMARY');
  });
});

/** RA-11 (barrido): ningún umbral, meta, línea ni tamaño de ranking dentro de `reports/**` (salen de los datos o de los ajustes). */
describe('RA-11 · dinámico: nada fijo en el código de los reportes', () => {
  const SRC = join(process.cwd(), 'src');
  const walk = (d: string, out: string[] = []): string[] => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (/\.tsx?$/.test(e) && !/\.test\./.test(e)) out.push(p);
    }
    return out;
  };
  const files = [...walk(join(SRC, 'components/reports')), ...walk(join(SRC, 'lib/reports')).filter((f) => /\/(headline|format)\.ts$/.test(f)), ...walk(join(SRC, 'app/[locale]/(admin)/admin/reportes'))];
  it('no hay nombres de línea, tamaños de ranking ni umbrales literales', () => {
    expect(files.length).toBeGreaterThan(10);
    const bad: string[] = [];
    for (const f of files) {
      const code = stripComments(readFileSync(f, 'utf8'), f);
      if (/['"](sealed|raw|graded|accessory|unassigned)['"]/.test(code)) bad.push(`${f}: nombre de línea`);
      if (/\.slice\(0,\s*\d+\)/.test(code)) bad.push(`${f}: tamaño de ranking`);
      if (/\b(attention|marginDrop|minMargin|idleDays|rankingSize|monthlyGoal)\w*\s*[:=]\s*\d/.test(code)) bad.push(`${f}: umbral/meta literal`);
    }
    expect(bad).toEqual([]);
  });
});
