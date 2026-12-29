import { PricingService, arbiterCandidatesBySource } from '../src/modules/pricing/pricing.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { FxService } from '../src/modules/pricing/fx.service';
import { decideLock, DEFAULT_PRICE_JUMP_FACTOR, resolveRobustMarket, type ArbiterDials } from '../src/common/robust-market';

/**
 * 💰 §FRESCURA-ARBITRO — el escritor diario es write-on-change: en un día sin cambio NO escribe fila, solo avanza `evidenceDate`.
 * El árbitro mide la frescura con la fecha EFECTIVA (la más reciente entre captura y confirmación). `{} as SettingsService` ⇒
 * diales del seed (7 días); `{} as FxService` ⇒ MXN congelado = el sembrado.
 */
const DAY = 86_400_000;
const todayUtc = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
const ago = (n: number): Date => new Date(todayUtc.getTime() - n * DAY);
const iso = (d: Date): string => d.toISOString().slice(0, 10);

const KEY = { cardId: 'c1', productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const };
const VK = 'c1|raw|raw:NM|holofoil';
const DIALS: ArbiterDials = { freshnessDays: 7, admittedSources: ['tcgcsv_singles', 'tcgdex', 'cardmarket'], consensusTolerancePct: 25 };

function row(source: string, priceMxnCents: number, captured: number, evidence: number | null) {
  return {
    ...KEY,
    source: source as never,
    priceMxnCents,
    priceUsdCents: null,
    isManualOverride: false,
    cardProductId: null,
    capturedDate: ago(captured),
    evidenceDate: evidence == null ? null : ago(evidence),
  };
}

function build(rows: ReturnType<typeof row>[]) {
  const prisma = {
    priceReference: { findMany: jest.fn(async () => rows) },
    priceReviewCase: { findMany: jest.fn(async () => []) },
  } as unknown as PrismaService;
  return new PricingService(prisma, {} as SettingsService, {} as FxService, {} as never, {} as never, {} as never);
}

const robustOf = (rows: ReturnType<typeof row>[]) =>
  resolveRobustMarket(arbiterCandidatesBySource(rows, (r) => r.priceMxnCents), DIALS, iso(todayUtc));

describe('💰 §FRESCURA-ARBITRO — la frescura del árbitro es la fecha efectiva', () => {
  it('a) precio estable de 10 días confirmado HOY ⇒ VOTA (mediana de tres)', () => {
    const r = robustOf([row('tcgcsv_singles', 315, 10, 0), row('tcgdex', 267, 0, 0), row('cardmarket', 400, 0, 0)]);
    expect(r.sourceCount).toBe(3);
    expect(r.robustMarketMxnCents).toBe(315);
  });

  it.each([
    ['caída a la décima parte', 521, 52],
    ['subida ×10', 521, 5210],
  ])('b) solo tcgcsv_singles estable 10 días y hoy %s ⇒ hay base y el candado RETIENE', async (_n, before, after) => {
    const svc = build([row('tcgcsv_singles', after, 0, 0), row('tcgcsv_singles', before, 10, 1)]);
    const d = (await svc.arbiterDetailForKeys([KEY])).get(VK)!;
    expect(d.baselineMxnCents).toBe(before);
    expect(decideLock(d.result, d.baselineMxnCents, DEFAULT_PRICE_JUMP_FACTOR).outcome).toBe('review');
  });

  it('b) la base «antes de hoy» sigue por capturedDate: sin cambio hoy (confirmado HOY) la base es el propio precio', async () => {
    const svc = build([row('tcgcsv_singles', 521, 10, 0)]);
    const d = (await svc.arbiterDetailForKeys([KEY])).get(VK)!;
    expect(d.result.robustMarketMxnCents).toBe(521);
    expect(d.baselineMxnCents).toBe(521);
  });

  it('b) el candado PREVIO a escribir (candidata aún no guardada) usa la misma base', async () => {
    const svc = build([row('tcgcsv_singles', 521, 10, 1)]);
    const d = (await svc.arbiterPreviewWithCandidates([{ key: KEY, candidate: { source: 'tcgcsv_singles', priceMxnCents: 52, capturedDate: iso(todayUtc) } }])).get(VK)!;
    expect(d.baselineMxnCents).toBe(521);
  });

  it('c) evidenceDate null ⇒ manda capturedDate (rancia a los 10 días, vigente a los 3)', () => {
    expect(robustOf([row('tcgcsv_singles', 100, 10, null)]).robustMarketMxnCents).toBeNull();
    expect(robustOf([row('tcgcsv_singles', 100, 3, null)]).freshestCapturedDate).toBe(iso(ago(3)));
  });

  it('d) confirmada hace más de 7 días ⇒ sigue rancia; hace 7 justos ⇒ vota', () => {
    expect(robustOf([row('tcgcsv_singles', 100, 20, 8)]).robustMarketMxnCents).toBeNull();
    expect(robustOf([row('tcgcsv_singles', 100, 20, 7)]).robustMarketMxnCents).toBe(100);
  });

  it('e) evidenceDate ANTERIOR a capturedDate nunca envejece la fila', () => {
    const r = robustOf([row('tcgcsv_singles', 100, 1, 30)]);
    expect(r.robustMarketMxnCents).toBe(100);
    expect(r.freshestCapturedDate).toBe(iso(ago(1)));
  });

  it('venta sin base: la cotización estable confirmada entra en las frescas admitidas', async () => {
    const svc = build([row('tcgcsv_singles', 315, 10, 0), row('tcgdex', 400, 0, 0)]);
    const q = (await svc.admittedFreshQuotes([KEY])).get(VK)!;
    expect(q.map((x) => x.priceMxnCents)).toEqual([315, 400]);
  });
});
