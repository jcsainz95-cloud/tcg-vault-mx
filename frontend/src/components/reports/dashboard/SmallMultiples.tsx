'use client';

import type { Change } from '@/lib/reports/dashboard/format';
import { ChangeText } from './parts';

export interface Multiple {
  id: string;
  name: string;
  valueText: string;
  /** Solo si el SERVIDOR manda la variación de esa pieza; si no, `note` dice cuánto era antes. */
  change?: Change | null;
  note?: string;
  series: (number | null)[];
}

/** Mini gráficas en la MISMA escala: se ve cuál pesa y cuál crece. Tocar una filtra todo el tablero. */
export function SmallMultiples({ items, inProgress, selected, onPick }: { items: Multiple[]; inProgress: boolean[]; selected: string | null; onPick?: (id: string) => void }) {
  const max = Math.max(1e-9, ...items.flatMap((i) => i.series.map((v) => v ?? 0)));
  return (
    <div className="dash-multiples">
      {items.map((it) => {
        const w = 100 / Math.max(it.series.length, 1);
        const body = (
          <>
            <span className="dash-multiple-name">{it.name}</span>
            <b>{it.valueText}</b>
            {it.change !== undefined && <ChangeText change={it.change} />}
            {it.note && <span className="dash-multiple-note">{it.note}</span>}
            <svg width="100%" height="70" viewBox="0 0 100 70" preserveAspectRatio="none" aria-hidden="true">
              {it.series.map((v, i) => (
                <rect key={i} className={`dash-bar ${inProgress[i] ? 'fill-data-soft-bar' : 'fill-data'}`} x={w * i + w * 0.12} width={w * 0.76} y={70 - (68 * Math.max(v ?? 0, 0)) / max} height={v == null ? 0 : Math.max(0.6, (68 * Math.max(v, 0)) / max)} />
              ))}
            </svg>
          </>
        );
        return onPick ? (
          <button key={it.id} type="button" data-testid={`multiple-${it.id}`} aria-pressed={selected === it.id} className={selected && selected !== it.id ? 'dash-dim' : undefined} onClick={() => onPick(it.id)}>
            {body}
          </button>
        ) : (
          <div key={it.id} data-testid={`multiple-${it.id}`}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
