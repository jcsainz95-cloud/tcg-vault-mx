/**
 * E2E — §FRENO-RETENCION §2 (FR-7 y FR-9): los fallos del freno salen en el bloque C del resumen de las 08:00.
 * Filas `pricing.brake_failed` → `SpendDigestService.run` → el correo capturado por el doble local.
 */
import { randomUUID } from 'crypto';
import { seedE2E } from '../../prisma/seed-e2e';
import * as robustMarket from '../../src/common/robust-market';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PriceReviewService } from '../../src/modules/pricing/price-review.service';
import { SpendDigestService } from '../../src/modules/spend-alerts/spend-digest.service';
import { createSpendWorld, SpendWorld } from './helpers/spend-db';

const BRAKE = 'pricing.brake_failed';
const STUCK = 'pricing.hold_stuck';

describe('E2E — §FRENO-RETENCION: el resumen de las 08:00 cuenta los fallos del freno', () => {
  let w: SpendWorld;
  let digest: SpendDigestService;
  const run = randomUUID().slice(0, 8);
  let setId: string;
  const cardIds: string[] = [];
  let seq = 0;

  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const mx = (day: string, h: number) => new Date(new Date(`${day}T00:00:00.000Z`).getTime() + (h + 6) * 3_600_000);
  const plus = (day: string, n: number) => ymd(new Date(new Date(`${day}T00:00:00.000Z`).getTime() + n * 86_400_000));
  const cronFor = (day: string) => digest.run({ now: mx(plus(day, 1), 8) });
  const mine = () => w.mail.sent.filter((x) => x.to === w.owner.email);
  const ownerLocale = (locale: 'es' | 'en') => w.h.prisma.user.update({ where: { id: w.owner.id }, data: { locale } });
  const clean = async () => {
    await w.h.prisma.auditLog.deleteMany({ where: { action: { in: [BRAKE, STUCK, 'pricing.hold_released'] } } });
    await w.h.prisma.spendDigestRun.deleteMany({});
    await w.h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
  };

  async function card(): Promise<{ id: string; label: string }> {
    seq += 1;
    const c = await w.h.prisma.card.create({
      data: { externalId: `frd-${run}-${seq}`, setId, name: `Carta Aviso ${run} ${seq}`, number: String(seq), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] },
    });
    cardIds.push(c.id);
    return { id: c.id, label: `Carta Aviso ${run} ${seq} ${seq} (Set Aviso ${run})` };
  }
  async function row(day: string, entityId: string, after: object, hour = 12) {
    await w.h.prisma.auditLog.create({ data: { action: BRAKE, entityType: 'PriceBrake', entityId, createdAt: mx(day, hour), after: { ...after, at: mx(day, hour).toISOString() } } });
  }
  /** `held` se cuenta solo si al armar el correo la variante tiene caso vigente. */
  const openCase = (cardId: string) =>
    w.h.prisma.priceReviewCase.create({
      data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', axis: 'sell', proposedMxnCents: 100_000, baselineMxnCents: 10_000, jumpFactorMilli: 10_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'open' },
    });
  /** La fila de tanda (lectura común caída) con `n` variantes. */
  const batchRow = (day: string, n: number) =>
    row(day, `run:${randomUUID()}`, { state: 'run', keys: Array.from({ length: n }, () => `${randomUUID()}|raw|raw:NM|normal`) });
  /** El día resumido cuya ventana [08:00, 08:00) de México contiene ahora. */
  const openDay = () => ymd(new Date(Date.now() - 14 * 3_600_000));
  const variantRow = (day: string, cardId: string, state: 'held' | 'unheld', from: number | null, to: number, hour = 12) =>
    row(day, `${cardId}|raw|raw:NM|normal`, { state, cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', fromCents: from, toCents: to }, hour);
  const variantRunRow = (day: string, cardId: string, hour: number) =>
    row(day, `${cardId}|raw|raw:NM|normal`, { state: 'run', cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal' }, hour);

  beforeAll(async () => {
    w = await createSpendWorld();
    await seedE2E(w.h.prisma);
    digest = w.h.app.get(SpendDigestService);
    setId = (await w.h.prisma.cardSet.create({ data: { externalId: `frd-${run}`, name: `Set Aviso ${run}` } })).id;
  }, 240_000);

  beforeEach(async () => {
    await clean();
    w.mail.reset();
    await ownerLocale('es');
  });
  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (!w) return;
    await clean();
    await ownerLocale('es');
    await w.h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
    await w.h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await w.h.prisma.card.deleteMany({ where: { id: { in: cardIds } } }).catch(() => undefined);
    await w.h.prisma.cardSet.deleteMany({ where: { id: setId } }).catch(() => undefined);
    await w.close();
  });

  const TEXTS = {
    es: {
      title: 'Revisión de precios',
      held1: 'No se pudo actualizar la revisión de 1 precio retenido. Sigue retenido.',
      held: 'No se pudo actualizar la revisión de 2 precios retenidos. Siguen retenidos.',
      unheld1: 'No se pudo retener 1 precio con un cambio grande; puede estar publicado con el precio nuevo:',
      unheld: 'No se pudieron retener 7 precios con un cambio grande; pueden estar publicados con el precio nuevo:',
      more: 'Y 2 más.',
      run1: 'No pude revisar si 1 precio cambió de golpe; puede estar publicado sin revisar.',
      run: 'No pude revisar si 12 precios cambiaron de golpe; pueden estar publicados sin revisar.',
      market: 'mercado',
      review: 'Ver precios por revisar',
      inventory: 'Abrir Inventario',
    },
    en: {
      title: 'Price review',
      held1: 'The review of 1 held price could not be updated. It is still held.',
      held: 'The review of 2 held prices could not be updated. They are still held.',
      unheld1: '1 price with a big change could not be held; it may be published at the new price:',
      unheld: '7 prices with a big change could not be held; they may be published at the new price:',
      more: 'And 2 more.',
      run1: 'I could not check whether 1 price changed sharply; it may be published unchecked.',
      run: 'I could not check whether 12 prices changed sharply; they may be published unchecked.',
      market: 'market',
      review: 'View prices to review',
      inventory: 'Open Inventory',
    },
  } as const;

  it.each([
    ['es', '2036-03-02'],
    ['en', '2036-03-12'],
  ] as const)('FR-9 (%s): un día solo con fallos ⇒ `sent`, textos exactos; la misma variante cuenta 1 y `unheld` gana a `held`', async (locale, day) => {
    const t = TEXTS[locale];
    await ownerLocale(locale);
    const held = [await card(), await card()];
    for (const c of held) await variantRow(day, c.id, 'held', 10_000, 100_000);
    for (const c of held) await openCase(c.id);
    await variantRow(day, held[0].id, 'held', 10_000, 100_000); // repetida: cuenta 1
    const unheld = [] as { id: string; label: string }[];
    for (let i = 1; i <= 7; i += 1) {
      const c = await card();
      unheld.push(c);
      await variantRow(day, c.id, 'unheld', 10_000, 100_000 * i);
    }
    await variantRow(day, unheld[0].id, 'held', 10_000, 100_000); // `unheld` gana
    await batchRow(day, 5);
    await batchRow(day, 7);

    expect((await cronFor(day)).status).toBe('sent');
    expect(mine()).toHaveLength(1);
    const text = mine()[0].text;
    expect(text).toContain(t.title);
    for (const line of [t.held, t.unheld, t.more, t.run, t.review, t.inventory]) expect(text).toContain(line);
    // hasta 5 renglones, los de cambio más grande, con el formato del bloque A
    const lines = text.split('\n').filter((l) => l.includes(`Carta Aviso ${run}`));
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain(`${unheld[6].label} · Normal · ${t.market} MX$100.00`);
    expect(lines[0]).toContain('→ MX$7,000.00');
    expect(text).not.toContain(unheld[0].label);
  });

  it.each([
    ['es', '2036-04-02'],
    ['en', '2036-04-12'],
  ] as const)('FR-9 (%s): singulares, sin base, y con solo `held` no aparece «Abrir Inventario»', async (locale, day) => {
    const t = TEXTS[locale];
    await ownerLocale(locale);
    const a = await card();
    const b = await card();
    await variantRow(day, a.id, 'held', 10_000, 100_000);
    await openCase(a.id);
    await variantRow(plus(day, 2), b.id, 'unheld', null, 100_000);
    await batchRow(plus(day, 4), 1);
    expect((await cronFor(day)).status).toBe('sent');
    expect(mine()[0].text).toContain(t.held1);
    expect(mine()[0].text).not.toContain(t.inventory);
    w.mail.reset();
    expect((await cronFor(plus(day, 2))).status).toBe('sent');
    expect(mine()[0].text).toContain(t.unheld1);
    expect(mine()[0].text).toContain(`${b.label} · Normal · ${t.market} → MX$1,000.00`);
    w.mail.reset();
    expect((await cronFor(plus(day, 4))).status).toBe('sent');
    expect(mine()[0].text).toContain(t.run1);
  });

  // FR-14: el mismo día, la misma variante cuenta UNA vez (`unheld` > `run` > `held`), llegue en el orden que llegue.
  const DEDUP = {
    es: {
      run2: 'No pude revisar si 2 precios cambiaron de golpe; pueden estar publicados sin revisar.',
      run3: 'No pude revisar si 3 precios cambiaron de golpe; pueden estar publicados sin revisar.',
      unheld3: 'No se pudieron retener 3 precios con un cambio grande; pueden estar publicados con el precio nuevo:',
      anyHeld: 'No se pudo actualizar la revisión',
      anyUnheld: ' retener ',
      anyRun: 'No pude revisar',
    },
    en: {
      run2: 'I could not check whether 2 prices changed sharply; they may be published unchecked.',
      run3: 'I could not check whether 3 prices changed sharply; they may be published unchecked.',
      unheld3: '3 prices with a big change could not be held; they may be published at the new price:',
      anyHeld: 'could not be updated',
      anyUnheld: 'could not be held',
      anyRun: 'could not check',
    },
  } as const;

  it.each([
    ['es', '2036-06-02'],
    ['en', '2036-06-12'],
  ] as const)('FR-14 (%s): `held` + `run` de la misma variante ⇒ solo el renglón `run`, en los dos órdenes', async (locale, day) => {
    const d = DEDUP[locale];
    await ownerLocale(locale);
    const heldFirst = await card();
    const runFirst = await card();
    const onlyHeld = await card();
    await variantRow(day, heldFirst.id, 'held', 10_000, 100_000, 10);
    await variantRunRow(day, heldFirst.id, 11);
    await variantRunRow(day, runFirst.id, 10);
    await variantRow(day, runFirst.id, 'held', 10_000, 100_000, 11);
    await variantRow(day, onlyHeld.id, 'held', 10_000, 100_000);
    await openCase(onlyHeld.id);
    expect((await cronFor(day)).status).toBe('sent');
    const text = mine()[0].text;
    expect(text).toContain(TEXTS[locale].held1); // K=1: solo la que no tiene otra fila
    expect(text).toContain(d.run2); // V=2
    expect(text).not.toContain(d.anyUnheld); // M=0
  });

  it.each([
    ['es', '2036-07-02'],
    ['en', '2036-07-12'],
  ] as const)('FR-14 (%s): `run` + `unheld` de la misma variante ⇒ solo `unheld` con su renglón de carta, en los dos órdenes', async (locale, day) => {
    const d = DEDUP[locale];
    await ownerLocale(locale);
    const runFirst = await card();
    const unheldFirst = await card();
    const three = await card(); // las tres filas: gana `unheld`
    await variantRunRow(day, runFirst.id, 10);
    await variantRow(day, runFirst.id, 'unheld', 10_000, 100_000, 11);
    await variantRow(day, unheldFirst.id, 'unheld', 10_000, 200_000, 10);
    await variantRunRow(day, unheldFirst.id, 11);
    await variantRow(day, three.id, 'held', 10_000, 100_000, 9);
    await variantRunRow(day, three.id, 10);
    await variantRow(day, three.id, 'unheld', 10_000, 300_000, 11);
    expect((await cronFor(day)).status).toBe('sent');
    const text = mine()[0].text;
    expect(text).toContain(d.unheld3); // M=3
    const lines = text.split('\n').filter((l) => l.includes(`Carta Aviso ${run}`));
    expect(lines).toHaveLength(3);
    for (const c of [runFirst, unheldFirst, three]) expect(text).toContain(c.label);
    expect(text).not.toContain(d.anyRun); // V=0
    expect(text).not.toContain(d.anyHeld); // K=0
  });

  it.each([
    ['es', '2036-08-02'],
    ['en', '2036-08-12'],
  ] as const)('FR-14 (%s), control: la fila de tanda `run:{uuid}` no se resta: `run` dice 3 y `unheld` dice 1', async (locale, day) => {
    const d = DEDUP[locale];
    await ownerLocale(locale);
    const c = await card();
    await batchRow(day, 3);
    await variantRow(day, c.id, 'unheld', 10_000, 100_000);
    expect((await cronFor(day)).status).toBe('sent');
    const text = mine()[0].text;
    expect(text).toContain(d.run3);
    expect(text).toContain(TEXTS[locale].unheld1);
    expect(text).not.toContain(d.anyHeld);
  });

  it('sin filas, como hoy: `empty`; con «sin asentarse», su renglón va primero', async () => {
    expect((await cronFor('2036-05-02')).status).toBe('empty');
    const c = await card();
    const day = '2036-05-12';
    await w.h.prisma.auditLog.create({ data: { action: STUCK, entityType: 'PriceReviewCase', entityId: `nk-${run}`, createdAt: mx(day, 12), after: {} } });
    await variantRow(day, c.id, 'held', 10_000, 100_000);
    await openCase(c.id);
    expect((await cronFor(day)).status).toBe('sent');
    const text = mine()[0].text;
    expect(text.indexOf('Precios retenidos sin asentarse: 1.')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Precios retenidos sin asentarse: 1.')).toBeLessThan(text.indexOf(TEXTS.es.held1));
  });

  it('FR-7: 100 variantes con caso y toda escritura rechazada ⇒ 100 vigentes y el resumen dice 100, con 2 esperas en total', async () => {
    const ingest = w.h.app.get(PriceIngestService);
    const review = w.h.app.get(PriceReviewService);
    const waits: number[] = [];
    jest.spyOn(review, 'brakePause').mockImplementation(async (ms: number) => void waits.push(ms));
    const today = new Date(`${ymd(new Date())}T00:00:00.000Z`);
    const ids: string[] = [];
    for (let n = 0; n < 100; n += 1) {
      const { id } = await card();
      ids.push(id);
      for (const [cents, back] of [[10_000, 1], [200_000, 0]]) {
        await w.h.prisma.priceReference.create({
          data: { cardId: id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceMxnCents: cents, capturedDate: new Date(today.getTime() - back * 86_400_000), refKind: 'market' },
        });
      }
      await w.h.prisma.priceReviewCase.create({
        data: { cardId: id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', axis: 'sell', proposedMxnCents: 100_000, baselineMxnCents: 10_000, jumpFactorMilli: 10_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'open', chainStartedAt: new Date() },
      });
    }
    await w.h.prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION frd_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'frd: escritura rechazada'; END $$`);
    await w.h.prisma.$executeRawUnsafe(`CREATE TRIGGER frd_reject BEFORE INSERT OR UPDATE ON "PriceReviewCase" FOR EACH ROW EXECUTE FUNCTION frd_reject()`);
    try {
      await (ingest as unknown as { runPriceCandado(k: unknown[], o: { rounds: boolean }): Promise<void> }).runPriceCandado(
        ids.map((cardId) => ({ cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal' })),
        { rounds: true },
      );
    } finally {
      await w.h.prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS frd_reject ON "PriceReviewCase"');
      await w.h.prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS frd_reject()');
    }
    expect(waits).toEqual([5_000, 30_000]);
    expect(await w.h.prisma.priceReviewCase.count({ where: { cardId: { in: ids }, status: 'open' } })).toBe(100);
    expect((await cronFor(openDay())).status).toBe('sent');
    expect(mine()[0].text).toContain('No se pudo actualizar la revisión de 100 precios retenidos. Siguen retenidos.');
  }, 180_000);

  it.each(['es', 'en'] as const)('FR-13 (%s): el juicio que lanza, en dos corridas del mismo día ⇒ 1 precio, texto singular de `run`', async (locale) => {
    const BOOM = 777_700;
    await ownerLocale(locale);
    const ingest = w.h.app.get(PriceIngestService);
    const { id } = await card();
    const today = new Date(`${ymd(new Date())}T00:00:00.000Z`);
    await w.h.prisma.priceReference.create({
      data: { cardId: id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceMxnCents: BOOM, capturedDate: today, refKind: 'market' },
    });
    const real = robustMarket.decideLock;
    jest.spyOn(robustMarket, 'decideLock').mockImplementation((r, base, dial) => {
      if (r.robustMarketMxnCents === BOOM) throw new Error('juicio roto');
      return real(r, base, dial);
    });
    const sweep = () =>
      (ingest as unknown as { runPriceCandado(k: unknown[]): Promise<void> }).runPriceCandado([{ cardId: id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal' }]);
    await sweep();
    await sweep();
    expect(await w.h.prisma.auditLog.count({ where: { action: BRAKE, entityId: `${id}|raw|raw:NM|normal` } })).toBe(2);
    expect((await cronFor(openDay())).status).toBe('sent');
    expect(mine()[0].text).toContain(TEXTS[locale].run1);
  });
});
