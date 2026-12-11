import { cn } from '@/lib/cn';

/** Barras horizontales (no dependen del ancho: celular y escritorio). El valor SIEMPRE va en texto al lado de la barra. */
export interface BarRow {
  id: string;
  label: string;
  sub?: string;
  /** magnitud para el largo de la barra (≥ 0) */
  value: number;
  text: string;
  tone?: 'ink' | 'attention' | 'muted';
}
const FILL = { ink: 'bg-text', attention: 'bg-accent', muted: 'bg-subtle' } as const;

export function HBars({ rows, ariaLabel, max, markerAt, markerLabel }: { rows: BarRow[]; ariaLabel: string; max?: number; markerAt?: number; markerLabel?: string }) {
  const m = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul role="img" aria-label={ariaLabel} data-testid="chart-hbars" className="m-0 flex list-none flex-col gap-2 p-0">
      {rows.map((r) => (
        <li key={r.id} className="grid grid-cols-[minmax(0,34%)_1fr_auto] items-center gap-x-3 gap-y-0.5 text-sm max-sm:grid-cols-[1fr_auto]">
          <span className="min-w-0 break-words max-sm:col-span-2">
            {r.label}
            {r.sub && <span className="block text-xs text-muted">{r.sub}</span>}
          </span>
          <span className="relative h-4 bg-border" aria-hidden>
            <span className={cn('absolute inset-y-0 left-0 block', FILL[r.tone ?? 'ink'])} style={{ width: `${Math.min(100, (Math.max(0, r.value) / m) * 100)}%` }} />
            {markerAt != null && <span className="absolute inset-y-[-3px] w-0.5 bg-text" style={{ left: `${Math.min(100, (markerAt / m) * 100)}%` }} title={markerLabel} />}
          </span>
          <span className="tabular text-right font-mono text-xs">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** Barras pareadas por fila: gris = una parte, negra = otra (leyenda en texto; cada barra con su % escrito). */
export interface PairedRow {
  id: string;
  label: string;
  sub?: string;
  a: number;
  aText: string;
  b: number;
  bText: string;
  total: string;
}
export function PairedBars({ rows, ariaLabel }: { rows: PairedRow[]; ariaLabel: string }) {
  const m = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.a), Math.abs(r.b)]));
  return (
    <ul role="img" aria-label={ariaLabel} data-testid="chart-paired" className="m-0 flex list-none flex-col gap-3 p-0">
      {rows.map((r) => (
        <li key={r.id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm sm:grid-cols-[30%_1fr_auto]">
          <span className="min-w-0 max-sm:col-span-2">
            {r.label}
            {r.sub && <span className="block text-xs text-muted">{r.sub}</span>}
          </span>
          <span className="flex min-w-0 flex-col gap-1">
            <span className="flex items-center gap-2"><span className="block h-3 bg-subtle" style={{ width: `${(Math.max(0, r.a) / m) * 70}%` }} aria-hidden /><span className="font-mono text-xs text-muted">{r.aText}</span></span>
            <span className="flex items-center gap-2"><span className="block h-3 bg-text" style={{ width: `${(Math.max(0, r.b) / m) * 70}%` }} aria-hidden /><span className="font-mono text-xs font-bold">{r.bText}</span></span>
          </span>
          <span className="tabular self-center text-right font-mono text-xs">{r.total}</span>
        </li>
      ))}
    </ul>
  );
}

/** Barra de avance con raya en la meta: «actual / meta» y el % van ESCRITOS (la barra es decorativa; el grupo que la contiene lleva el `aria-label`). */
export function GoalBar({ label, current, target, text, pctText }: { label: string; current: number; target: number; text: string; pctText: string }) {
  const full = Math.max(target, current, 1);
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[28%_1fr_auto]" data-testid="goal-bar">
      <span className="max-sm:col-span-2">{label}</span>
      <span className="relative h-4 bg-border" aria-hidden>
        <span className="absolute inset-y-0 left-0 block bg-text" style={{ width: `${(current / full) * 100}%` }} />
        <span className="absolute inset-y-[-3px] w-0.5 bg-text" style={{ left: `${(target / full) * 100}%` }} />
      </span>
      <span className="tabular text-right font-mono text-xs">{text}<span className="block text-muted">{pctText}</span></span>
    </div>
  );
}
