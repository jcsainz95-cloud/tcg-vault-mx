/**
 * piso-decks.spec.ts — §PISO-DECKS (API_CONTRACT_PISO_DECKS §1, §4, §5): las funciones puras, la composición con el freno de costo
 * (PD-8) y la lectura con caché del dial y la pertenencia (§4).
 */
import {
  applyDecksFloor,
  decideDecksFloorMembership,
  DecksFloorContext,
  DecksFloorMembership,
  isValidDecksFloorCents,
  parseDecksFloorMembership,
} from '../src/modules/pricing/decks-floor';
import { decksFloorMail } from '../src/modules/decks-meta/decks-floor-mail';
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

describe('§PISO-DECKS §4 — desplome (regla pura) y la fila guardada', () => {
  const DAY = 24 * 3_600_000;
  const t0 = new Date('2026-12-01T12:00:00.000Z');
  const later = (days: number) => new Date(t0.getTime() + days * DAY);
  const ids = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => `c${String(a + i).padStart(3, '0')}`);
  const calc = (cardIds: string[]) => ({ cardIds, deckCount: 2 });
  const old: DecksFloorMembership = { cardIds: ids(0, 10), deckCount: 2, lastGoodAt: t0.toISOString() };

  it('una fila sin `ref` se sigue leyendo; `ref: null` se conserva; un `hold` deforme se ignora sin perder la fila', () => {
    expect(parseDecksFloorMembership(old)).toEqual(old);
    expect(parseDecksFloorMembership({ ...old, ref: null })).toEqual({ ...old, ref: null });
    const full = {
      ...old,
      ref: { cardIds: ids(0, 10), at: t0.toISOString() },
      hold: { since: t0.toISOString(), readySince: null, mailedAt: null },
      notice: { at: t0.toISOString(), removedIds: ['c1'], byOwner: false },
    };
    expect(parseDecksFloorMembership(full)).toEqual(full);
    expect(parseDecksFloorMembership({ ...old, hold: { since: 'ayer' }, ref: { cardIds: 'x' } })).toEqual(old);
  });

  it('70 % exacto se aplica; bajo 70 % retiene la unión; con el piso en 0 se aplica', () => {
    expect(decideDecksFloorMembership(old, calc(ids(0, 7)), later(0), false)!.cardIds).toEqual(ids(0, 7));
    const held = decideDecksFloorMembership(old, calc([...ids(0, 6), 'x']), later(0), false)!;
    expect([held.cardIds, held.hold!.readySince]).toEqual([[...ids(0, 10), 'x'], t0.toISOString()]);
    const off = decideDecksFloorMembership(old, calc(ids(0, 1)), later(0), true)!;
    expect([off.cardIds, off.hold, off.ref!.cardIds]).toEqual([ids(0, 1), undefined, ids(0, 1)]);
  });

  it('sin nada guardado y sin cartas no hay nada que guardar; con guardada y 0 cartas, retiene', () => {
    expect(decideDecksFloorMembership(null, calc([]), t0, false)).toBeNull();
    expect(decideDecksFloorMembership(old, calc([]), t0, false)!.cardIds).toEqual(ids(0, 10));
  });

  it('PD-16: `lastHeldMailAt` se lee y sobrevive a retener, cerrar y aplicar; deforme se ignora', () => {
    const lastHeldMailAt = t0.toISOString();
    const marked = { ...old, lastHeldMailAt };
    expect(parseDecksFloorMembership(marked)).toEqual(marked);
    expect(parseDecksFloorMembership({ ...old, lastHeldMailAt: 'ayer' })).toEqual(old);
    const held = decideDecksFloorMembership(marked, calc(ids(0, 5)), later(0), false)!;
    expect(held.lastHeldMailAt).toBe(lastHeldMailAt);
    expect(decideDecksFloorMembership(held, calc(ids(0, 10)), later(1), false)!.lastHeldMailAt).toBe(lastHeldMailAt);
    expect(decideDecksFloorMembership(held, calc(ids(0, 5)), later(1), true)!.lastHeldMailAt).toBe(lastHeldMailAt);
  });

  it('PD-16: el «aplicado» pendiente pasa a la retención nueva y se suma con el del cambio que entra solo', () => {
    const notice = { at: t0.toISOString(), removedIds: ['z1', 'c009'], byOwner: true };
    const held = decideDecksFloorMembership({ ...old, notice }, calc([...ids(0, 2), ...ids(100, 108)]), later(1), false)!;
    expect([held.hold !== undefined, held.notice]).toEqual([true, notice]);
    const done = decideDecksFloorMembership(held, calc([...ids(0, 2), ...ids(100, 108)]), later(15), false)!;
    expect(done.hold).toBeUndefined();
    expect(done.notice).toEqual({ at: later(15).toISOString(), removedIds: [...ids(2, 10), 'z1'].sort(), byOwner: false });
  });

  it('PD-Q5/PD-Q6: el «aplicado» no afirma en presente el estado del piso y la retención no dice «de golpe»', () => {
    const off = decksFloorMail({ kind: 'applied', floorCents: 0, count: 2, sample: ['A'], at: t0.toISOString(), byOwner: true });
    expect(off.text).not.toMatch(/piso de decks está/);
    expect(off.text).toContain('tu piso de decks estaba en 0 (apagado)');
    const held = decksFloorMail({ kind: 'held', floorCents: 2300, count: 2, sample: ['A'], since: t0.toISOString(), readySince: null });
    expect(held.text).not.toContain('de golpe');
    expect(held.text).toContain('Como tus decks ya cambiaron mucho, de una vez o poco a poco, no las bajé');
  });

  it('el correo: singular y plural; muchas ⇒ el número y unos ejemplos; dice si entra solo y cuándo', () => {
    const held = decksFloorMail({ kind: 'held', floorCents: 2300, count: 1234, sample: ['A', 'B'], since: t0.toISOString(), readySince: t0.toISOString() });
    expect(held.subject).toBe('TCG HUNT: detuve la salida de 1,234 cartas del piso de decks');
    expect(held.text).toContain('Algunas de ellas: A; B.');
    expect(held.text).toContain('entra solo el 15 de diciembre de 2026');
    expect(held.text).toContain('MX$23');
    const one = decksFloorMail({ kind: 'applied', floorCents: 2300, count: 1, sample: ['A'], at: t0.toISOString(), byOwner: true });
    expect(one.subject).toBe('TCG HUNT: 1 carta salió del piso de decks');
    expect(one.text).toContain('lo confirmaste desde el panel');
    expect(one.text).not.toContain('en 0');
  });
});
