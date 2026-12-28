/**
 * E2E — §FRENO-RETENCION §2, bloque C (FR-14 a FR-17): ventana de 08:00 a 08:00, clasificación contra el caso VIGENTE al armar el
 * correo y todas las cartas nombradas con su «Qué hacer». Filas `pricing.brake_failed` → `SpendDigestService.run` → doble de correo.
 */
import { randomUUID } from 'crypto';
import { seedE2E } from '../../prisma/seed-e2e';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { SpendDigestService } from '../../src/modules/spend-alerts/spend-digest.service';
import { createSpendWorld, SpendWorld } from './helpers/spend-db';

const BRAKE = 'pricing.brake_failed';

const ROUTE = {
  es: 'Inventario (editar) → Master Set → la carta → Precios → Venta (y Compra) → «Override» → «Guardar precios»',
  en: 'Inventory (edit) → Master Set → the card → Prices → Sell (and Buy) → “Override” → “Save prices”',
} as const;

const T = {
  es: {
    held1: 'No se pudo actualizar la revisión de 1 precio retenido. Sigue retenido. No tienes que hacer nada.',
    held2: 'No se pudo actualizar la revisión de 2 precios retenidos. Siguen retenidos. No tienes que hacer nada.',
    ready1: '1 precio cuya revisión falló ya está retenido. No tienes que hacer nada; puedes decidirlo en «Ver precios por revisar».',
    ready2: '2 precios cuya revisión falló ya están retenidos. No tienes que hacer nada; puedes decidirlos en «Ver precios por revisar».',
    unheld1: 'No se pudo retener 1 precio con un cambio grande; puede estar publicado con el precio nuevo:',
    unheld: (n: number) => `No se pudieron retener ${n} precios con un cambio grande; pueden estar publicados con el precio nuevo:`,
    unheldDo: `Qué hacer: mira cada precio de la lista. Si está bien, nada; si no: ${ROUTE.es} (en Venta es antes de IVA y comisión; queda fijo hasta que lo quites). No cuentes con que se retenga solo.`,
    run1: 'No pude revisar si 1 precio cambió de golpe; puede estar publicado sin revisar.',
    run: (n: number) => `No pude revisar si ${n} precios cambiaron de golpe; pueden estar publicados sin revisar.`,
    runDo: `Qué hacer: no todos habrán cambiado. Mira primero los de arriba: son los que más cambiaron. Si uno no te cuadra: ${ROUTE.es} (en Venta es antes de IVA y comisión; queda fijo hasta que lo quites).`,
    market: 'mercado',
    inventory: 'Abrir Inventario',
    any: ['No se pudo actualizar', 'ya está retenido', 'ya están retenidos', ' retener ', 'No pude revisar'],
  },
  en: {
    held1: 'The review of 1 held price could not be updated. It is still held. Nothing for you to do.',
    held2: 'The review of 2 held prices could not be updated. They are still held. Nothing for you to do.',
    ready1: '1 price whose check failed is now held. Nothing for you to do; you can decide it under “View prices to review”.',
    ready2: '2 prices whose check failed are now held. Nothing for you to do; you can decide them under “View prices to review”.',
    unheld1: '1 price with a big change could not be held; it may be published at the new price:',
    unheld: (n: number) => `${n} prices with a big change could not be held; they may be published at the new price:`,
    unheldDo: `What to do: check each price on the list. If it is right, nothing; if not: ${ROUTE.en} (Sell is before VAT and the payment fee; it stays until you remove it). Do not count on it being held automatically.`,
    run1: 'I could not check whether 1 price changed sharply; it may be published unchecked.',
    run: (n: number) => `I could not check whether ${n} prices changed sharply; they may be published unchecked.`,
    runDo: `What to do: not all will have changed. Check the top ones first: they changed the most. If one looks wrong: ${ROUTE.en} (Sell is before VAT and the payment fee; it stays until you remove it).`,
    market: 'market',
    inventory: 'Open Inventory',
    any: ['could not be updated', 'is now held', 'are now held', 'could not be held', 'could not check'],
  },
} as const;

describe('E2E — §FRENO-RETENCION: los avisos del resumen de las 08:00 (FR-14 a FR-17)', () => {
  let w: SpendWorld;
  let digest: SpendDigestService;
  const run = randomUUID().slice(0, 8);
  let setId: string;
  const cardIds: string[] = [];
  let seq = 0;

  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  /** La hora `h:m` de México del día civil `day` (México: UTC−6). */
  const mx = (day: string, h: number, m = 0) => new Date(new Date(`${day}T00:00:00.000Z`).getTime() + ((h + 6) * 60 + m) * 60_000);
  const plus = (day: string, n: number) => ymd(new Date(new Date(`${day}T00:00:00.000Z`).getTime() + n * 86_400_000));
  /** El resumen del día `day`: sale a las 08:00 MX del día siguiente. */
  const cronFor = (day: string) => digest.run({ now: mx(plus(day, 1), 8) });
  const mine = () => w.mail.sent.filter((x) => x.to === w.owner.email);
  const ownerLocale = (locale: 'es' | 'en') => w.h.prisma.user.update({ where: { id: w.owner.id }, data: { locale } });
  const clean = async () => {
    await w.h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.' } } });
    await w.h.prisma.auditLog.deleteMany({ where: { entityType: 'SpendDigestRun' } });
    await w.h.prisma.spendDigestRun.deleteMany({});
    await w.h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
  };

  type Card = { id: string; vk: string; label: string };
  async function card(): Promise<Card> {
    seq += 1;
    const c = await w.h.prisma.card.create({
      data: { externalId: `frv-${run}-${seq}`, setId, name: `Carta Freno ${run} ${seq}`, number: String(seq), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] },
    });
    cardIds.push(c.id);
    return { id: c.id, vk: `${c.id}|raw|raw:NM|normal`, label: `Carta Freno ${run} ${seq} ${seq} (Set Freno ${run})` };
  }
  const cards = async (n: number) => {
    const out: Card[] = [];
    for (let i = 0; i < n; i += 1) out.push(await card());
    return out;
  };
  const dims = (c: Card) => ({ cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal' });
  /** `written` = hora en que la fila se escribió (`createdAt`); `at` = hora del fallo (por omisión, la misma). */
  async function row(entityId: string, after: Record<string, unknown>, written: Date, at: Date = written) {
    await w.h.prisma.auditLog.create({ data: { action: BRAKE, entityType: 'PriceBrake', entityId, createdAt: written, after: { ...after, at: at.toISOString() } } });
  }
  const held = (c: Card, written: Date) => row(c.vk, { state: 'held', ...dims(c), fromCents: 10_000, toCents: 100_000 }, written);
  const unheld = (c: Card, from: number | null, to: number, written: Date, at?: Date) =>
    row(c.vk, { state: 'unheld', ...dims(c), fromCents: from, toCents: to }, written, at);
  const runOne = (c: Card, written: Date) => row(c.vk, { state: 'run', ...dims(c) }, written);
  const runBatch = (cs: Card[], written: Date) => row(`run:${randomUUID()}`, { state: 'run', keys: cs.map((c) => c.vk) }, written);
  const openCase = (c: Card, baseline: number | null, createdAt: Date) =>
    w.h.prisma.priceReviewCase.create({
      data: { ...dims(c), productType: 'raw', finish: 'normal', axis: 'sell', proposedMxnCents: 90_000, baselineMxnCents: baseline, jumpFactorMilli: 9_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'open', createdAt },
    });
  const market = (c: Card, cents: number, day: string) =>
    w.h.prisma.priceReference.create({
      data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceMxnCents: cents, capturedDate: new Date(`${day}T00:00:00.000Z`), evidenceDate: new Date(`${day}T00:00:00.000Z`), refKind: 'market' },
    });
  const lineOf = (text: string, c: Card) => text.split('\n').filter((l) => l.includes(c.label));

  beforeAll(async () => {
    w = await createSpendWorld();
    await seedE2E(w.h.prisma);
    digest = w.h.app.get(SpendDigestService);
    setId = (await w.h.prisma.cardSet.create({ data: { externalId: `frv-${run}`, name: `Set Freno ${run}` } })).id;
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
    await w.h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await w.h.prisma.card.deleteMany({ where: { id: { in: cardIds } } }).catch(() => undefined);
    await w.h.prisma.cardSet.deleteMany({ where: { id: setId } }).catch(() => undefined);
    await w.close();
  });

  describe('FR-14: variante sin caso al enviar, filas en cualquier orden', () => {
    it.each(['es', 'en'] as const)('(%s) `held`+`run` ⇒ solo `run`', async (l) => {
      const t = T[l];
      await ownerLocale(l);
      const day = '2036-03-02';
      const [a, b] = await cards(2);
      await held(a, mx(day, 10));
      await runOne(a, mx(day, 11));
      await runOne(b, mx(day, 10));
      await held(b, mx(day, 11));
      expect((await cronFor(day)).status).toBe('sent');
      const text = mine()[0].text;
      expect(text).toContain(t.run(2));
      expect(lineOf(text, a)).toHaveLength(1);
      expect(lineOf(text, b)).toHaveLength(1);
      for (const s of t.any.slice(0, 4)) expect(text).not.toContain(s);
    });

    it.each(['es', 'en'] as const)('(%s) `run`+`unheld` ⇒ solo `unheld`', async (l) => {
      const t = T[l];
      await ownerLocale(l);
      const day = '2036-03-05';
      const [a, b] = await cards(2);
      await runOne(a, mx(day, 10));
      await unheld(a, 10_000, 100_000, mx(day, 11));
      await unheld(b, 10_000, 200_000, mx(day, 10));
      await runOne(b, mx(day, 11));
      expect((await cronFor(day)).status).toBe('sent');
      const text = mine()[0].text;
      expect(text).toContain(t.unheld(2));
      expect(lineOf(text, a)).toHaveLength(1);
      expect(lineOf(text, b)).toHaveLength(1);
      expect(text).not.toContain(t.any[4]);
      expect(text).not.toContain(t.any[0]);
    });

    it('solo `held` y sin caso ⇒ no sale (día `empty`); con caso ⇒ `held`', async () => {
      const day = '2036-03-08';
      const [a] = await cards(1);
      await held(a, mx(day, 10));
      expect((await cronFor(day)).status).toBe('empty');
      expect(mine()).toHaveLength(0);
      await openCase(a, 10_000, mx(day, 9));
      await w.h.prisma.spendDigestRun.deleteMany({});
      expect((await cronFor(day)).status).toBe('sent');
      expect(mine()[0].text).toContain(T.es.held1);
      expect(mine()[0].text).not.toContain(T.es.inventory);
    });
  });

  describe('FR-16: el caso vigente al armar el correo', () => {
    it.each(['es', 'en'] as const)('(%s) `unheld` cuya base guarda un caso abierto antes de enviar, y `run` con caso anterior al fallo ⇒ solo `ready`', async (l) => {
      const t = T[l];
      await ownerLocale(l);
      const day = '2036-04-02';
      const [a, b] = await cards(2);
      await unheld(a, 10_000, 90_000, mx(day, 10));
      await openCase(a, 10_000, mx(day, 12)); // nació DESPUÉS del fallo: la base lo cubre
      await openCase(b, 10_000, mx(day, 9)); // nació ANTES del fallo de su `run`
      await runOne(b, mx(day, 10));
      expect((await cronFor(day)).status).toBe('sent');
      const text = mine()[0].text;
      expect(text).toContain(t.ready2);
      expect(text).not.toContain(t.any[3]);
      expect(text).not.toContain(t.any[4]);
      expect(text).not.toContain(t.inventory);
    });

    it('un fallo a las 06:00 MX del día D sale a las 08:00 de D y no el D+1', async () => {
      const d = '2036-04-06';
      const [a] = await cards(1);
      await unheld(a, 10_000, 90_000, mx(d, 6));
      expect((await cronFor(plus(d, -1))).status).toBe('sent'); // sale a las 08:00 de D
      expect(mine()[0].text).toContain(T.es.unheld1);
      w.mail.reset();
      expect((await cronFor(d)).status).toBe('empty'); // 08:00 de D+1
      expect(mine()).toHaveLength(0);
    });

    it('100→300 sin retener y 300→900 retenido ⇒ sigue `unheld`; `run` con caso posterior ⇒ sigue `run`', async () => {
      const day = '2036-04-10';
      const [a, b] = await cards(2);
      await unheld(a, 10_000, 30_000, mx(day, 10));
      await openCase(a, 30_000, mx(day, 12));
      await runOne(b, mx(day, 10));
      await openCase(b, 10_000, mx(day, 12));
      expect((await cronFor(day)).status).toBe('sent');
      const text = mine()[0].text;
      expect(text).toContain(T.es.unheld1);
      expect(text).toContain(T.es.run1);
      expect(text).not.toContain(T.es.any[1]);
      expect(text).not.toContain(T.es.any[0]);
    });

    it('la cobertura `unheld` mira la base de la fila MÁS ANTIGUA y el precio nuevo, el de la MÁS NUEVA', async () => {
      const day = '2036-04-14';
      const [a] = await cards(1);
      await unheld(a, 30_000, 90_000, mx(day, 12));
      await unheld(a, 10_000, 30_000, mx(day, 10)); // la más antigua
      await openCase(a, 30_000, mx(day, 13));
      expect((await cronFor(day)).status).toBe('sent');
      const [line] = lineOf(mine()[0].text, a);
      expect(line).toContain('mercado MX$100.00 → MX$900.00');
    });

    it('`unheld` sin base (`fromCents` nulo) con caso vigente sin base ⇒ no está cubierta ⇒ sigue `unheld`', async () => {
      const day = '2036-04-18';
      const [a] = await cards(1);
      await unheld(a, null, 90_000, mx(day, 10));
      await openCase(a, null, mx(day, 9));
      expect((await cronFor(day)).status).toBe('sent');
      expect(mine()[0].text).toContain(T.es.unheld1);
      expect(mine()[0].text).not.toContain(T.es.any[1]);
    });
  });

  it.each(['es', 'en'] as const)('FR-17 (%s): la lectura común cae 2 veces, 3 variantes, 1 con caso ⇒ `run` 2 y `ready` 1', async (l) => {
    const t = T[l];
    await ownerLocale(l);
    const ingest = w.h.app.get(PriceIngestService);
    const [a, b, c] = await cards(3);
    await openCase(c, 10_000, new Date(Date.now() - 3_600_000));
    jest.spyOn(w.h.app.get(PricingService), 'arbiterDetailForKeys').mockRejectedValue(new Error('lectura caída'));
    const sweep = () =>
      (ingest as unknown as { runPriceCandado(k: unknown[]): Promise<void> }).runPriceCandado([a, b, c].map(dims));
    await sweep();
    await sweep();
    // El día resumido cuya ventana [08:00, 08:00) contiene AHORA.
    expect((await cronFor(ymd(new Date(Date.now() - 14 * 3_600_000)))).status).toBe('sent');
    const text = mine()[0].text;
    expect(text).toContain(t.run(2));
    expect(text).toContain(t.ready1);
    expect(lineOf(text, a)).toHaveLength(1);
    expect(lineOf(text, b)).toHaveLength(1);
    expect(lineOf(text, c)).toHaveLength(0);
  });

  describe('FR-15: todas las cartas, con su «Qué hacer»', () => {
    it.each(['es', 'en'] as const)('(%s) 7 `unheld` + tanda `run` de 8 ⇒ las 15 nombradas, `run` por cambio en proporción y «Abrir Inventario»', async (l) => {
      const t = T[l];
      await ownerLocale(l);
      const day = '2036-08-10';
      const lost = await cards(7);
      for (const [i, c] of lost.entries()) await unheld(c, 10_000, 30_000 + i * 1_000, mx(day, 10));
      const [tenth, double, noPrior, flat, up11, up12, up13, up14] = await cards(8);
      const moves: [Card, number][] = [
        [double, 20_000],
        [up11, 11_000],
        [up12, 12_000],
        [up13, 13_000],
        [up14, 14_000],
        [tenth, 1_000],
      ];
      for (const [c, now] of moves) {
        await market(c, 10_000, plus(day, -1));
        await market(c, now, day);
      }
      // El barrido del día siguiente repite el precio nuevo (serie diaria): el «anterior» sigue siendo el de antes del fallo.
      await market(tenth, 1_000, plus(day, 1));
      // Una fila más vieja y otra de OTRA fuente no son el anterior.
      await market(double, 40_000, plus(day, -5));
      await w.h.prisma.priceReference.create({
        data: { cardId: double.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgdex', priceMxnCents: 500, capturedDate: new Date(`${plus(day, -1)}T00:00:00.000Z`), evidenceDate: new Date(`${plus(day, -1)}T00:00:00.000Z`), refKind: 'market' },
      });
      // Precio sin cambio desde hace un mes (serie write-on-change: solo avanza `evidenceDate`).
      await w.h.prisma.priceReference.create({
        data: { cardId: flat.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceMxnCents: 7_000, capturedDate: new Date(`${plus(day, -30)}T00:00:00.000Z`), evidenceDate: new Date(`${day}T00:00:00.000Z`), refKind: 'market' },
      });
      await market(noPrior, 30_000, day);
      await runBatch([noPrior, flat, up11, up12, double, up13, up14, tenth], mx(day, 10));

      expect((await cronFor(day)).status).toBe('sent');
      const text = mine()[0].text;
      for (const c of [...lost, tenth, double, noPrior, flat, up11, up12, up13, up14]) expect(lineOf(text, c)).toHaveLength(1);
      expect(text).toContain(t.unheld(7));
      expect(text).toContain(t.unheldDo);
      expect(text).toContain(t.run(8));
      expect(text).toContain(t.runDo);
      expect(text).toContain(`${t.inventory}: `);
      expect(text).not.toContain(l === 'es' ? 'Y 2 más' : 'And 2 more');

      const line = (c: Card) => lineOf(text, c)[0];
      expect(line(lost[6])).toContain(`${t.market} MX$100.00 → MX$360.00`);
      expect(line(tenth)).toContain(`${t.market} MX$100.00 → MX$10.00`);
      expect(line(double)).toContain(`${t.market} MX$100.00 → MX$200.00`);
      expect(line(flat)).toContain(`${t.market} MX$70.00 → MX$70.00`);
      expect(line(noPrior)).toContain(`${t.market} → MX$300.00`);
      const at = (c: Card) => text.indexOf(c.label);
      const order = [tenth, double, up14, up13, up12, up11, flat, noPrior].map(at);
      expect(order).toEqual([...order].sort((x, y) => x - y));
      // Cada grupo: su renglón, su «Qué hacer» y después sus cartas.
      expect(text.indexOf(t.unheld(7))).toBeLessThan(text.indexOf(t.unheldDo));
      for (const c of lost) expect(at(c)).toBeGreaterThan(text.indexOf(t.unheldDo));
      for (const c of lost) expect(at(c)).toBeLessThan(text.indexOf(t.run(8)));
      expect(text.indexOf(t.run(8))).toBeLessThan(text.indexOf(t.runDo));
      expect(at(tenth)).toBeGreaterThan(text.indexOf(t.runDo));
    });

    it('solo `run` ⇒ también «Abrir Inventario»; una variante sin mercado sigue nombrada', async () => {
      const day = '2036-08-20';
      const [a] = await cards(1);
      await runOne(a, mx(day, 10));
      expect((await cronFor(day)).status).toBe('sent');
      const text = mine()[0].text;
      expect(lineOf(text, a)).toEqual([`${a.label} · Normal · mercado → —`]);
      expect(text).toContain('Abrir Inventario: ');
    });
  });

  it('1,200 variantes en `run` ⇒ casos y mercado se leen por tandas de 500 (3 y 3 lecturas, no una por carta)', async () => {
    const day = '2036-09-10';
    const keys = Array.from({ length: 1_200 }, () => `${randomUUID()}|raw|raw:NM|normal`);
    await row(`run:${randomUUID()}`, { state: 'run', keys }, mx(day, 10));
    const pricing = w.h.app.get(PricingService);
    const cases = jest.spyOn(pricing, 'vigenteReviewCases');
    const quotes = jest.spyOn(pricing as unknown as { admittedQuoteRowsByKey: (k: unknown[]) => Promise<unknown> }, 'admittedQuoteRowsByKey');
    expect((await cronFor(day)).status).toBe('sent');
    expect(cases.mock.calls.map(([k]) => k.length)).toEqual([500, 500, 200]);
    expect(quotes.mock.calls.map(([k]) => k.length)).toEqual([500, 500, 200]);
    expect(mine()[0].text).toContain(T.es.run(1_200));
  });

  describe('ventana y envío', () => {
    it('una fila escrita TARDE con un `at` viejo sale en el resumen de la ventana en que se ESCRIBIÓ', async () => {
      const day = '2036-05-10';
      const [a] = await cards(1);
      await unheld(a, 10_000, 90_000, mx(day, 12), mx(plus(day, -3), 6));
      expect((await cronFor(day)).status).toBe('sent');
      expect(lineOf(mine()[0].text, a)).toHaveLength(1);
    });

    it('entre las 08:00 y el envío real: la fila de las 07:59 sale en este resumen; las de las 08:00 y 08:05, solo en el siguiente', async () => {
      const day = '2036-05-20';
      const [before, edge, late] = await cards(3);
      await unheld(before, 10_000, 90_000, mx(plus(day, 1), 7, 59));
      await unheld(edge, 10_000, 90_000, mx(plus(day, 1), 8, 0));
      await unheld(late, 10_000, 90_000, mx(plus(day, 1), 8, 5));
      // El job se atrasa: arma y manda a las 08:30.
      expect((await digest.run({ now: mx(plus(day, 1), 8, 30) })).status).toBe('sent');
      const first = mine()[0].text;
      expect(lineOf(first, before)).toHaveLength(1);
      expect(lineOf(first, edge)).toHaveLength(0);
      expect(lineOf(first, late)).toHaveLength(0);
      w.mail.reset();
      expect((await cronFor(plus(day, 1))).status).toBe('sent');
      const second = mine()[0].text;
      expect(lineOf(second, before)).toHaveLength(0);
      expect(lineOf(second, edge)).toHaveLength(1);
      expect(lineOf(second, late)).toHaveLength(1);
    });
  });

  describe('lo que no se puede leer', () => {
    it('consulta `vigenteReviewCases` caída ⇒ bloque sin leer (`failed`); al 3.er intento sale sin él y las filas vuelven con «del día» cuando se lee', async () => {
      const day = '2036-06-02';
      const [a] = await cards(1);
      await unheld(a, 10_000, 90_000, mx(day, 10));
      const spy = jest.spyOn(w.h.app.get(PricingService), 'vigenteReviewCases').mockRejectedValue(new Error('consulta caída'));
      expect((await cronFor(day)).status).toBe('failed');
      expect((await digest.run({ day, now: mx(plus(day, 1), 9) })).status).toBe('failed');
      expect(mine()).toHaveLength(0);
      expect((await digest.run({ day, now: mx(plus(day, 1), 10) })).status).toBe('sent');
      expect(mine()[0].text).toContain('No pude leer los precios sin asentarse');
      expect(lineOf(mine()[0].text, a)).toHaveLength(0);
      spy.mockRestore();
      w.mail.reset();
      expect((await cronFor(plus(day, 1))).status).toBe('sent');
      expect(mine()[0].text).toContain('(del ');
      expect(lineOf(mine()[0].text, a)).toHaveLength(1);
    });

    it.each([
      ['sin `at`', { state: 'unheld', cardId: 'x', productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', fromCents: 1, toCents: 2 }],
      ['`run` de tanda sin `keys`', { state: 'run', variants: 3, at: '2036-07-02T10:00:00.000Z' }],
      ['`keys` con una clave rota', { state: 'run', keys: ['solo-una-parte'], at: '2036-07-02T10:00:00.000Z' }],
    ])('fila ilegible (%s) ⇒ todo el bloque sin leer, no se salta', async (_name, after) => {
      const day = '2036-07-02';
      const [a] = await cards(1);
      await unheld(a, 10_000, 90_000, mx(day, 10));
      await w.h.prisma.auditLog.create({ data: { action: BRAKE, entityType: 'PriceBrake', entityId: `run:${randomUUID()}`, createdAt: mx(day, 11), after } });
      expect((await cronFor(day)).status).toBe('failed');
      expect(mine()).toHaveLength(0);
    });
  });
});
