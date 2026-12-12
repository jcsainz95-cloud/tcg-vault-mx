/**
 * lectura-projection.ts — proyecciones PURAS de §LECTURA (API_CONTRACT_LECTURA §2). Cero fórmulas: solo recortan/renombran lo que
 * ya calcularon los servicios del panel. ⛔ Cero datos personales: sin notas libres ni ids.
 */

export interface FixedCostBreakdownLike {
  period: { from: string; to: string };
  concepts: Array<{ id: string; name: string; cents: number }>;
  totalCents: number;
}

/** `fixedCosts` de `/lectura/finanzas`: periodo, `{label, cents}` por concepto (nombre del concepto, no su id) y `totalCents`. */
export function projectFixedCosts(b: FixedCostBreakdownLike) {
  return {
    period: { from: b.period.from, to: b.period.to },
    concepts: b.concepts.map((c) => ({ label: c.name, cents: c.cents })),
    totalCents: b.totalCents,
  };
}

export interface TopLike {
  sort: string;
  cards: unknown[];
  sets: unknown[];
  sealed: unknown[];
}

/** `/lectura/mas-vendido`: las tres listas de `top`, recortadas a `limit`. */
export function projectTop(period: unknown, top: TopLike, limit: number) {
  return {
    period,
    sort: top.sort,
    cards: top.cards.slice(0, limit),
    sets: top.sets.slice(0, limit),
    sealed: top.sealed.slice(0, limit),
  };
}

/** `limit` 1-50 (def. 10). `undefined` ⇒ 10; fuera de forma ⇒ `null` (el controller responde 400). */
export function parseTopLimit(raw: unknown): number | null {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) return 10;
  if (typeof raw !== 'string' || !/^\d{1,3}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n >= 1 && n <= 50 ? n : null;
}

/** IP truncada para el listado de accesos: IPv4 ⇒ último octeto fuera; IPv6 ⇒ solo los 3 primeros grupos; otra cosa ⇒ `null`. */
export function truncateIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/i, '');
  const m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(v4);
  if (m) return `${m[1]}.0`;
  if (ip.includes(':')) return `${ip.split(':').slice(0, 3).join(':')}::`;
  return null;
}
