/**
 * pre-arbiter-freshness.e2e-spec.ts — 💰 §FRESCURA-ARBITRO, Postgres real. El escritor diario (`persistMarketReference`) no escribe fila
 * en día sin cambio: solo avanza `evidenceDate`. El árbitro debe seguir contando esa cotización. Propiedad: backend.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { decideLock, DEFAULT_PRICE_JUMP_FACTOR } from '../../src/common/robust-market';

describe('💰 §FRESCURA-ARBITRO (Postgres real) — precio estable confirmado sigue votando', () => {
  let h: E2EHarness;
  let pricing: PricingService;

  const setId = `fresc-set-${randomUUID()}`;
  const DAY = 86_400_000;
  const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const ago = (n: number) => new Date(today.getTime() - n * DAY);
  const cards = ['tres', 'caida', 'vieja'].map((n) => `fresc-${n}-${randomUUID()}`);
  const [tres, caida, vieja] = cards;
  const keyOf = (cardId: string) => ({ cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const });
  const vkeyOf = (cardId: string) => `${cardId}|raw|raw:NM|holofoil`;

  const seed = (cardId: string, source: 'tcgcsv_singles' | 'tcgdex' | 'cardmarket', priceMxnCents: number, captured: number, evidence: number) =>
    h.prisma.priceReference.create({
      data: {
        cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source, priceUsdCents: null, priceMxnCents,
        capturedDate: ago(captured), evidenceDate: ago(evidence), isManualOverride: false, refKind: 'market',
      },
    });

  beforeAll(async () => {
    h = await E2EHarness.create();
    pricing = h.app.get(PricingService);
    await h.prisma.cardSet.create({ data: { id: setId, externalId: `fresc-ext-${randomUUID()}`, name: 'Frescura set' } });
    for (const [i, id] of cards.entries()) {
      await h.prisma.card.create({ data: { id, externalId: `fresc-card-${randomUUID()}`, setId, name: `F${i}`, number: `00${i}/131` } });
    }
    await seed(tres, 'tcgcsv_singles', 315, 10, 0);
    await seed(tres, 'tcgdex', 267, 0, 0);
    await seed(tres, 'cardmarket', 400, 0, 0);
    await seed(caida, 'tcgcsv_singles', 521, 10, 1);
    await seed(caida, 'tcgcsv_singles', 52, 0, 0);
    await seed(vieja, 'tcgcsv_singles', 315, 20, 8);
  });

  afterAll(async () => {
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cards } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cards } } });
    await h.prisma.cardSet.deleteMany({ where: { id: setId } });
    await h.close();
  });

  it('tres fuentes: la estable vota (mediana de tres) en el barrido y en la lectura pública', async () => {
    const d = (await pricing.arbiterDetailForKeys([keyOf(tres)])).get(vkeyOf(tres))!;
    expect(d.result.sourceCount).toBe(3);
    expect(d.result.robustMarketMxnCents).toBe(315);
    const info = (await pricing.getReferencesBatch([keyOf(tres)])).get(vkeyOf(tres))!;
    expect(info.referenceMxnCents).toBe(315);
  });

  it('solo TCGplayer: caída 521→52 con la anterior confirmada ayer ⇒ hay base y se retiene', async () => {
    const d = (await pricing.arbiterDetailForKeys([keyOf(caida)])).get(vkeyOf(caida))!;
    expect(d.baselineMxnCents).toBe(521);
    expect(decideLock(d.result, d.baselineMxnCents, DEFAULT_PRICE_JUMP_FACTOR).outcome).toBe('review');
  });

  it('confirmada hace 8 días ⇒ rancia', async () => {
    const d = (await pricing.arbiterDetailForKeys([keyOf(vieja)])).get(vkeyOf(vieja))!;
    expect(d.result.robustMarketMxnCents).toBeNull();
  });
});
