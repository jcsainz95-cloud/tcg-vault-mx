/**
 * price-evidence-infofor.e2e-spec.ts — 💰 `PriceEvidenceService.infoFor` contra Postgres REAL.
 *  (a) EQUIVALENCIA: matriz chica y completa con el resultado EXACTO (es el candado de que la forma de consultar no cambia ningún precio).
 *  (b) FORMA: la sentencia NO crece con el número de pares (antes: un `LEFT JOIN "CardProduct"` por cada rama del OR ⇒ la planificación
 *      de Postgres crecía de forma cuadrática y agotaba la memoria: 600 pares ≈ 2 GB por sesión).
 */
import { randomUUID } from 'crypto';
import { CardProductKind, Finish } from '@prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { Fixture, cleanup, newFixture } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

/** Topes de UNA sentencia de `infoFor`, sea cual sea el número de pares. */
const MAX_JOINS = 2;
const MAX_SQL_BYTES = 8_000;
const MAX_PARAMS = 520; // tandas de 500 ids + los filtros fijos (acabados, veredictos, kind, offset)

interface QueryEvent {
  query: string;
  params: string;
}

describe('§PRECIO-EVIDENCIA · infoFor: mismo resultado y consulta acotada', () => {
  let prisma: PrismaService;
  let evidence: PriceEvidenceService;
  const events: QueryEvent[] = [];
  const fixtures: Fixture[] = [];
  let tcgId = 80_000_000 + Math.floor(Math.random() * 5_000_000);
  // El modo se inyecta: no se toca el ajuste global que comparten las demás suites.
  const settings = { getRawMany: async () => new Map<string, unknown>([['price_evidence_mode', 'on']]) } as unknown as SettingsService;

  beforeAll(async () => {
    prisma = new PrismaService({ log: [{ emit: 'event', level: 'query' }] } as never);
    (prisma as unknown as { $on: (e: 'query', cb: (ev: QueryEvent) => void) => void }).$on('query', (ev) => {
      events.push({ query: ev.query, params: ev.params });
    });
    await prisma.$connect();
  });

  afterAll(async () => {
    if (!prisma) return;
    await cleanup(prisma, fixtures);
    await prisma.$disconnect();
  });

  beforeEach(() => {
    evidence = new PriceEvidenceService(prisma, settings);
    events.length = 0;
  });

  const newCards = async (fx: Fixture, n: number): Promise<string[]> => {
    const ids = Array.from({ length: n }, () => randomUUID());
    await prisma.card.createMany({
      data: ids.map((id, i) => ({
        id,
        externalId: `pe-inf-${id}`,
        setId: fx.setId,
        name: `Carta ${i}`,
        number: String(i + 1),
        rarity: 'Rare',
        rarityCanonical: 'Rare',
        imageSmallUrl: `https://images.pokemontcg.io/pe/${i}.png`,
      })),
    });
    fx.cardIds.push(...ids);
    return ids;
  };

  const evData = (cardProductId: string, finish: Finish, verdict: string, mid: number, buy: number | null, sell: number | null) => ({
    cardProductId,
    finish,
    verdict,
    midUsdCents: mid,
    marketUsdCents: mid * 10,
    buyAnchorUsdCents: buy,
    sellOwnAnchorUsdCents: sell,
    verdictSince: new Date(),
    capturedDate: new Date('2026-01-01T00:00:00.000Z'),
  });

  const info = (verdict: string, mid: number, buy: number | null, sell: number | null) => ({
    verdict,
    midUsdCents: mid,
    marketUsdCents: mid * 10,
    buyAnchorUsdCents: buy,
    sellOwnAnchorUsdCents: sell,
    frozen: verdict === 'sospechosa',
    ownFrozen: verdict === 'sin_verificar' || sell == null,
  });

  async function matrix() {
    const fx = await newFixture(prisma, 'inf');
    fixtures.push(fx);
    const [a, b, c, d, e, f, g] = await newCards(fx, 7);
    const product = async (cardId: string, kind: CardProductKind = 'set_base') => {
      tcgId += 1;
      return (await prisma.cardProduct.create({ data: { cardId, tcgplayerProductId: tcgId, kind, name: `p${tcgId}`, ...(kind === 'stamped' ? { stampType: 'league' as never } : {}) } })).id;
    };
    const ev = (cp: string, finish: Finish, verdict: string, mid: number, buy: number | null, sell: number | null) =>
      prisma.priceEvidence.create({ data: evData(cp, finish, verdict, mid, buy, sell) });

    // A: dos productos del mismo acabado (gana el ancla de compra MENOR) + un `variant` más barato que NO cuenta; otro acabado aparte.
    await ev(await product(a), 'holofoil', 'sin_respaldo', 200, 200, 210);
    await ev(await product(a, 'promo'), 'holofoil', 'sin_verificar', 100, 100, 110);
    const aVar = await product(a, 'variant');
    await ev(aVar, 'holofoil', 'sospechosa', 1, 1, 1);
    await ev(aVar, 'normal', 'sin_respaldo', 2, 2, 2); // `normal` solo lo tiene el variant ⇒ el par (A, normal) no existe
    await ev(await product(a, 'other'), 'reverse_holo', 'sospechosa', 300, 30, null);
    // B y C: `null` (sin oferta) gana, se inserte antes o después.
    await ev(await product(b), 'holofoil', 'sin_respaldo', 40, null, 41);
    await ev(await product(b, 'deck_exclusive'), 'holofoil', 'sin_respaldo', 50, 50, 51);
    await ev(await product(c), 'holofoil', 'sin_respaldo', 60, 60, 61);
    await ev(await product(c, 'deck_exclusive'), 'holofoil', 'sospechosa', 70, null, 71);
    // D: `coherente` no entra (aunque su ancla sea la menor) y los demás acabados van por separado.
    await ev(await product(d), 'holofoil', 'coherente', 5, 5, 5);
    await ev(await product(d, 'promo'), 'holofoil', 'sin_verificar', 80, 80, 81);
    await ev(await product(d, 'other'), 'normal', 'coherente', 6, 6, 6);
    await ev(await product(d, 'deck_exclusive'), 'first_edition', 'sin_respaldo', 90, 90, 91);
    // E: producto sin evidencia. F: solo `variant`. G: sin producto.
    await product(e);
    await ev(await product(f, 'variant'), 'holofoil', 'sin_respaldo', 3, 3, 3);
    return { a, b, c, d, e, f, g };
  }

  it('(a) resultado EXACTO, en el orden pedido, con pares repetidos, sin evidencia, variant y veredictos fuera', async () => {
    const { a, b, c, d, e, f, g } = await matrix();
    const P = (cardId: string, finish: Finish) => ({ cardId, finish });
    const pairs = [
      P(d, 'first_edition'),
      P(a, 'holofoil'),
      P(a, 'normal'), // solo variant
      P(b, 'holofoil'),
      P(a, 'holofoil'), // repetido
      P(c, 'holofoil'),
      P(d, 'holofoil'),
      P(d, 'normal'), // solo coherente
      P(e, 'holofoil'),
      P(f, 'holofoil'),
      P(g, 'holofoil'),
      P(b, 'reverse_holo'), // B solo tiene holofoil; A sí tiene reverse, pero no es la carta pedida
      P(c, 'normal'),
      P(a, 'reverse_holo'),
    ];
    const expected: [string, unknown][] = [
      [`${d}|first_edition`, info('sin_respaldo', 90, 90, 91)],
      [`${a}|holofoil`, info('sin_verificar', 100, 100, 110)],
      [`${b}|holofoil`, info('sin_respaldo', 40, null, 41)],
      [`${c}|holofoil`, info('sospechosa', 70, null, 71)],
      [`${d}|holofoil`, info('sin_verificar', 80, 80, 81)],
      [`${a}|reverse_holo`, info('sospechosa', 300, 30, null)],
    ];
    expect([...(await evidence.infoFor(pairs))]).toEqual(expected);

    // Caché: la segunda lectura (también de los «sin evidencia») no consulta nada y devuelve lo mismo.
    events.length = 0;
    expect([...(await evidence.infoFor(pairs))]).toEqual(expected);
    expect(events).toHaveLength(0);
  });

  it('(a) con caché PARCIAL salen primero los que ya estaban y luego los nuevos, en el orden pedido', async () => {
    const { a, b, d } = await matrix();
    await evidence.infoFor([{ cardId: b, finish: 'holofoil' }]);
    const out = await evidence.infoFor([
      { cardId: d, finish: 'first_edition' },
      { cardId: a, finish: 'holofoil' },
      { cardId: b, finish: 'holofoil' },
    ]);
    expect([...out.keys()]).toEqual([`${b}|holofoil`, `${d}|first_edition`, `${a}|holofoil`]);
  });

  const assertShape = () => {
    expect(events.length).toBeGreaterThan(0);
    for (const ev of events) {
      expect((ev.query.match(/\bJOIN\b/g) ?? []).length).toBeLessThanOrEqual(MAX_JOINS);
      expect(Buffer.byteLength(ev.query)).toBeLessThanOrEqual(MAX_SQL_BYTES);
      expect((JSON.parse(ev.params) as unknown[]).length).toBeLessThanOrEqual(MAX_PARAMS);
    }
  };

  /** `n` cartas, cada una con su producto y su evidencia holofoil (ancla de compra = posición, para comprobar el emparejamiento). */
  async function bulk(n: number): Promise<string[]> {
    const fx = await newFixture(prisma, 'infb');
    fixtures.push(fx);
    const cards = await newCards(fx, n);
    const cps = cards.map((cardId) => {
      tcgId += 1;
      return { id: randomUUID(), cardId, tcgplayerProductId: tcgId, kind: 'set_base' as const, name: 'p' };
    });
    await prisma.cardProduct.createMany({ data: cps });
    await prisma.priceEvidence.createMany({ data: cps.map((cp, i) => evData(cp.id, 'holofoil', 'sin_respaldo', i + 1, i + 1, i + 1)) });
    return cards;
  }

  it('(b) 40 pares: ninguna sentencia lleva un JOIN por par', async () => {
    const cards = await bulk(40);
    events.length = 0;
    const out = await evidence.infoFor(cards.map((cardId) => ({ cardId, finish: 'holofoil' as Finish })));
    expect(out.size).toBe(40);
    assertShape();
  });

  it('(b) 1,300 pares: sentencias de tamaño fijo, acotadas por tandas, y ningún par se pierde entre tandas', async () => {
    const cards = await bulk(1300);
    events.length = 0;
    const out = await evidence.infoFor(cards.map((cardId) => ({ cardId, finish: 'holofoil' as Finish })));
    assertShape();
    // Por tandas de 500: 3 lecturas de productos + 3 de evidencia.
    expect(events.length).toBeLessThanOrEqual(6);
    expect(out.size).toBe(1300);
    cards.forEach((cardId, i) => expect(out.get(`${cardId}|holofoil`)?.buyAnchorUsdCents).toBe(i + 1));
  });
});
