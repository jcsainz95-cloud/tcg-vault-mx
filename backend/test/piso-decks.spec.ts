/**
 * piso-decks.spec.ts — §PISO-DECKS (API_CONTRACT_PISO_DECKS §1, §4, §5): las funciones puras, la composición con el freno de costo
 * (PD-8) y la lectura con caché del dial y la pertenencia (§4).
 */
import { applyDecksFloor, DecksFloorContext, isValidDecksFloorCents } from '../src/modules/pricing/decks-floor';
import { applyCostFloor, CostFloorContext } from '../src/modules/pricing/cost-floor';
import { DecksFloorService } from '../src/modules/pricing/decks-floor.service';
import { listEquivalentCentsOf } from '../src/common/money';
import { costSkuKeyOf } from '../src/modules/inventory/cost-capture';
import type { SaleDecision } from '../src/modules/pricing/sale-decision.service';

const dials = { ivaRatePct: 16, ivaTransferPct: 100, stripeFeePct: 0.036 };
const item = { id: 'p1', cardId: 'c1', productType: 'raw', ownerType: 'platform', finish: 'normal', language: 'en', cardProductId: null };
const ctx: DecksFloorContext = { floorCents: 2300, cardIds: new Set(['c1']) };
const market = (p: number): SaleDecision => ({
  unitPriceCents: p,
  listPriceCents: 500,
  fixedDisplayCents: null,
  priceBasis: 'market',
  marketMxnCents: 200,
  marketBracket: null,
  finish: 'normal',
});

describe('§PISO-DECKS — applyDecksFloor (§1)', () => {
  it('sube a F con L equivalente, P fijo y base floor; idempotente', () => {
    const d = applyDecksFloor(market(600), item, ctx, dials);
    expect(d).toMatchObject({ unitPriceCents: 2300, listPriceCents: listEquivalentCentsOf(2300, dials), fixedDisplayCents: 2300, priceBasis: 'floor', marketMxnCents: 200 });
    expect(applyDecksFloor(d, item, ctx, dials)).toBe(d);
  });

  it.each([
    ['P ≥ F', market(2300), item, ctx],
    ['carta fuera de decks', market(600), { ...item, cardId: 'otra' }, ctx],
    ['graduada', market(600), { ...item, productType: 'graded' }, ctx],
    ['sellado', market(600), { ...item, productType: 'sealed' }, ctx],
    ['dial 0', market(600), item, { ...ctx, floorCents: 0 }],
    ['precio a mano', { ...market(600), priceBasis: 'override' as const }, item, ctx],
    ['bounty', { ...market(600), priceBasis: 'bounty' as const }, item, ctx],
  ])('no toca: %s', (_n, d, i, c) => {
    expect(applyDecksFloor(d, i, c, dials)).toBe(d);
  });

  it('valores del dial: 0 o múltiplo de 100 entre 100 y 20000', () => {
    for (const v of [0, 100, 2300, 20000]) expect(isValidDecksFloorCents(v)).toBe(true);
    for (const v of [-100, 1, 99, 150, 2350, 20100, 2300.5, '2300', null, undefined, NaN, Infinity, 1e12]) expect(isValidDecksFloorCents(v)).toBe(false);
  });
});

describe('§PISO-DECKS — PD-8: con el freno de costo', () => {
  const skuKey = costSkuKeyOf(item as never);
  const cf = (status: 'blocked' | 'released', minPriceCents: number | null, pieces: CostFloorContext['pieces'] = new Map()): CostFloorContext => ({
    mode: 'on',
    skus: new Map([[skuKey, { status, minPriceCents }]]),
    costs: new Map(),
    cfg: null,
    pieces,
  });
  /** El orden real de producción: freno de costo y DESPUÉS el piso de decks. */
  const both = (d: SaleDecision, c: CostFloorContext) => applyDecksFloor(applyCostFloor(d, item, c, dials), item, ctx, dials);
  const released = new Map([['p1', { releasedPriceCents: 1000, ownPriceCents: 900 }]]);

  it('mínimo del SKU mayor que F gana (override); menor da F', () => {
    expect(both(market(600), cf('released', 5000))).toMatchObject({ unitPriceCents: 5000, priceBasis: 'override' });
    expect(both(market(600), cf('released', 1000))).toMatchObject({ unitPriceCents: 2300 });
  });

  it('SKU frenado sigue fuera de oferta (el piso no publica lo frenado)', () => {
    expect(() => both(market(2300), cf('blocked', null))).toThrow();
  });

  it('⭐ pieza LIBERADA bajo SKU frenado: subida a F, su fila vuelta a leer NO cae a held (conserva override)', () => {
    const c = cf('blocked', null, released);
    // La fila de la pieza liberada (mínimo 1000, sin mercado).
    const rowBefore: SaleDecision = { ...market(1000), priceBasis: 'override', fixedDisplayCents: 1000 };
    const first = both(rowBefore, c);
    expect(first).toMatchObject({ unitPriceCents: 2300, priceBasis: 'override', fixedDisplayCents: 2300 });
    // La corrida escribe `first` como fila; la siguiente lectura la pasa otra vez por los dos pasos.
    expect(() => both(first, c)).not.toThrow();
    expect(both(first, c)).toMatchObject({ unitPriceCents: 2300, priceBasis: 'override' });
  });
});

describe('§PISO-DECKS §4 — lectura del dial y la pertenencia (caché ≤ 60 s, fallo de lectura)', () => {
  const rows = (floor: unknown, cardIds: string[]) => [
    { key: 'decks_floor_cents', valueJson: floor },
    { key: 'decks_floor_membership', valueJson: { cardIds, deckCount: 1, lastGoodAt: new Date().toISOString() } },
  ];
  const make = (findMany: jest.Mock) => new DecksFloorService({ configSetting: { findMany } } as never, {} as never, {} as never, {} as never);

  it('sin memoria, el error se propaga (nunca se precia sin piso en silencio)', async () => {
    const s = make(jest.fn().mockRejectedValue(new Error('db caída')));
    await expect(s.context()).rejects.toThrow('db caída');
  });

  it('con memoria, rige el último valor; la caché dura 60 s y no más', async () => {
    const findMany = jest.fn().mockResolvedValueOnce(rows(3000, ['c1'])).mockRejectedValueOnce(new Error('x')).mockResolvedValue(rows(4000, ['c2']));
    const s = make(findMany);
    expect((await s.context(1_000)).floorCents).toBe(3000);
    expect((await s.context(60_999)).floorCents).toBe(3000);
    expect(findMany).toHaveBeenCalledTimes(1);
    const stale = await s.context(61_000); // venció y la lectura falla
    expect([stale.floorCents, [...stale.cardIds]]).toEqual([3000, ['c1']]);
    expect((await s.context(61_001)).floorCents).toBe(4000);
  });

  it('valor guardado inválido ⇒ 2300; sin fila ⇒ 2300 y sin cartas', async () => {
    expect((await make(jest.fn().mockResolvedValue(rows(2350, ['c1']))).context()).floorCents).toBe(2300);
    const empty = await make(jest.fn().mockResolvedValue([])).context();
    expect([empty.floorCents, empty.cardIds.size]).toEqual([2300, 0]);
  });
});
