'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { monthLong, monthShort, moneyShort, dayLong } from '@/lib/reports/dashboard/format';
import { addMonths, lastMonths, monthDiff, monthEnd, monthOf, monthsRange, shiftRange, type Range } from '@/lib/reports/dashboard/state';
import type { MonthsResponse } from '@/types/reports-dashboard';
import { formatCount } from '@/lib/format';
import { fmtCompact } from '@/lib/reports/comparison';

export interface StripProps {
  months: MonthsResponse['months'];
  range: Range;
  today: string;
  all: boolean;
  compare?: { from: string; to: string; basis: 'complete' | 'partial' | 'none' } | null;
  onRange: (r: Range) => void;
  onAll: () => void;
}

/** 12 meses en celular, 24 en pantalla ancha (§1). */
function useVisibleMonths(): [(el: HTMLDivElement | null) => void, number, number] {
  const [n, setN] = useState(12);
  const [width, setWidth] = useState(0);
  const ref = useRef<ResizeObserver | null>(null);
  const set = (el: HTMLDivElement | null) => {
    ref.current?.disconnect();
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      setWidth(w);
      setN(w > 760 ? 24 : 12);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    ref.current = new ResizeObserver(measure);
    ref.current.observe(el);
  };
  const stable = useRef(set);
  return [stable.current, n, width];
}

/** «jul a dic 2026», «julio 2026» o, si no son meses completos, las fechas. */
export function rangeLabel(r: { from: string; to: string }, today: string, locale: AppLocale, join: (a: string, b: string) => string): string {
  const aligned = r.from.endsWith('-01') && (r.to === today || r.to === monthEnd(monthOf(r.to)));
  if (!aligned) return r.from === r.to ? dayLong(r.from, locale) : fmtCompact(r.from, r.to, locale, today);
  const a = monthOf(r.from);
  const b = monthOf(r.to);
  if (a === b) return monthLong(a, locale);
  const first = `${monthShort(a, locale)}${a.substring(0, 4) !== b.substring(0, 4) ? ` ${a.substring(0, 4)}` : ''}`;
  const text = join(first, `${monthShort(b, locale)} ${b.substring(0, 4)}`);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** El periodo de comparación de unos meses completos («los mismos días») se rotula por sus meses. */
function compareLabel(c: { from: string; to: string }, r: Range, today: string, locale: AppLocale, join: (a: string, b: string) => string) {
  const months = r.from.endsWith('-01') && c.from.endsWith('-01');
  const text = rangeLabel(months ? { from: c.from, to: monthEnd(monthOf(c.to)) } : c, today, locale, join);
  return locale === 'es' ? text.toLowerCase() : text;
}

/**
 * La tira de meses, fija arriba: tocar = ese mes, arrastrar = rango, flechas = el periodo anterior/siguiente del mismo
 * largo, botones 1/3/6/12/Todo. Con teclado: cada mes es un botón (Mayúsculas + Enter extiende el rango).
 */
export function TimeStrip({ months, range, today, all, compare, onRange, onAll }: StripProps) {
  const t = useTranslations('admin.dash.strip');
  const locale = useLocale() as AppLocale;
  const [boxRef, visible, width] = useVisibleMonths();
  const [drag, setDrag] = useState<{ a: string; b: string } | null>(null);
  const cur = monthOf(today);
  const first = months[0]?.month ?? cur;
  const sel: [string, string] = drag ? (drag.a <= drag.b ? [drag.a, drag.b] : [drag.b, drag.a]) : [monthOf(range.from), monthOf(range.to)];

  // La ventana visible termina donde haga falta para que la selección se vea.
  const [end, setEnd] = useState(cur);
  const from = monthOf(range.from);
  const to = monthOf(range.to);
  useEffect(() => {
    setEnd((e) => {
      let next = to > e ? cur : e;
      if (from < addMonths(next, 1 - visible)) next = addMonths(from, visible - 1);
      if (to > next) next = to;
      return next > cur ? cur : next;
    });
  }, [from, to, cur, visible]);
  const total = monthDiff(first, cur) + 1;
  let winEnd = end;
  if (total <= visible) winEnd = cur;
  else if (addMonths(winEnd, 1 - visible) < first) winEnd = addMonths(first, visible - 1);
  const count = Math.min(visible, total);
  const window_ = Array.from({ length: count }, (_, i) => addMonths(winEnd, i - count + 1));

  const byMonth = new Map(months.map((m) => [m.month, m]));
  const money = months.some((m) => m.netSalesCents !== null);
  const height = (m: string) => {
    const row = byMonth.get(m);
    return (money ? row?.netSalesCents : row?.orders) ?? 0;
  };
  const max = Math.max(1, ...months.map((m) => height(m.month)));

  // Sin sitio para «ene 27» (menos de 48 px por mes) enero se rotula «’27» y no se pega a «dic».
  const tight = width > 0 && width / Math.max(1, window_.length) < 48;
  const monthAt = (clientX: number, el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    const i = Math.floor(((clientX - box.left) / (box.width || 1)) * window_.length);
    return window_[Math.max(0, Math.min(window_.length - 1, i))];
  };

  // Sin la lista de meses no se sabe dónde empieza la tienda: los atajos recortarían mal el periodo.
  const unknown = months.length === 0;
  // Varios atajos pueden enseñar lo mismo (tienda joven): se marca uno solo, el que se tocó; si no, «Todo».
  const [tapped, setTapped] = useState<number | 'all' | null>(null);
  const shows = (k: number) => {
    if (unknown) return false;
    const r = lastMonths(k, range, first, today);
    return r.from === range.from && r.to === range.to;
  };
  const everything = all || (!unknown && range.from === `${first}-01` && range.to === today);
  const marked = tapped === 'all' ? (everything ? 'all' : null) : tapped !== null && shows(tapped) ? tapped : everything ? 'all' : ([1, 3, 6, 12].find(shows) ?? null);
  const atStart = unknown || from <= first;
  const atEnd = range.to >= today;
  const join = (a: string, b: string) => t('to', { from: a, to: b });

  return (
    <div className="dash-time" data-testid="time-strip">
      <div className="dash-now">
        <button type="button" aria-label={t('prev')} disabled={atStart || all} onClick={() => onRange(shiftRange(range, -1, first, today))}>
          <span aria-hidden="true">‹</span>
        </button>
        <p aria-live="polite">
          <b data-testid="period-label">{rangeLabel(range, today, locale, join)}</b>
          <small data-testid="compare-label">{compare && compare.basis !== 'none' ? t('vs', { period: compareLabel(compare, range, today, locale, join) }) : compare ? t('noBase') : ' '}</small>
        </p>
        <button type="button" aria-label={t('next')} disabled={unknown || atEnd || all} onClick={() => onRange(shiftRange(range, 1, first, today))}>
          <span aria-hidden="true">›</span>
        </button>
      </div>
      <div
        ref={boxRef}
        className="dash-strip"
        data-testid="strip"
        role="group"
        aria-label={t('months')}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const m = monthAt(e.clientX, e.currentTarget);
          setDrag({ a: m, b: m });
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const m = monthAt(e.clientX, e.currentTarget);
          if (m !== drag.b) setDrag({ ...drag, b: m });
        }}
        onPointerUp={() => {
          if (!drag) return;
          setDrag(null);
          onRange(monthsRange(drag.a, drag.b, today));
        }}
        onPointerCancel={() => setDrag(null)}
      >
        {window_.map((m) => {
          const on = m >= sel[0] && m <= sel[1];
          const row = byMonth.get(m);
          const value = money && row?.netSalesCents != null ? moneyShort(row.netSalesCents, locale) : t('orders', { count: row?.orders ?? 0, countText: formatCount(row?.orders ?? 0, locale) });
          return (
            <button
              key={m}
              type="button"
              data-month={m}
              aria-pressed={on}
              aria-label={`${monthLong(m, locale)}: ${value}`}
              className={on ? 'dash-on' : undefined}
              onClick={(e) => {
                // El dedo y el ratón entran por los eventos de puntero; aquí solo el teclado.
                if (e.detail !== 0) return;
                onRange(e.shiftKey ? monthsRange(m < from ? m : from, m > to ? m : to, today) : monthsRange(m, m, today));
              }}
            >
              <i style={{ height: `${Math.round((30 * height(m)) / max)}px` }} />
              <span>{m.endsWith('-01') ? <strong>{tight ? `’${m.substring(2, 4)}` : `${monthShort(m, locale)} ${m.substring(2, 4)}`}</strong> : monthShort(m, locale)}</span>
            </button>
          );
        })}
      </div>
      <div className="dash-presets" role="group" aria-label={t('presets')}>
        {[1, 3, 6, 12].map((k) => (
          <button key={k} type="button" data-testid={`preset-${k}`} disabled={unknown} aria-pressed={marked === k} onClick={() => {
            setTapped(k);
            onRange(lastMonths(k, range, first, today));
          }}>
            {t('lastN', { count: k })}
          </button>
        ))}
        <button type="button" data-testid="preset-all" aria-pressed={marked === 'all'} onClick={() => {
          setTapped('all');
          onAll();
        }}>
          {t('all')}
        </button>
      </div>
    </div>
  );
}
