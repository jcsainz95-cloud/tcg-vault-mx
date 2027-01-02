'use client';

import { ramp, rampBackground } from '@/lib/reports/dashboard/ramp';
import { useTranslations } from 'next-intl';
import type { Change } from '@/lib/reports/dashboard/format';
import { TableFold } from '@/components/reports/QuestionSection';
import { SeriesTable } from '@/components/reports/SeriesTable';

/** Variación: color solo aquí (verde/rojo); el signo va escrito, nunca solo color. Sin base ⇒ «—». */
export function ChangeText({ change, className }: { change: Change | null; className?: string }) {
  return <span className={`dash-delta dash-delta-${change?.tone ?? 'flat'} ${className ?? ''}`}>{change?.text ?? '—'}</span>;
}

export interface Kpi {
  id: string;
  label: string;
  value: string;
  change: Change | null;
  before?: string | null;
  note?: string;
}

export function KpiGrid({ items, selected, onPick }: { items: Kpi[]; selected?: string; onPick?: (id: string) => void }) {
  const t = useTranslations('admin.dash');
  return (
    <div className="dash-kpis" data-testid="kpis">
      {items.map((k) => {
        const body = (
          <>
            <span className="dash-kpi-label">{k.label}</span>
            <b>{k.value}</b>
            <span className="dash-kpi-foot">
              {/* Sin periodo anterior no se pinta un «—» bajo cada cifra: la cifra va sola. */}
              {k.change && <ChangeText change={k.change} />}
              {k.before != null && ` ${t('before', { value: k.before })}`}
              {k.note && (k.change || k.before != null ? ` · ${k.note}` : k.note)}
            </span>
          </>
        );
        return onPick ? (
          <button key={k.id} type="button" className="dash-kpi" data-testid={`kpi-${k.id}`} aria-pressed={selected === k.id} onClick={() => onPick(k.id)}>
            {body}
          </button>
        ) : (
          <div key={k.id} className="dash-kpi" data-testid={`kpi-${k.id}`}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

export interface CardTable {
  head: string[];
  rows: (string | number)[][];
}

/** Tarjeta del tablero: título que ya es la conclusión, pregunta, gráfica y su tabla plegada. */
export function Card({ id, span = 6, title, sub, actions, table, children }: { id: string; span?: 4 | 5 | 6 | 7 | 8 | 12; title: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode; table?: CardTable; children: React.ReactNode }) {
  return (
    <section className={`dash-card dash-w${span}`} data-testid={`card-${id}`} aria-labelledby={`dash-h-${id}`}>
      <div className="dash-card-head">
        <h2 id={`dash-h-${id}`}>{title}</h2>
        {actions}
      </div>
      {sub && <p className="dash-sub">{sub}</p>}
      {children}
      {table && (
        <div className="dash-table">
          <TableFold id={`dash-${id}`}>
            <SeriesTable caption={typeof title === 'string' ? title : id} head={table.head} rows={table.rows} />
          </TableFold>
        </div>
      )}
    </section>
  );
}

export interface RankRow {
  id: string;
  name: string;
  sub?: string;
  /** «Antes» ya escrito: va a la tabla, no a la fila. */
  before?: string | null;
  value: number;
  previous?: number | null;
  valueText: string;
  change?: Change | null;
  attention?: boolean;
}

/** Barras ordenadas con la marca del periodo anterior. Tocar una filtra (si hay `onPick`). */
export function Ranking({ rows, selected, onPick, mark, testid, stacked }: { rows: RankRow[]; selected?: string | null; onPick?: (id: string) => void; mark?: string; testid?: string; /** Nombre y detalle en su propia línea, la barra debajo. */ stacked?: boolean }) {
  const t = useTranslations('admin.dash');
  if (!rows.length) return <p className="dash-none">{t('noData')}</p>;
  const max = Math.max(1e-9, ...rows.flatMap((r) => [r.value, r.previous ?? 0]));
  const hasPrev = rows.some((r) => r.previous);
  return (
    <div data-testid={testid} className={stacked ? 'dash-stacked' : undefined}>
      {rows.map((r) => {
        const body = (
          <>
            <span className="dash-rank-name">
              {r.name}
              {r.sub && <small>{r.sub}</small>}
            </span>
            <span className="dash-track" aria-hidden="true">
              <i className={r.attention ? 'dash-attention' : undefined} style={{ width: `${Math.max(0.5, (Math.max(r.value, 0) / max) * 100)}%` }} />
              {r.previous ? <u style={{ left: `${(r.previous / max) * 100}%` }} /> : null}
            </span>
            <b className="dash-rank-value">{r.valueText}</b>
            <span className="dash-rank-change">{r.change !== undefined && <ChangeText change={r.change} />}</span>
          </>
        );
        return onPick ? (
          <button key={r.id} type="button" className="dash-rank" aria-pressed={selected === r.id} onClick={() => onPick(r.id)}>
            {body}
          </button>
        ) : (
          <div key={r.id} className="dash-rank">
            {body}
          </div>
        );
      })}
      {hasPrev && mark && (
        <p className="dash-key">
          <u aria-hidden="true" />
          {mark}
        </p>
      )}
    </div>
  );
}

/** Pedidos por día de la semana y bloque de 3 horas (56 celdas del servidor). */
export function HourGrid({ hours, weekdays, caption }: { hours: { weekday: number; block: number; orders: number }[]; weekdays: string[]; caption: string }) {
  const max = Math.max(1, ...hours.map((h) => h.orders));
  const at = (d: number, b: number) => hours.find((h) => h.weekday === d && h.block === b)?.orders ?? 0;
  return (
    <table className="dash-hours" data-testid="hours">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <td />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((b) => (
            <th key={b} scope="col">
              {b * 3}h
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weekdays.map((name, i) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((b) => {
              const v = at(i + 1, b);
              const x = v / max;
              return (
                <td key={b} className={ramp(x).dark ? 'dash-dark' : undefined} style={{ background: rampBackground(ramp(x).pct) }}>
                  {v || ''}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
