/**
 * card-name-matcher.service.ts — §BUSCADOR (API_CONTRACT_BUSCADOR §1). UNA implementación de «¿a qué nombre de carta se refiere este texto?»
 * que usan `search-assist` (en vivo) y `demand-match` (job diario). Solo lectura sobre `Card`; sin stock (eso lo cruza quien llama).
 *
 * Orden: (1) subcadena de NOMBRE con el plegado `tcg_fold` (índice GIN trigram); (2) solo si dio 0, difuso: candidatos `%>` (= `q <% nombre`, word_similarity; con la COLUMNA a la izquierda para que el planner use el GIN)
 * + re-rank Damerau-Levenshtein en la app (`common/card-fuzzy.ts`). Todo parametrizado (`Prisma.sql`); sin regex ni `LIKE` con texto crudo:
 * las palabras salen de `parseCardQuery` (solo [a-z0-9]) y los patrones de `cardsByNames` escapan `\`, `%` y `_`.
 * `statement_timeout` 500 ms y `LIMIT` en cada consulta. Si pg_trgm/unaccent no existen la consulta lanza y quien llama degrada.
 */
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { parseCardQuery } from '../../common/card-search';
import { chooseFuzzy, rankFuzzy, representativeSpecies, speciesKey, squash, tcgFold } from '../../common/card-fuzzy';

export const MATCHER_STATEMENT_TIMEOUT_MS = 500;
export const MATCHER_CANDIDATES = 50;
export const MATCHER_NAMES_CAP = 300;
export const MATCHER_CARDS_PER_NAME = 500;
// El trigram es SOLO un prefiltro de candidatos (contrato §1): umbral bajo para no perder transposiciones («gnegar» da 0.2857);
// la compuerta de aceptación es Damerau-Levenshtein con sus umbrales por longitud (`common/card-fuzzy.ts`).
const WORD_SIMILARITY_THRESHOLD = '0.2';

export interface NameResolution {
  /** `exact`: el texto es subcadena de nombres de UN solo Pokémon; `fuzzy`: ganó un nombre por distancia; `ambiguous`: varios o empate. */
  kind: 'exact' | 'fuzzy' | 'ambiguous' | 'none';
  /** Nombre EXACTO del catálogo (solo `exact` y `fuzzy`). */
  name: string | null;
  /** Nombres exactos para los chips (solo `ambiguous`), sin ordenar por stock (lo hace quien llama). Máx. 6. */
  alternatives: string[];
}
const NONE: NameResolution = { kind: 'none', name: null, alternatives: [] };

/** Palabras de nombre del texto (plegadas) o `null` si no es un nombre (vacío, solo números o con una palabra solo de dígitos). */
export function nameWordsOf(raw: string | undefined | null): string[] | null {
  const p = parseCardQuery(raw);
  if (!p || p.noUsableWords || p.total !== null) return null;
  if (p.words.some((w) => /^\d+$/.test(w))) return null;
  if (squash(p.words.join('')).length < 3) return null; // «a», «ex»: no son un nombre (y la subcadena traería media tabla)
  return p.words;
}

/** Familia de un nombre respecto al texto: la primera palabra del nombre que contiene la primera palabra buscada. */
function familyOf(name: string, firstWord: string): string {
  const words = tcgFold(name).split(/[^a-z0-9]+/).filter(Boolean);
  return words.find((w) => w.includes(firstWord)) ?? words[0] ?? '';
}

@Injectable()
export class CardNameMatcherService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CardNameMatcherService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** BUS-S4: humo al arrancar — avisa (nunca lanza) si faltan `tcg_fold` o `pg_trgm`: el difuso quedaría muerto sin alarma. */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const [r] = await this.prisma.$queryRaw<{ fn: boolean; trgm: boolean }[]>`
        SELECT to_regprocedure('tcg_fold(text)') IS NOT NULL AS fn, EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') AS trgm`;
      if (!r?.fn || !r?.trgm) this.logger.warn(`buscador: falta ${!r?.fn ? 'tcg_fold()' : ''}${!r?.fn && !r?.trgm ? ' y ' : ''}${!r?.trgm ? 'pg_trgm' : ''}; search-assist responderá none (revisar la migración 20261222100000)`);
    } catch {
      this.logger.warn('buscador: no se pudo comprobar tcg_fold/pg_trgm al arrancar');
    }
  }

  /** Resuelve el texto a un nombre del catálogo. Lanza si la BD/extensión falla (quien llama degrada o reintenta). */
  async resolve(raw: string | undefined | null): Promise<NameResolution> {
    const words = nameWordsOf(raw);
    if (!words) return NONE;
    const rows = await this.run((tx) => {
      const conds = Prisma.join(
        words.map((w) => Prisma.sql`tcg_fold("name") LIKE ${`%${w}%`}`),
        ' AND ',
      );
      return tx.$queryRaw<{ name: string; n: number }[]>(
        Prisma.sql`SELECT "name", count(*)::int AS n FROM "Card" WHERE ${conds} GROUP BY "name" LIMIT ${MATCHER_NAMES_CAP}`,
      );
    });
    if (rows.length > 0) return this.fromSubstring(words, rows);
    return this.fuzzy(words.join(' '));
  }

  private fromSubstring(words: string[], rows: { name: string; n: number }[]): NameResolution {
    const q = words.join(' ');
    // I-3 / B-3: la ESPECIE cuyo plegado IGUALA lo escrito gana sobre las que lo contienen («Mew» sobre «Mewtwo», «Abra» sobre «Kadabra»);
    // el nombre que se muestra es la especie («Zeraora»), no la carta completa más corta («Zeraora V»).
    const qKey = squash(q);
    const equal = rows.filter((r) => speciesKey(r.name) === qKey).map((r) => r.name);
    if (equal.length > 0) return { kind: 'exact', name: representativeSpecies(equal), alternatives: [] };
    const families = new Map<string, { name: string; n: number }[]>();
    for (const r of rows) {
      const f = familyOf(r.name, words[0]);
      families.set(f, [...(families.get(f) ?? []), r]);
    }
    const pick = (list: { name: string; n: number }[]): string => representativeSpecies(list.map((r) => r.name));
    if (families.size === 1) return { kind: 'exact', name: pick(rows), alternatives: [] };
    const alternatives = [...new Set([...families.values()].map(pick))].sort().slice(0, 6);
    return { kind: 'ambiguous', name: null, alternatives };
  }

  private async fuzzy(q: string): Promise<NameResolution> {
    if (squash(q).length < 4) return NONE;
    const rows = await this.run((tx) =>
      tx.$queryRaw<{ name: string }[]>(Prisma.sql`
        SELECT "name" FROM "Card"
         WHERE tcg_fold("name") %> tcg_fold(${q}::text)
         GROUP BY "name"
         ORDER BY max(word_similarity(tcg_fold(${q}::text), tcg_fold("name"))) DESC, "name"
         LIMIT ${MATCHER_CANDIDATES}`),
    );
    const groups = rankFuzzy(q, rows.map((r) => r.name));
    const choice = chooseFuzzy(q, groups);
    if (choice.kind === 'winner') return { kind: 'fuzzy', name: representativeSpecies(choice.group.names), alternatives: [] };
    if (choice.kind === 'tie') {
      return { kind: 'ambiguous', name: null, alternatives: [...new Set(choice.groups.map((g) => representativeSpecies(g.names)))].slice(0, 6) };
    }
    return NONE;
  }

  /**
   * Cartas del catálogo cuyo nombre CONTIENE cada nombre dado (mismo criterio de «Pokémon» que la subcadena): `Map<nombre, cardIds>`.
   * Una sola consulta con LATERAL (índice trigram por nombre), ≤ 500 cartas por nombre.
   */
  async cardsByNames(names: string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    const uniq = [...new Set(names)].slice(0, MATCHER_NAMES_CAP);
    if (uniq.length === 0) return out;
    const rows = await this.run((tx) =>
      tx.$queryRaw<{ name: string; id: string }[]>(Prisma.sql`
        SELECT n.name AS name, c.id AS id
          FROM unnest(${uniq}::text[]) AS n(name)
          CROSS JOIN LATERAL (
            SELECT "id" FROM "Card"
             WHERE tcg_fold("name") LIKE '%' || replace(replace(replace(tcg_fold(n.name), '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%'
               AND (' ' || btrim(regexp_replace(tcg_fold("name"), '[^a-z0-9]+', ' ', 'g')) || ' ')
                   LIKE '% ' || replace(replace(replace(btrim(regexp_replace(tcg_fold(n.name), '[^a-z0-9]+', ' ', 'g')), '\\', '\\\\'), '%', '\\%'), '_', '\\_') || ' %'
             LIMIT ${MATCHER_CARDS_PER_NAME}) c`),
    );
    for (const r of rows) out.set(r.name, [...(out.get(r.name) ?? []), r.id]);
    return out;
  }

  /** Consulta de solo lectura con `statement_timeout` y umbral de similitud locales a la transacción. */
  private run<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    // BUS-S1: si ya recibimos un cliente de TRANSACCIÓN (sin `$transaction`, p. ej. el script de diagnóstico en READ ONLY), se usa tal cual:
    // `set_config(..., true)` vale dentro de la transacción de quien llama.
    const db = this.prisma as unknown as Prisma.TransactionClient & { $transaction?: unknown };
    if (typeof db.$transaction !== 'function') {
      return (async () => {
        await db.$executeRaw`SELECT set_config('statement_timeout', ${String(MATCHER_STATEMENT_TIMEOUT_MS)}, true), set_config('pg_trgm.word_similarity_threshold', ${WORD_SIMILARITY_THRESHOLD}, true)`;
        return fn(db);
      })();
    }
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${String(MATCHER_STATEMENT_TIMEOUT_MS)}, true), set_config('pg_trgm.word_similarity_threshold', ${WORD_SIMILARITY_THRESHOLD}, true)`;
        return fn(tx);
      },
      { maxWait: 1000, timeout: 3000 },
    );
  }
}
