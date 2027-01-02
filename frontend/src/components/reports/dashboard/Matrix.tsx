'use client';

import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { fmtValue, monthIn, monthShort, per100FromBps, type Change, type Unit } from '@/lib/reports/dashboard/format';
import { ramp, rampBackground } from '@/lib/reports/dashboard/ramp';
import { ChangeText } from './parts';

export interface MatrixLine {
  id: string;
  label: string;
  values: (number | null)[];
  unit: Unit;
  change: Change | null;
  total?: boolean;
  /** «De cada 100»: los puntos base se escriben como número. */
  per100?: boolean;
  /** Se pinta como resta («−»): costos en el estado de resultados. */
  negate?: boolean;
  onPick?: () => void;
  selected?: boolean;
}

const cellText = (v: number | null, unit: Unit, l: AppLocale, negate: boolean) => {
  if (v === null) return '—';
  const raw = fmtValue(v, unit, l, unit === 'cents' || unit === 'count' ? 'tight' : 'short');
  const text = raw.replace('M', ' M').replace(/^(−?)\$(?=.*k$)/, '$1');
  return negate && v > 0 ? `−${text}` : text;
};

/**
 * Los últimos meses de un vistazo. `heat`: `row` = cada renglón contra sí mismo; `all` = contra toda la tabla; `none` = sin color
 * (estado de resultados). La intensidad es dibujo: la cifra siempre está escrita.
 */
export function Matrix({ months, rows, selected, heat = 'row', onMonth, caption }: { months: string[]; rows: MatrixLine[]; selected: [string, string]; heat?: 'row' | 'all' | 'none'; onMonth: (month: string) => void; caption: string }) {
  const t = useTranslations('admin.dash');
  const locale = useLocale() as AppLocale;
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollLeft = scroll.current.scrollWidth;
  }, [months]);
  // Sin periodo anterior (tienda joven) la columna «Cambio» sería solo rayas: no se pinta.
  const withChange = rows.some((r) => r.change);
  const all = Math.max(1e-9, ...rows.flatMap((r) => r.values.map((v) => v ?? 0)));
  return (
    <div ref={scroll} className="dash-scroll" tabIndex={0} role="group" aria-label={caption}>
      <table className={heat === 'none' ? 'dash-matrix dash-matrix-plain' : 'dash-matrix'} data-testid="matrix">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <td />
            {months.map((m, i) => (
              <th key={m} scope="col" className={m >= selected[0] && m <= selected[1] ? 'dash-in' : undefined}>
                <button type="button" data-month={m} aria-label={t('matrix.open', { month: monthIn(m, locale) })} onClick={() => onMonth(m)}>
                  {monthShort(m, locale)}
                  {m.endsWith('-01') || i === 0 ? ` ${m.slice(2, 4)}` : ''}
                </button>
              </th>
            ))}
            {withChange && (
              <th scope="col" className="dash-change-col">
                {t('matrix.change')}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const known = r.values.filter((v): v is number => v !== null);
            const hi = heat === 'all' ? all : Math.max(...known, 0);
            const lo = heat === 'all' || !known.length ? 0 : Math.min(...known);
            return (
              <tr key={r.id} className={r.total ? 'dash-total' : undefined} data-testid={`matrix-row-${r.id}`}>
                <th scope="row">
                  {r.onPick ? (
                    <button type="button" aria-pressed={r.selected} onClick={r.onPick}>
                      {r.label}
                    </button>
                  ) : (
                    r.label
                  )}
                </th>
                {r.values.map((v, i) => {
                  const x = v === null ? null : hi > lo ? (v - lo) / (hi - lo) : 0;
                  const tone = heat !== 'none' && x !== null ? ramp(x) : null;
                  return (
                    <td
                      key={months[i]}
                      className={tone?.dark ? 'dash-dark' : undefined}
                      style={tone ? { background: rampBackground(tone.pct) } : undefined}
                    >
                      {r.per100 ? per100FromBps(v, locale) : cellText(v, r.unit, locale, !!r.negate)}
                    </td>
                  );
                })}
                {withChange && (
                  <td className="dash-change-col">
                    <ChangeText change={r.change} />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
