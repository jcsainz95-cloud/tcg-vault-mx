'use client';

import { useTranslations, useLocale } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { moneyShort, pct } from '@/lib/reports/dashboard/format';
import { useWidth } from './useWidth';

export interface QuadPoint {
  id: string;
  name: string;
  x: number;
  y: number;
  size: number;
  detail: string;
}

/** Venta (horizontal) contra margen (vertical). Las líneas punteadas son los promedios que manda el servidor. */
export function Quadrant({ points, avgX, avgY, selected, onPick }: { points: QuadPoint[]; avgX: number | null; avgY: number | null; selected: string | null; onPick: (id: string) => void }) {
  const t = useTranslations('admin.dash.quad');
  const locale = useLocale() as AppLocale;
  const [ref, width] = useWidth();
  const h = 310;
  const l = 36;
  const b = 30;
  const maxX = Math.max(1, ...points.map((p) => p.x)) * 1.12;
  const ys = points.map((p) => p.y);
  const y0 = Math.floor(Math.min(...ys, avgY ?? Infinity) / 500) * 500 - 300;
  const y1 = Math.ceil(Math.max(...ys, avgY ?? -Infinity) / 500) * 500 + 300;
  const X = (v: number) => l + ((width - l - 6) * v) / maxX;
  const Y = (v: number) => ((h - b) * (y1 - v)) / (y1 - y0 || 1);
  const maxSize = Math.max(1, ...points.map((p) => p.size));
  const radius = (p: QuadPoint) => 6 + 14 * Math.sqrt(p.size / maxSize);
  const used = points.map((p) => ({ id: p.id, x0: X(p.x) - radius(p), y0: Y(p.y) - radius(p), x1: X(p.x) + radius(p), y1: Y(p.y) + radius(p) }));
  // Toda burbuja se identifica: con su nombre si cabe sin encimarse; si no, con un número y la leyenda de abajo.
  const ordered = [...points].sort((a, z) => z.x - a.x);
  const labels = new Map<string, { x: number; y: number; right: boolean }>();
  for (const p of ordered) {
    const r = radius(p);
    const cx = X(p.x);
    const cy = Y(p.y);
    const tw = p.name.length * 6.7;
    const options = [4, -10, 18, -24, 32, -38, 46].flatMap((dy) => [
      { right: true, y: cy + dy, x: cx + r + 4 },
      { right: false, y: cy + dy, x: cx - r - 4 - tw },
    ]);
    const free = options.find((o) => o.x > l && o.x + tw < width && o.y > 26 && o.y < h - b - 18 && !used.some((u) => u.id !== p.id && o.x < u.x1 && o.x + tw > u.x0 && o.y - 11 < u.y1 && o.y + 2 > u.y0));
    if (!free) continue;
    used.push({ id: p.id, x0: free.x, y0: free.y - 11, x1: free.x + tw, y1: free.y + 2 });
    labels.set(p.id, { right: free.right, y: free.y, x: free.right ? free.x : free.x + tw });
  }
  const numbered = ordered.filter((p) => !labels.has(p.id));
  const ax = avgX ?? 0;
  const ay = avgY ?? (y0 + y1) / 2;
  return (
    <div ref={ref} className="dash-chart">
      <svg width="100%" height={h} viewBox={`0 0 ${width} ${h}`} role="group" aria-label={t('aria')}>
        <rect x={X(ax)} y={0} width={Math.max(0, width - X(ax))} height={Math.max(0, Y(ay))} className="fill-quad-good" />
        <line x1={X(ax)} x2={X(ax)} y1={0} y2={h - b} className="dash-guide" />
        <line x1={l} x2={width} y1={Y(ay)} y2={Y(ay)} className="dash-guide" />
        <line x1={l} x2={width} y1={h - b} y2={h - b} className="stroke-text" />
        <text x={width - 4} y={14} textAnchor="end" className="dash-change dash-change-up">
          {t('best')}
        </text>
        <text x={width - 4} y={h - b - 7} textAnchor="end">
          {t('volume')}
        </text>
        <text x={l + 4} y={14}>
          {t('margin')}
        </text>
        <text x={l + 4} y={h - b - 7}>
          {t('review')}
        </text>
        {[y0 + 300, ay, y1 - 300].map((v, i) => (
          <text key={i} x={l - 5} y={Y(v) + 4} textAnchor="end">
            {pct(Math.round(v / 100) * 100, locale).replace('.0%', '%')}
          </text>
        ))}
        <text x={l} y={h - 10}>
          $0
        </text>
        <text x={width - 2} y={h - 10} textAnchor="end">
          {t('xmax', { amount: moneyShort(Math.round(maxX), locale) })}
        </text>
        {ordered.map((p) => {
          const label = labels.get(p.id);
          return (
            <g key={p.id} opacity={selected && selected !== p.id ? 0.35 : 1}>
              <circle cx={X(p.x)} cy={Y(p.y)} r={radius(p)} className="dash-dot" />
              {!label && (
                <text className="dash-dot-number" x={X(p.x)} y={Y(p.y) + 4} textAnchor="middle">
                  {numbered.indexOf(p) + 1}
                </text>
              )}
              {label && (
                <text className="dash-value" x={label.x} y={label.y} textAnchor={label.right ? 'start' : 'end'}>
                  {p.name}
                </text>
              )}
              <circle
                className="dash-hit dash-hit-on"
                role="button"
                tabIndex={0}
                aria-label={p.detail}
                aria-pressed={selected === p.id}
                data-testid={`point-${p.id}`}
                cx={X(p.x)}
                cy={Y(p.y)}
                r={Math.max(radius(p), 22)}
                onClick={() => onPick(p.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPick(p.id);
                  }
                }}
              >
                <title>{p.detail}</title>
              </circle>
            </g>
          );
        })}
      </svg>
      {numbered.length > 0 && (
        <ol className="dash-quad-legend" data-testid="quad-legend">
          {numbered.map((p) => (
            <li key={p.id}>{p.name}</li>
          ))}
        </ol>
      )}
    </div>
  );
}
