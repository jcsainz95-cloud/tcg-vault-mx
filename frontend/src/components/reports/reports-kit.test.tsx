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
const rules = Object.keys(es.admin.reports.headline.rules);
const VARS: Record<string, Record<string, string | number>> = {
  noBase: { valueCents: 20_400_000 }, up: { deltaBps: 1250 }, down: { deltaBps: 700 }, guidesPay: { valueCents: 8_650_000 }, guidesCost: { valueCents: 1, mCents: 3_000 },
  stock: { valueCents: 128_640_000, costCents: 91_230_000, n: 12 }, idle: { valueCents: 5_000_000, days: 90 }, opsOverdue: { n: 3, days: 6 },
  funnelDrop: { fromStep: 'cart', toStep: 'purchase', dropBps: 8500 }, financeShare: { x: 22 }, financeShareAfter: { x: 18 },
  topLine: { line: 'sealed', pctBps: 4400, mBps: 1700 }, lineDown: { line: 'raw' }, ops: { n: 3 }, partialNote: { since: '2026-10-12' },
};

describe('RA-2 · cada ruleId existe en es y en en, con las mismas variables, y se pinta sin «undefined» ni llaves', () => {
  const vars = (s: string) => [...s.matchAll(/\{(\w+)/g)].map((m) => m[1]).sort().join(',');
  it.each(rules)('%s', (ruleId) => {
    expect((en.admin.reports.headline.rules as Record<string, string>)[ruleId], 'falta en en').toBeTruthy();
    expect(vars((en.admin.reports.headline.rules as Record<string, string>)[ruleId])).toBe(vars((es.admin.reports.headline.rules as Record<string, string>)[ruleId]));
    for (const locale of ['es', 'en'] as const) {
      const d: HeadlineDTO = { ...base, area: 'junta', headline: { ruleId, vars: VARS[ruleId] ?? {} }, supporting: [] };
      const { container, unmount } = renderWithIntl(<ReportHeadline data={d} />, locale);
      const txt = within(container).getByTestId('headline-main').textContent ?? '';
      expect(txt, `${locale}/${ruleId}`).not.toMatch(/undefined|[{}]|NaN/);
      expect(txt.length).toBeGreaterThan(10);
      unmount();
    }
  });
  it('headline null (operador) no pinta nada', () => {
    const { container } = renderWithIntl(<ReportHeadline data={{ ...base, area: 'junta', headline: null, supporting: [] }} />);
    expect(container.textContent).toBe('');
  });
  it('mismo dato ⇒ mismo texto (pura)', () => {
    const d: HeadlineDTO = { ...base, area: 'junta', headline: { ruleId: 'up', vars: { deltaBps: 1250 } }, supporting: [] };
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
