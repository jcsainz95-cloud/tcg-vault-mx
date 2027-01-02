'use client';

import { useId } from 'react';
import type { Change } from '@/lib/reports/dashboard/format';
import { useWidth } from './useWidth';

export interface TrendBar {
  id: string;
  /** Rótulo corto bajo la barra. */
  axis: string;
  /** Nombre completo (lectores y globo). */
  name: string;
  value: number | null;
  /** Valor del año pasado (columna gris), solo en «año pasado». */
  ghost?: number | null;
  valueText: string;
  change: Change | null;
  inProgress: boolean;
  /** `YYYY-MM` si la barra es un mes (tocarla lo abre). */
  month?: string;
  detail: string;
}

const HEIGHT = 190;
const DELTA = 54;
const TOP = 20;

/** Columnas con el valor arriba y, abajo, cuánto cambió cada una. El periodo en curso va rayado. */
export function TrendChart({ bars, ariaLabel, onPickMonth, height = HEIGHT }: { bars: TrendBar[]; ariaLabel: string; onPickMonth?: (month: string) => void; height?: number }) {
  const [ref, width] = useWidth();
  const hatch = `hatch-${useId().replace(/:/g, '')}`;
  const n = Math.max(bars.length, 1);
  const slot = width / n;
  const barW = Math.min(54, slot * 0.62);
  const known = bars.flatMap((b) => [b.value ?? 0, b.ghost ?? 0]);
  const max = Math.max(1e-6, ...known);
  const min = Math.min(0, ...bars.map((b) => b.value ?? 0));
  const y = (v: number) => TOP + ((height - TOP) * (max - v)) / (max - min);
  const show = slot > 33;
  const every = Math.max(1, Math.ceil(36 / slot));
  const scale = Math.max(500, ...bars.map((b) => Math.min(8000, Math.abs(b.change?.size ?? 0))));
  const axisY = height + 24 + DELTA / 2;
  const total = height + 24 + DELTA + 4;
  return (
    <div ref={ref} className="dash-chart">
      <svg width="100%" height={total} viewBox={`0 0 ${width} ${total}`} role="group" aria-label={ariaLabel}>
        <defs>
          <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" className="fill-data-hatch" />
            <rect width="3" height="6" className="fill-data" />
          </pattern>
        </defs>
        <line x1="0" x2={width} y1={y(0)} y2={y(0)} className="stroke-text" />
        <line x1="0" x2={width} y1={axisY} y2={axisY} className="stroke-data-prev" />
        {bars.map((b, i) => {
          const cx = slot * (i + 0.5);
          const x = cx - barW / 2;
          const v = b.value;
          const c = b.change;
          const len = c ? Math.min(1, Math.abs(c.size) / scale) * (DELTA / 2 - 13) : 0;
          const up = (c?.size ?? 0) > 0;
          const pick = b.month && onPickMonth ? () => onPickMonth(b.month!) : undefined;
          return (
            <g key={b.id} data-testid="trend-slot">
              {b.ghost != null && <rect className="dash-bar fill-data-ghost" x={x - barW * 0.16} width={barW} y={y(Math.max(b.ghost, 0))} height={Math.abs(y(b.ghost) - y(0))} />}
              {v != null && (
                <rect
                  className={b.inProgress ? 'dash-bar' : 'dash-bar fill-data'}
                  data-testid={b.inProgress ? 'bar-in-progress' : 'bar'}
                  fill={b.inProgress ? `url(#${hatch})` : undefined}
                  x={x}
                  width={barW}
                  y={Math.min(y(v), y(0))}
                  height={Math.max(0.5, Math.abs(y(v) - y(0)))}
                />
              )}
              {show && (i % every === 0 || every === 1) && (
                <text className="dash-value" x={cx} y={(v != null ? Math.min(y(v), y(0)) : y(0)) - 5} textAnchor="middle" fontSize={slot < 52 ? 11 : 12}>
                  {b.valueText}
                </text>
              )}
              {i % every === 0 && (
                <text x={cx} y={height + 15} textAnchor="middle">
                  {b.axis}
                </text>
              )}
              {c && (
                <>
                  <rect className={`dash-bar fill-tone-${c.tone}`} x={cx - Math.min(barW, 16) / 2} width={Math.min(barW, 16)} y={up ? axisY - len : axisY} height={Math.max(1, len)} />
                  {show && every === 1 && (
                    <text data-testid="bar-change" className={`dash-change dash-change-${c.tone}`} x={cx} y={up ? axisY - len - 3 : axisY + len + 11} textAnchor="middle" fontSize={11}>
                      {slot < 48 ? c.text.replace(' pts', '').replace(/\.\d/, '') : c.text.replace(' pts', '')}
                    </text>
                  )}
                </>
              )}
              <rect
                className={pick ? 'dash-hit dash-hit-on' : 'dash-hit'}
                x={slot * i}
                y={0}
                width={slot}
                height={total}
                onClick={pick}
                {...(pick
                  ? {
                      role: 'button',
                      tabIndex: 0,
                      'data-month': b.month,
                      'aria-label': b.detail,
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          pick();
                        }
                      },
                    }
                  : {})}
              >
                <title>{b.detail}</title>
              </rect>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
