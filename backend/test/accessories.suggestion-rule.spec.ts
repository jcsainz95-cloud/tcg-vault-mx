/**
 * accessories.suggestion-rule.spec.ts — API_CONTRACT §SURTIDO (mitad pura) · PROJECT §6 punto 28, SUR-1/SUR-2.
 *
 *   - categorías por `SHA-256("seed:category")`; dentro, los `suggested` y luego el resto, cada grupo por
 *     `SHA-256("seed:id")`; uno por categoría antes de repetir; corte en N (dial 0..6; 0 apaga).
 */
import { createHash } from 'node:crypto';
import { AccessoryCategory } from '@prisma/client';
import { rankSuggestions, SuggestionCandidate } from '../src/modules/accessories/suggestion-rule';
import { parseSeed, SEED_MAX } from '../src/modules/accessories/accessory-input';

const c = (id: string, category: AccessoryCategory, over: Partial<SuggestionCandidate> = {}): SuggestionCandidate => ({
  id,
  category,
  suggested: false,
  availableQty: 5,
  ...over,
});

const SEEDS = Array.from({ length: 200 }, (_, i) => i);
const ids = (items: SuggestionCandidate[]) => items.map((x) => x.id);
const SURTIDO = [
  c('s1', 'sleeves'),
  c('s2', 'sleeves'),
  c('s3', 'sleeves'),
  c('t1', 'toploaders'),
  c('t2', 'toploaders'),
  c('b1', 'binders'),
  c('b2', 'binders'),
];

describe('§SURTIDO — rankSuggestions (regla pura de «¿Te falta algo?»)', () => {
  it('SUR-1: sleeves, toploaders y binders con N=3 ⇒ uno de cada, con cualquier seed', () => {
    for (const seed of SEEDS) {
      const cats = rankSuggestions(SURTIDO, 3, seed).map((x) => x.category);
      expect([...cats].sort()).toEqual(['binders', 'sleeves', 'toploaders']);
    }
  });

  it('determinista: misma seed, candidatos y N ⇒ misma respuesta, sin importar el orden de entrada', () => {
    for (const seed of SEEDS) {
      expect(ids(rankSuggestions([...SURTIDO].reverse(), 5, seed))).toEqual(ids(rankSuggestions(SURTIDO, 5, seed)));
    }
  });

  it('SUR-2: entre seeds rotan el orden de categorías y el artículo de cada una', () => {
    const first = new Set(SEEDS.map((seed) => rankSuggestions(SURTIDO, 3, seed)[0].category));
    expect([...first].sort()).toEqual(['binders', 'sleeves', 'toploaders']);
    const shown = new Set(SEEDS.flatMap((seed) => ids(rankSuggestions(SURTIDO, 3, seed))));
    expect([...shown].sort()).toEqual(['b1', 'b2', 's1', 's2', 's3', 't1', 't2']);
  });

  it('el orden es el del contrato: SHA-256("seed:category") y SHA-256("seed:id")', () => {
    const h = (s: string) => createHash('sha256').update(s).digest('hex');
    const seed = 12345;
    const cats = ['sleeves', 'toploaders', 'binders'].sort((a, b) => (h(`${seed}:${a}`) < h(`${seed}:${b}`) ? -1 : 1));
    const perCat = cats.map((cat) =>
      ids(SURTIDO.filter((x) => x.category === cat)).sort((a, b) => (h(`${seed}:${a}`) < h(`${seed}:${b}`) ? -1 : 1)),
    );
    const expected = [0, 1, 2].flatMap((round) => perCat.map((q) => q[round])).filter(Boolean);
    expect(ids(rankSuggestions(SURTIDO, 7, seed))).toEqual(expected);
  });

  it('marcados: la categoría rota solo entre ellos; los no marcados entran al agotarse los marcados', () => {
    const cands = [
      c('s1', 'sleeves', { suggested: true }),
      c('s2', 'sleeves', { suggested: true }),
      c('s3', 'sleeves'),
      c('t1', 'toploaders'),
    ];
    const firstSleeve = new Set<string>();
    for (const seed of SEEDS) {
      const two = rankSuggestions(cands, 2, seed);
      firstSleeve.add(two.find((x) => x.category === 'sleeves')!.id);
      const all = ids(rankSuggestions(cands, 4, seed)).filter((id) => id.startsWith('s'));
      expect(all[2]).toBe('s3');
    }
    expect([...firstSleeve].sort()).toEqual(['s1', 's2']);
  });

  it('una sola categoría ⇒ se repite hasta N', () => {
    const cands = [c('a', 'sleeves'), c('b', 'sleeves'), c('d', 'sleeves'), c('e', 'sleeves')];
    const r = ids(rankSuggestions(cands, 3, 7));
    expect(new Set(r).size).toBe(3);
  });

  it('N > categorías ⇒ primera vuelta completa antes de repetir; N > candidatos ⇒ todos; 0 ⇒ nada', () => {
    for (const seed of SEEDS) {
      const five = rankSuggestions(SURTIDO, 5, seed);
      expect(new Set(five.slice(0, 3).map((x) => x.category)).size).toBe(3);
      expect(new Set(five.slice(3).map((x) => x.category)).size).toBe(2);
    }
    expect(rankSuggestions(SURTIDO, 50, 1)).toHaveLength(7);
    expect(rankSuggestions(SURTIDO, 0, 1)).toEqual([]);
  });

  it('exclude (lo que la consulta no trae) ⇒ el surtido se arma con lo que queda', () => {
    const rest = SURTIDO.filter((x) => x.category !== 'binders');
    for (const seed of SEEDS) {
      const cats = rankSuggestions(rest, 3, seed).map((x) => x.category);
      expect(new Set(cats.slice(0, 2)).size).toBe(2);
      expect(cats).not.toContain('binders');
    }
  });

  it('nunca energía ni agotado, aunque la consulta se los pasara (P-EN-2, `D-AC-3`)', () => {
    const cands = [
      c('en', 'energy', { suggested: true }),
      c('ago', 'binders', { availableQty: 0, suggested: true }),
      c('ok', 'sleeves'),
    ];
    for (const seed of SEEDS) expect(ids(rankSuggestions(cands, 6, seed))).toEqual(['ok']);
  });
});

describe('§SURTIDO — parseSeed', () => {
  it('ausente o vacío ⇒ al azar, entero dentro de 0..2147483647', () => {
    const drawn = new Set<number>();
    for (const raw of [undefined, '', undefined, '', undefined]) {
      const v = parseSeed(raw);
      expect(Number.isInteger(v) && v >= 0 && v <= SEED_MAX).toBe(true);
      drawn.add(v);
    }
    expect(drawn.size).toBeGreaterThan(1);
  });

  it('entero decimal válido ⇒ ese número', () => {
    expect([parseSeed('0'), parseSeed('42'), parseSeed('2147483647')]).toEqual([0, 42, 2147483647]);
  });

  it('otra cosa, fuera de rango o repetido ⇒ 400 VALIDATION_ERROR field=seed', () => {
    for (const raw of ['-1', '1.5', '1e3', '0x1f', ' 1', 'abc', '2147483648', '99999999999999999999', ['1', '2'], { a: '1' }]) {
      let error: any;
      try {
        parseSeed(raw);
      } catch (e) {
        error = e;
      }
      expect([raw, error?.getStatus?.(), error?.code, error?.details]).toEqual([raw, 400, 'VALIDATION_ERROR', { field: 'seed' }]);
    }
  });
});
