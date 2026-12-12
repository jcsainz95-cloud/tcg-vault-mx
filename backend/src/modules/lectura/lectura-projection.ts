/**
 * lectura-projection.ts — proyecciones PURAS de §LECTURA (API_CONTRACT_LECTURA §2). Cero fórmulas: solo recortan/renombran lo que
 * ya calcularon los servicios del panel. ⛔ Cero datos personales: sin notas libres ni ids.
 */
import { BusinessException } from '../../common/business.exception';
import { daysBetween } from '../sales-analytics/sales-period';
import { isYmd } from '../spend-alerts/mx-day';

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

/**
 * LEC-S4: cada parámetro es UN solo texto. `from[]=…`, `from=a&from=b` o `from[x]=…` llegan como arreglo/objeto ⇒ 400
 * `VALIDATION_ERROR` (nunca se «elige uno» ni se pasa un no-texto a los servicios del panel). Se lee de `req.query` CRUDO: el
 * `ValidationPipe` global (`transform`) ya habría convertido `['a']` en `'a'` y `['a','b']` en `'a,b'` antes del handler.
 */
export function singleQuery(params: Record<string, unknown>): void {
  for (const [field, v] of Object.entries(params)) {
    if (v !== undefined && typeof v !== 'string') throw BusinessException.badRequest('VALIDATION_ERROR', `${field} must be a single value`, { field });
  }
}

/** LEC-S3: tope de días por consulta en las tres rutas. */
export const LECTURA_MAX_DAYS = 400;

/** `from`/`to` ya forma `YYYY-MM-DD` válida y más de 400 días (inclusivos) ⇒ 400. Lo demás lo valida el servicio del panel. */
export function assertRangeCap(from: unknown, to: unknown): void {
  if (typeof from !== 'string' || typeof to !== 'string' || !isYmd(from) || !isYmd(to)) return;
  if (daysBetween(from, to) + 1 > LECTURA_MAX_DAYS) throw BusinessException.badRequest('VALIDATION_ERROR', `period longer than ${LECTURA_MAX_DAYS} days`, { field: 'from' });
}
