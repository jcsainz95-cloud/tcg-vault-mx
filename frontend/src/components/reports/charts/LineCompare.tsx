/**
 * Línea acumulada vs tramo anterior. SVG sin librerías; `role="img"` + `aria-label` con las cifras (el llamador) y la tabla
 * equivalente va plegada junto a la gráfica. Distinción SIN color: actual = trazo sólido grueso, anterior = punteado.
 */
export interface LineSeries {
  id: string;
  label: string;
  values: number[];
  dashed?: boolean;
}
export function LineCompare({ series, xTicks, yText, ariaLabel }: { series: LineSeries[]; xTicks: string[]; yText: (n: number) => string; ariaLabel: string }) {
  const W = 640;
  const H = 300;
  const L = 112;
  const R = 16;
  const T = 14;
  const B = 40;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const n = Math.max(...series.map((s) => s.values.length), 2);
  const x = (i: number) => L + (i / (n - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const grid = [0, max / 2, max];
  return (
    <figure className="m-0" data-testid="chart-line">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="h-auto w-full">
        {grid.map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke="var(--color-border)" />
            <text x={L - 8} y={y(g) + 6} textAnchor="end" fontSize="20" fill="var(--color-text-muted)" fontFamily="var(--font-mono, monospace)">{yText(g)}</text>
          </g>
        ))}
        {series.map((s) => (
          <g key={s.id} data-series={s.id}>
            <polyline
              points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
              fill="none"
              stroke={s.dashed ? 'var(--color-text-subtle)' : 'var(--color-text)'}
              strokeWidth={s.dashed ? 2.5 : 3.5}
              strokeDasharray={s.dashed ? '8 6' : undefined}
            />
            {s.values.length > 0 && <circle cx={x(s.values.length - 1)} cy={y(s.values[s.values.length - 1])} r="6" fill={s.dashed ? 'var(--color-text-subtle)' : 'var(--color-text)'} />}
          </g>
        ))}
        {xTicks.map((tk, i) => (
          <text key={`${tk}-${i}`} x={L + (i / Math.max(1, xTicks.length - 1)) * (W - L - R)} y={H - 10} textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'} fontSize="20" fill="var(--color-text-muted)" fontFamily="var(--font-mono, monospace)">{tk}</text>
        ))}
      </svg>
      <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
        {series.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-2">
            <svg width="26" height="8" aria-hidden><line x1="0" x2="26" y1="4" y2="4" stroke={s.dashed ? 'var(--color-text-subtle)' : 'var(--color-text)'} strokeWidth="3" strokeDasharray={s.dashed ? '6 4' : undefined} /></svg>
            {s.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
