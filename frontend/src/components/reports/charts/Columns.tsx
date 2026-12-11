import { cn } from '@/lib/cn';

/**
 * Columnas por periodo (mes/trimestre/día de la semana…). `hatched` = periodo en curso (rayado, además del rótulo «a la fecha»).
 * Cada columna escribe su valor; el largo es solo geometría. `marker` dibuja una raya horizontal (p. ej. los días «parados»).
 */
export interface ColumnGroup {
  id: string;
  label: string;
  values: number[];
  texts: string[];
  hatched?: boolean;
  tone?: 'ink' | 'attention' | 'muted';
}
export function Columns({ groups, seriesNames, ariaLabel, height = 150 }: { groups: ColumnGroup[]; seriesNames?: string[]; ariaLabel: string; height?: number }) {
  const m = Math.max(1, ...groups.flatMap((g) => g.values));
  const shade = ['bg-text', 'bg-subtle'];
  return (
    <figure className="m-0" data-testid="chart-columns">
      <div role="img" aria-label={ariaLabel} className="flex items-end gap-1.5 overflow-x-auto pb-1" style={{ minHeight: height + 40 }}>
        {groups.map((g) => (
          <div key={g.id} className="flex min-w-[34px] flex-1 flex-col items-stretch gap-1" data-hatched={g.hatched ? 'true' : 'false'}>
            <div className="flex items-end justify-center gap-0.5" style={{ height }}>
              {g.values.map((v, i) => (
                <div key={i} className="flex min-w-0 flex-1 flex-col items-center justify-end">
                  <span className="tabular mb-0.5 font-mono text-[10px] leading-none text-muted">{g.texts[i]}</span>
                  <span
                    className={cn('block w-full', g.tone === 'attention' ? 'bg-accent' : shade[i % shade.length])}
                    style={{ height: `${Math.max(1, (Math.max(0, v) / m) * (height - 18))}px`, ...(g.hatched ? { backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 3px, var(--color-surface) 3px 5px)' } : {}) }}
                  />
                </div>
              ))}
            </div>
            <span className="text-center text-[11px] leading-tight text-muted">{g.label}</span>
          </div>
        ))}
      </div>
      {seriesNames && seriesNames.length > 1 && (
        <figcaption className="flex gap-4 text-xs text-muted">
          {seriesNames.map((n, i) => (
            <span key={n} className="inline-flex items-center gap-1.5"><span className={cn('inline-block h-2.5 w-2.5', shade[i % shade.length])} aria-hidden />{n}</span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

/** Cascada horizontal: cada paso arranca donde terminó el anterior; lo que resta va punteado en texto («−»). */
export interface WaterfallStep {
  id: string;
  label: string;
  from: number;
  to: number;
  text: string;
  kind: 'total' | 'minus' | 'plus';
}
export function Waterfall({ steps, ariaLabel }: { steps: WaterfallStep[]; ariaLabel: string }) {
  const m = Math.max(1, ...steps.flatMap((s) => [s.from, s.to]));
  return (
    <ul role="img" aria-label={ariaLabel} data-testid="chart-waterfall" className="m-0 flex list-none flex-col gap-1.5 p-0">
      {steps.map((s) => {
        const lo = Math.min(s.from, s.to);
        const hi = Math.max(s.from, s.to);
        return (
          <li key={s.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[30%_1fr_auto]">
            <span className="max-sm:col-span-2">{s.label}</span>
            <span className="relative h-4 bg-border" aria-hidden>
              <span className={cn('absolute inset-y-0 block', s.kind === 'total' ? 'bg-text' : s.kind === 'minus' ? 'bg-accent' : 'bg-subtle')} style={{ left: `${(lo / m) * 100}%`, width: `${Math.max(0.5, ((hi - lo) / m) * 100)}%` }} />
            </span>
            <span className="tabular text-right font-mono text-xs">{s.text}</span>
          </li>
        );
      })}
    </ul>
  );
}
