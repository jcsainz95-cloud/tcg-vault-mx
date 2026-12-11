/** Mini-gráfica del periodo (decorativa: el valor y la variación van en texto junto a ella). Solo geometría; los datos son del servidor. */
export function Spark({ values, tone = 'ink' }: { values: number[]; tone?: 'ink' | 'attention' }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const W = 200;
  const H = 40;
  const y = (v: number) => (max === min ? H / 2 : H - 4 - ((v - min) / (max - min)) * (H - 8));
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * (W - 8) + 2},${y(v)}`);
  const last = pts[pts.length - 1].split(',');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden focusable="false" className={`h-10 w-full ${tone === 'attention' ? 'text-accent' : 'text-text'}`}>
      <polyline points={pts.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r="2.5" fill="currentColor" />
    </svg>
  );
}
