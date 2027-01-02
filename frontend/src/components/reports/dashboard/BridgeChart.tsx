'use client';

import { useWidth } from './useWidth';

export interface BridgeStep {
  id: string;
  label: string;
  /** Posiciones SOLO para dibujar (centavos). */
  from: number;
  to: number;
  text: string;
  kind: 'base' | 'end' | 'up' | 'down';
}

/** Coloca los pasos del puente uno tras otro (geometría del dibujo, no una cifra que se muestre). */
export function chainSteps(start: number, steps: { cents: number }[]): { from: number; to: number }[] {
  let x = start;
  return steps.map((s) => {
    const from = x;
    x = from + s.cents;
    return { from, to: x };
  });
}

function wrap(label: string, chars: number): string[] {
  const words = label.split(' ');
  const first: string[] = [words.shift() ?? ''];
  while (words.length && `${first.join(' ')} ${words[0]}`.length <= chars) first.push(words.shift()!);
  const lines = [first.join(' '), words.join(' ')];
  return lines.map((l) => (l.length > chars ? `${l.slice(0, Math.max(1, chars - 1))}…` : l));
}

export function BridgeChart({ steps, ariaLabel, height = 258 }: { steps: BridgeStep[]; ariaLabel: string; height?: number }) {
  const [ref, width] = useWidth();
  const pb = 40;
  const pt = 22;
  const max = Math.max(1, ...steps.flatMap((s) => [s.from, s.to]));
  const min = Math.min(0, ...steps.flatMap((s) => [s.from, s.to]));
  const y = (v: number) => pt + ((height - pt - pb) * (max - v)) / (max - min);
  const slot = width / Math.max(steps.length, 1);
  const size = slot < 64 ? 11 : 12;
  const chars = Math.max(6, Math.floor(slot / (size * 0.55)));
  return (
    <div ref={ref} className="dash-chart">
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
        <line x1="0" x2={width} y1={y(0)} y2={y(0)} className="stroke-text" />
        {steps.map((s, i) => {
          const x = slot * i + slot * 0.1;
          const top = Math.min(y(s.from), y(s.to));
          const total = s.kind === 'base' || s.kind === 'end';
          return (
            <g key={s.id} data-testid="bridge-step">
              <rect className={`dash-bar fill-step-${s.kind}`} x={x} y={top} width={slot * 0.8} height={Math.max(1.5, Math.abs(y(s.from) - y(s.to)))} />
              {i < steps.length - 1 && <line x1={x + slot * 0.8} x2={x + slot} y1={y(s.to)} y2={y(s.to)} className="dash-step-link" />}
              <text className={total ? 'dash-value' : `dash-change dash-change-${s.kind}`} x={x + slot * 0.4} y={top - 5} textAnchor="middle" fontSize={size}>
                {s.text}
              </text>
              {wrap(s.label, chars).map((line, j) => (
                <text key={j} x={x + slot * 0.4} y={height - 23 + j * 14} textAnchor="middle" fontSize={size}>
                  {line}
                </text>
              ))}
              <rect className="dash-hit" x={slot * i} y={0} width={slot} height={height}>
                <title>{`${s.label}: ${s.text}`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
