/**
 * # Diagnóstico de §BUSCADOR (API_CONTRACT_BUSCADOR §5, BUS-19) — «¿por qué dieron 0 gengar/eevee/…?». SOLO LECTURA.
 *
 * ```bash
 * cd backend && DATABASE_URL=… npx ts-node scripts/buscador-diagnostico-misses.ts                       # búsquedas sin resultado de los últimos 30 días
 * cd backend && DATABASE_URL=… npx ts-node scripts/buscador-diagnostico-misses.ts --terms=gengar,eevee   # términos concretos
 * cd backend && DATABASE_URL=… npx ts-node scripts/buscador-diagnostico-misses.ts --days=60 --limit=300
 * cd backend && DATABASE_URL=<producción> npx ts-node scripts/buscador-diagnostico-misses.ts --remote    # --remote es OBLIGATORIO si el host no es local
 * ```
 *
 * **Qué hace.** Por cada término con búsqueda sin resultado (`SearchNoResultDaily`), compara los DÍAS con 0 contra el alta de las piezas
 * que coinciden con ese Pokémon (`InventoryItem.firstListedAt`, o `createdAt` si es nulo; singles de plataforma) y lo clasifica:
 *  - **C1** todos los días con 0 son ANTERIORES al alta (o nunca hubo pieza) ⇒ la búsqueda estuvo bien (no había stock).
 *  - **C2** hay días con 0 POSTERIORES al alta y la pieza estaba viva ese día ⇒ defecto de búsqueda (reproducir: mayúsculas, acentos, filtros).
 *  - **I** indeterminado: el único día con 0 es el MISMO día del alta (el dato es diario), o el término no trae días con datos.
 *  - **C3** (bandera aparte, no excluyente): hoy tiene ≥ 1 pieza vendible; el reporte «Demanda sin stock» anterior lo mostraba como hueco
 *    porque no cruzaba el stock (§4 del contrato). Cuenta aunque su causa de los 0 sea C1.
 * Reporta `k/N` por clase (N = términos con ≥ 1 día con 0). «Pieza viva ese día» es una APROXIMACIÓN: alta ≤ día y (hoy a la venta, o
 * su `updatedAt` es posterior a ese día); no hay historial de ventanas sin stock.
 *
 * **Solo lectura:** una transacción `READ ONLY` (Postgres rechaza cualquier escritura) y solo `SELECT`. La URL de la base NUNCA se imprime.
 * No corre en el despliegue ni en CI. Quién lo corre: devops/dueño. Salida: JSON. Código: 0 bien · 1 error · 64 uso.
 */
import { PrismaClient, Prisma } from '@prisma/client';
import { tcgFold } from '../src/common/card-fuzzy';
import { CardNameMatcherService } from '../src/modules/catalog/card-name-matcher.service';

export type MissClass = 'C1' | 'C2' | 'I';
export interface PieceLite {
  firstListedDay: string; // YYYY-MM-DD (CDMX)
  liveNow: boolean;
  updatedDay: string;
}
export interface TermVerdict {
  term: string;
  missDays: number;
  firstMissDay: string | null;
  lastMissDay: string | null;
  people: number;
  matchedName: string | null;
  pieces: number;
  firstListedDay: string | null;
  sellableNow: number;
  klass: MissClass;
  c3: boolean;
  /** El matcher falló (p. ej. sin pg_trgm): `matchedName` no es de fiar y el patrón cayó al texto crudo. */
  matcherError: boolean;
  /** Días con 0 posteriores al alta con pieza viva (solo C2). */
  defectDays: string[];
}
export interface DiagnosisReport {
  generatedAt: string;
  windowDays: number;
  N: number;
  C1: string;
  C2: string;
  C3: string;
  I: string;
  terms: TermVerdict[];
}

/** PURA: clasifica un término dadas sus fechas. */
export function classifyTerm(missDays: string[], pieces: PieceLite[]): { klass: MissClass; defectDays: string[]; firstListedDay: string | null } {
  if (missDays.length === 0) return { klass: 'I', defectDays: [], firstListedDay: null };
  const days = [...missDays].sort();
  if (pieces.length === 0) return { klass: 'C1', defectDays: [], firstListedDay: null }; // nunca hubo pieza: la búsqueda estuvo bien
  const alta = pieces.map((p) => p.firstListedDay).sort()[0];
  const live = (day: string) => pieces.some((p) => p.firstListedDay < day && (p.liveNow || p.updatedDay > day));
  const defectDays = days.filter((d) => d > alta && live(d));
  if (defectDays.length > 0) return { klass: 'C2', defectDays, firstListedDay: alta };
  if (days.some((d) => d === alta)) return { klass: 'I', defectDays: [], firstListedDay: alta };
  return { klass: 'C1', defectDays: [], firstListedDay: alta };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const mxDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(d);
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function diagnose(
  db: PrismaClient,
  opts: { terms?: string[]; days?: number; limit?: number; now?: Date } = {},
): Promise<DiagnosisReport> {
  const now = opts.now ?? new Date();
  const days = opts.days ?? 30;
  const limit = Math.min(opts.limit ?? 200, 1000);
  const from = new Date(Date.parse(`${ymd(now)}T00:00:00.000Z`) - (days - 1) * 86_400_000);
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const matcher = new CardNameMatcherService(tx as unknown as never);
      const wanted = opts.terms?.map((t) => t.trim().toLowerCase()).filter(Boolean);
      const missRows = await tx.searchNoResultDaily.findMany({
        where: { day: { gte: from }, ...(wanted ? { termNormalized: { in: wanted } } : {}) },
        select: { termNormalized: true, day: true, people: true },
      });
      const byTerm = new Map<string, { days: string[]; people: number }>();
      for (const r of missRows) {
        const e = byTerm.get(r.termNormalized) ?? { days: [], people: 0 };
        e.days.push(ymd(r.day));
        e.people += r.people;
        byTerm.set(r.termNormalized, e);
      }
      let termList = wanted ?? [...byTerm.entries()].sort((a, b) => b[1].people - a[1].people).map(([t]) => t).slice(0, limit);
      termList = [...new Set(termList)];
      const verdicts: TermVerdict[] = [];
      for (const term of termList) {
        const miss = byTerm.get(term) ?? { days: [], people: 0 };
        let matchedName: string | null = null;
        let matcherError = false;
        try {
          matchedName = (await matcher.resolve(term)).name;
        } catch (e) {
          matcherError = true; // sin pg_trgm/tcg_fold: se cae al texto tal cual, pero SE REPORTA (no se traga en silencio)
          process.stderr.write(`aviso: el matcher falló para un término (${e instanceof Error ? e.constructor.name : 'error'}); se usa el texto tal cual\n`);
        }
        const pattern = `%${escapeLike(tcgFold(matchedName ?? term))}%`;
        const rows = await tx.$queryRaw<{ first_listed: Date; status: string; owner: string; updated: Date }[]>(Prisma.sql`
          SELECT COALESCE(i."firstListedAt", i."createdAt") AS first_listed, i."status"::text AS status, i."ownerType"::text AS owner, i."updatedAt" AS updated
            FROM "InventoryItem" i JOIN "Card" c ON c."id" = i."cardId"
           WHERE i."ownerType"::text = 'platform' AND i."productType"::text <> 'sealed' AND tcg_fold(c."name") LIKE ${pattern}
           LIMIT 5000`);
        const pieces: PieceLite[] = rows.map((r) => ({ firstListedDay: mxDay(r.first_listed), liveNow: r.status === 'listed', updatedDay: mxDay(r.updated) }));
        const missDays = [...new Set(miss.days)];
        const c = classifyTerm(missDays, pieces);
        const sellableNow = pieces.filter((p) => p.liveNow).length;
        const sorted = [...missDays].sort();
        verdicts.push({
          term,
          missDays: missDays.length,
          firstMissDay: sorted[0] ?? null,
          lastMissDay: sorted[sorted.length - 1] ?? null,
          people: miss.people,
          matchedName,
          pieces: pieces.length,
          firstListedDay: c.firstListedDay,
          sellableNow,
          klass: c.klass,
          c3: sellableNow > 0 && missDays.length > 0,
          matcherError,
          defectDays: c.defectDays,
        });
      }
      const scored = verdicts.filter((v) => v.missDays > 0);
      const N = scored.length;
      const k = (f: (v: TermVerdict) => boolean) => `${scored.filter(f).length}/${N}`;
      return { generatedAt: now.toISOString(), windowDays: days, N, C1: k((v) => v.klass === 'C1'), C2: k((v) => v.klass === 'C2'), C3: k((v) => v.c3), I: k((v) => v.klass === 'I'), terms: verdicts };
    },
    { maxWait: 5000, timeout: 120_000 },
  );
}

function arg(name: string): string | undefined {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a?.slice(name.length + 3);
}

async function main(): Promise<number> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    process.stderr.write('Falta DATABASE_URL.\n');
    return 64;
  }
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    process.stderr.write('DATABASE_URL no es una URL válida.\n');
    return 64;
  }
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
  if (!local && !process.argv.includes('--remote')) {
    process.stderr.write('La base no es local: repite con --remote si de verdad quieres leerla (solo lectura).\n');
    return 64;
  }
  const db = new PrismaClient();
  try {
    const terms = arg('terms')?.split(',');
    const report = await diagnose(db, { terms, days: arg('days') ? Number(arg('days')) : undefined, limit: arg('limit') ? Number(arg('limit')) : undefined });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return 0;
  } catch (e) {
    process.stderr.write(`Error: ${e instanceof Error ? e.constructor.name : 'desconocido'}\n`);
    return 1;
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  void main().then((code) => process.exit(code));
}
