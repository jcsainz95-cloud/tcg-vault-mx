/**
 * §PRECIOS-AUTO PA-1b — negativos sintéticos del veredicto «autoconfirmar grupo» (G-1…G-5). Todos deben dar `no`.
 * Mutación (documentada en STATUS): quitar G-3 ⇒ el caso «Team Rocket» pasa a `pass` (rojo); quitar C3 ⇒ el caso MX$3,000 pasa a `pass` (rojo).
 */
import { evaluateAutoConfirm, type AcCard, type AcGroupData, type AcInput } from '../src/modules/catalog/auto-confirm-verdict';

const nm = (i: number): string => `Mon${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`; // sin dígitos finales (el parser los toma por número)
const FX = { rate: 20, bufferPct: 0 };
const mkCards = (n: number, opts: { pid?: boolean; finishes?: AcCard['availableFinishes'] } = {}): AcCard[] =>
  Array.from({ length: n }, (_v, i) => ({ id: `c${i + 1}`, name: nm(i), number: String(i + 1), tcgplayerId: opts.pid === false ? null : String(1000 + i + 1), availableFinishes: opts.finishes ?? ['normal'] }));
const mkGroup = (groupId: number, n: number, publishedOn: string, name = `Grupo ${groupId}`, prices: AcGroupData['prices'] = []): AcGroupData => ({
  groupId, name, publishedOn,
  products: Array.from({ length: n }, (_v, i) => ({ productId: 1000 + i + 1, name: nm(i), number: String(i + 1) })),
  prices,
});
const priceRows = (n: number, sub: string, usd: number, from = 1): AcGroupData['prices'] => Array.from({ length: n }, (_v, i) => ({ productId: 1000 + from + i, subTypeName: sub, marketPrice: usd }));
const base = (over: Partial<AcInput> = {}): AcInput => ({
  set: { releaseDate: '2004/11/01' }, cards: mkCards(30), groups: [mkGroup(1, 30, '2004-11-01T00:00:00')], echo: [], fx: FX, highValueCents: 300_000, ...over,
});

describe('PA-1b veredicto autoconfirmar (todos los negativos = «no autoconfirma»)', () => {
  it('control: set sano, fecha dentro de 90 días y precios bajos ⇒ pass', () => {
    const v = evaluateAutoConfirm(base({ groups: [mkGroup(1, 30, '2004-11-01T00:00:00', 'EX Team Rocket Returns', priceRows(30, 'Normal', 1.5))] }));
    expect(v).toMatchObject({ outcome: 'pass', code: 'ok', groupId: 1 });
    expect(v.maxValueCents).toBe(3000);
  });

  it('G-3: Team Rocket Returns (2004-11) contra «Team Rocket» (2000-04-24) ⇒ no (g3_date)', () => {
    const v = evaluateAutoConfirm(base({ groups: [mkGroup(2, 30, '2000-04-24T00:00:00', 'Team Rocket')] }));
    expect(v).toMatchObject({ outcome: 'no', code: 'g3_date' });
  });

  it('G-3: entre dos grupos que pasan G-1/G-2 gana el más cercano solo si el 2.º está ≥180 días más lejos', () => {
    const near = mkGroup(1, 30, '2004-11-01T00:00:00');
    const far = mkGroup(2, 30, '2005-03-15T00:00:00'); // +134 días: <180 ⇒ empate
    expect(evaluateAutoConfirm(base({ groups: [near, far] }))).toMatchObject({ outcome: 'no', code: 'g3_tie' });
    const far2 = mkGroup(3, 30, '2005-12-01T00:00:00'); // ≥180 días más lejos ⇒ gana `near`, pero el competidor cubre 100 % ⇒ G-4
    expect(evaluateAutoConfirm(base({ groups: [near, far2] }))).toMatchObject({ outcome: 'no', code: 'g4_competitor' });
  });

  it('empate: dos grupos con 100 % de nombres y fechas a ≤ 90 días ⇒ no', () => {
    const v = evaluateAutoConfirm(base({ groups: [mkGroup(1, 30, '2004-10-20T00:00:00'), mkGroup(2, 30, '2004-11-20T00:00:00')] }));
    expect(v).toMatchObject({ outcome: 'no', code: 'g3_tie' });
  });

  it('G-1: set de 9 cartas sin productId ⇒ no (g1_no_product), sin importar los grupos', () => {
    const v = evaluateAutoConfirm(base({ cards: mkCards(9, { pid: false }), groups: [mkGroup(1, 9, '2004-11-01T00:00:00')] }));
    expect(v).toMatchObject({ outcome: 'no', code: 'g1_no_product' });
  });

  it('G-1: set grande con < 90 % de cartas con productId ⇒ no (g1_coverage); productIds repartidos en dos grupos ⇒ no (g1_split)', () => {
    const cards = mkCards(30).map((c, i) => (i < 5 ? { ...c, tcgplayerId: null } : c)); // 25/30 = 83 %
    expect(evaluateAutoConfirm(base({ cards }))).toMatchObject({ outcome: 'no', code: 'g1_coverage' });
    const g1 = { ...mkGroup(1, 30, '2004-11-01T00:00:00'), products: mkGroup(1, 15, '2004-11-01T00:00:00').products };
    const g2 = { ...mkGroup(2, 30, '2004-11-01T00:00:00'), products: mkGroup(2, 30, '2004-11-01T00:00:00').products.slice(15) };
    expect(evaluateAutoConfirm(base({ groups: [g1, g2] }))).toMatchObject({ outcome: 'no', code: 'g1_split' });
  });

  it('G-2: nombres distintos en el grupo ⇒ no (g2_name_number)', () => {
    const g = { ...mkGroup(1, 30, '2004-11-01T00:00:00'), products: mkGroup(1, 30, '2004-11-01T00:00:00').products.map((p) => ({ ...p, name: `Otra ${p.number}` })) };
    expect(evaluateAutoConfirm(base({ groups: [g] }))).toMatchObject({ outcome: 'no', code: 'g2_name_number' });
  });

  it('G-4: dos cartas del set sobre el mismo producto (colisión) ⇒ no (g4_collisions)', () => {
    const cards = mkCards(30).map((c, i) => (i === 29 ? { ...c, tcgplayerId: '1001' } : c));
    expect(evaluateAutoConfirm(base({ cards }))).toMatchObject({ outcome: 'no', code: 'g4_collisions' });
  });

  it('G-4 eliminada: un grupo con muchos más sueltos que cartas, o con 0 números, ya no da g4_size (no existe)', () => {
    const v = evaluateAutoConfirm(base({ groups: [mkGroup(1, 30, '2004-11-01T00:00:00', 'G', priceRows(30, 'Normal', 1))] }));
    expect(v.code).not.toBe('g4_size');
    expect(v).toMatchObject({ outcome: 'pass' });
  });

  it('C1: 3 filas «Reverse Holofoil» en cartas sin ese acabado ⇒ no (finish_mismatch)', () => {
    const g = mkGroup(1, 30, '2004-11-01T00:00:00', 'G', [...priceRows(27, 'Normal', 1), ...priceRows(3, 'Reverse Holofoil', 1, 28)]);
    expect(evaluateAutoConfirm(base({ groups: [g] }))).toMatchObject({ outcome: 'no', code: 'finish_mismatch' });
    const g2 = mkGroup(1, 30, '2004-11-01T00:00:00', 'G', [...priceRows(29, 'Normal', 1), ...priceRows(1, 'Reverse Holofoil', 1, 30)]);
    expect(evaluateAutoConfirm(base({ groups: [g2] })).outcome).toBe('pass'); // 1 sola descartada (<3 y <20 %): se descarta y pasa
  });

  it('C3: fila ≥ MX$3,000 sin eco ⇒ no (high_value); con eco dentro de ±25 % ⇒ pass; eco fuera de banda ⇒ price_mismatch', () => {
    const g = mkGroup(1, 30, '2004-11-01T00:00:00', 'G', [...priceRows(29, 'Normal', 1), { productId: 1030, subTypeName: 'Normal', marketPrice: 2390.65 }]); // ×20 = MX$47,813
    const v = evaluateAutoConfirm(base({ groups: [g] }));
    expect(v).toMatchObject({ outcome: 'no', code: 'high_value', maxValueCents: 4_781_300 });
    const echoOk = [{ cardId: 'c30', finish: 'normal' as const, mxnCents: 4_700_000, ageDays: 2 }];
    expect(evaluateAutoConfirm(base({ groups: [g], echo: echoOk })).outcome).toBe('pass');
    const echoOld = [{ cardId: 'c30', finish: 'normal' as const, mxnCents: 4_700_000, ageDays: 9 }]; // eco vencido (>7 días) no corrobora
    expect(evaluateAutoConfirm(base({ groups: [g], echo: echoOld }))).toMatchObject({ outcome: 'no', code: 'high_value' });
    const echoBad = [
      { cardId: 'c30', finish: 'normal' as const, mxnCents: 1_000_000, ageDays: 1 },
      { cardId: 'c1', finish: 'normal' as const, mxnCents: 100, ageDays: 1 },
    ];
    expect(evaluateAutoConfirm(base({ groups: [g], echo: echoBad }))).toMatchObject({ outcome: 'no', code: 'price_mismatch' });
  });
});
