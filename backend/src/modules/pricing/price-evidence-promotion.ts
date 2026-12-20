/**
 * price-evidence-promotion.ts — §PRECIO-EVIDENCIA L1: la vigilancia que decide la autopromoción `shadow → on` (EV-S5, QA H1/H2). Solo lecturas sobre lo que la
 * propia corrida REGISTRÓ (`PriceEvidence`, `PriceReference`); la escritura (marcas, correo, ajuste) la hace el servicio.
 *
 * BASE DE COBERTURA («corrida válida» = cubrió ≥ 90 % de lo que el job diario debía cubrir): filas producto×acabado con referencia `tcgcsv_singles`
 * vigente por FECHA EFECTIVA `COALESCE(evidenceDate, capturedDate)` en los últimos 4 días UTC (el escritor es escritura-si-cambia: lo cubierto hoy
 * avanza su `evidenceDate`; una fila que el job dejó de ver envejece y sale sola del denominador). Numerador = filas de `PriceEvidence` con
 * `capturedDate` = ese día. Un set suelto cubre una fracción mínima ⇒ no cuenta.
 */
import type { PrismaService } from '../../prisma/prisma.service';
import { classifyLocal, effectiveClass, emittedReference, isCutVerdict } from './price-evidence';

export const MIN_COVERAGE_PCT = 90;
export const COVERAGE_WINDOW_DAYS = 4;
const PAGE = 5000;

export type WatchReason = 'suspects_over_cap' | 'non_suspect_change' | 'emits_over_market';

const dayStart = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** Numerador y denominador de la cobertura del día (declarados en `AuditLog pricing.evidence_run`). */
export async function coverageOf(prisma: PrismaService, day: string): Promise<{ covered: number; expected: number }> {
  const covered = await prisma.priceEvidence.count({ where: { capturedDate: dayStart(day) } });
  // PPT-22-EXEMPT: solo CUENTA pares (producto, acabado) de `tcgcsv_singles` para la cobertura; no lee ni usa ningún precio.
  const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*)::bigint AS n FROM (
      SELECT DISTINCT "cardProductId", "finish" FROM "PriceReference"
      WHERE "source" = 'tcgcsv_singles' AND "cardProductId" IS NOT NULL AND "productType" = 'raw' AND "isManualOverride" = false
        AND COALESCE("evidenceDate", "capturedDate") >= (${day}::date - ${COVERAGE_WINDOW_DAYS}::int)
        AND COALESCE("evidenceDate", "capturedDate") <= ${day}::date
    ) t`;
  return { covered, expected: Number(n) };
}

export const coverageValid = (c: { covered: number; expected: number }): boolean => c.expected > 0 && c.covered * 100 >= MIN_COVERAGE_PCT * c.expected;

/**
 * La condición de promoción medida sobre lo REGISTRADO ese día: toda fila que cambiaría es `sospechosa` (recalculada con las cifras guardadas) con veredicto de
 * corte y lo que emitiría no supera su market; las demás filas no cambian; total de filas de corte ≤ `maxSuspects`. Vacío ⇒ se puede promover.
 */
export async function watchViolations(prisma: PrismaService, day: string, maxSuspects: number): Promise<{ reasons: WatchReason[]; cutRows: number }> {
  const reasons = new Set<WatchReason>();
  let cutRows = 0;
  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.priceEvidence.findMany({
      where: { capturedDate: dayStart(day) },
      orderBy: { id: 'asc' },
      take: PAGE,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (rows.length === 0) break;
    for (const r of rows) {
      const cls = classifyLocal({ marketCents: r.marketUsdCents, lowCents: r.lowUsdCents, midCents: r.midUsdCents, highCents: r.highUsdCents } as never);
      if (isCutVerdict(r.verdict)) {
        cutRows += 1;
        // Clase EFECTIVA: una fila de corte sin `high` guardado (la ausencia del dato no la absolvió) cuenta como sospechosa; sigue contando en `cutRows` y en `emits_over_market`.
        const effective = effectiveClass({ marketCents: r.marketUsdCents, lowCents: r.lowUsdCents, midCents: r.midUsdCents, highCents: r.highUsdCents } as never, r.verdict);
        if (effective !== 'sospechosa') reasons.add('non_suspect_change');
        const emitted = emittedReference(r.verdict, r.marketUsdCents, r.midUsdCents);
        const over = (n: number | null): boolean => n != null && n > r.marketUsdCents;
        // Lo que se emitiría (referencia) o se ofrecería/ancla (compra, venta propia) jamás supera el market del día.
        if (over(emitted) || over(r.buyAnchorUsdCents) || over(r.sellOwnAnchorUsdCents) || (r.midUsdCents != null && r.midUsdCents > r.marketUsdCents && emitted !== r.marketUsdCents)) reasons.add('emits_over_market');
      } else if (r.verdict === 'coherente' || r.verdict === 'mercado_bajo') {
        // Una fila no sospechosa jamás cambia: sus anclas son el market y su clase local coincide con el veredicto.
        const same = (r.verdict === 'coherente' && cls === 'coherente') || (r.verdict === 'mercado_bajo' && cls === 'mercado_bajo');
        if (!same || (r.buyAnchorUsdCents != null && r.buyAnchorUsdCents !== r.marketUsdCents) || (r.sellOwnAnchorUsdCents != null && r.sellOwnAnchorUsdCents !== r.marketUsdCents)) reasons.add('non_suspect_change');
      }
    }
    cursor = rows[rows.length - 1].id;
    if (rows.length < PAGE) break;
  }
  if (cutRows > maxSuspects) reasons.add('suspects_over_cap');
  return { reasons: [...reasons], cutRows };
}

/** Motivos por los que una corrida de vigilancia no cuenta y que delatan un criterio de cobertura mal calibrado (no un fusible ni otro modo). */
export const COVERAGE_REASONS: readonly string[] = ['cobertura_baja', 'sin_base'];

/**
 * C2 — inicio de la RACHA de días seguidos (terminando en `day`) que no contaron por cobertura/base. Devuelve `null` si hoy no es de esos o la racha
 * es de 1 día; si no, el primer día de la racha (la llave de la alarma: UNA por racha, no una diaria). `results`: día → motivo (null = válida).
 */
export function coverageStreakStart(results: ReadonlyMap<string, string | null>, day: string): string | null {
  const prev = (d: string): string => new Date(new Date(`${d}T00:00:00.000Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  const bad = (d: string): boolean => {
    const r = results.get(d);
    return typeof r === 'string' && COVERAGE_REASONS.includes(r);
  };
  if (!bad(day)) return null;
  let start = day;
  let n = 1;
  while (bad(prev(start)) && n < 400) {
    start = prev(start);
    n += 1;
  }
  return n >= 2 ? start : null;
}
