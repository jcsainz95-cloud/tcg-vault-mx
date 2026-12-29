/**
 * price-reference-retention.e2e-spec.ts — 💰 §PRECIOS-RETENCION (`docs/DECISIONES.md`), RET-1…RET-8 contra Postgres REAL.
 * El job borra sobre TODA la tabla y la base de CI se comparte: antes de cada prueba se corre una vez para drenar las filas viejas que
 * otras suites hayan dejado, así los conteos de borrados son solo de las cartas propias (la suite corre en banda).
 */
import { randomUUID } from 'crypto';
import { Finish, Prisma, PriceRefKind, PriceSource, ProductType } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { FakePpt, FakeTcgcsv, Fixture, addProduct, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';
import { PriceReferenceRetentionService, RETENTION_AUDIT_ACTION } from '../../src/modules/pricing/price-reference-retention.service';
import { lockPriceWriteExclusive, lockPriceWriteShared } from '../../src/modules/pricing/price-write-lock';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { SetValueService } from '../../src/modules/catalog/set-value.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { SEALED_SALE_PRICE_INCLUDE } from '../../src/common/money';
import { variantKey } from '../../src/common/variant-key';
import type { SaleItem } from '../../src/modules/pricing/sale-decision.service';

jest.setTimeout(120_000);

const DIAL = 'price_arbiter_freshness_days';
const day = (ago: number) => new Date(`${new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** RET-Q3: la base no promete orden de filas (y borrar lo cambia) ⇒ lo que se compara se ordena aquí, por datos. */
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Entradas de un mapa por su clave de variante (única en el mapa; no se quita ni se junta ninguna). */
const byKey = <V,>(m: Map<string, V>) => [...m].sort(([a], [b]) => byText(a, b));

interface RowSpec {
  ago: number;
  evidenceAgo?: number;
  source?: PriceSource;
  price?: number;
  manual?: boolean;
  refKind?: PriceRefKind;
  cardProductId?: string;
  finish?: Finish;
  productType?: ProductType;
  gradeKey?: string;
}

describe('E2E — §PRECIOS-RETENCION: job price-reference-retention', () => {
  let h: E2EHarness;
  let job: PriceReferenceRetentionService;
  let pricing: PricingService;
  let settings: SettingsService;
  let prevDial: { valueJson: unknown } | null = null;
  let fixtures: Fixture[] = [];

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(new FakeTcgcsv(), new FakePpt()));
    job = h.app.get(PriceReferenceRetentionService);
    pricing = h.app.get(PricingService);
    settings = h.app.get(SettingsService);
    prevDial = await h.prisma.configSetting.findUnique({ where: { key: DIAL }, select: { valueJson: true } });
  });
  beforeEach(async () => {
    await h.prisma.configSetting.deleteMany({ where: { key: DIAL } });
    await job.run();
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await cleanup(h.prisma, fixtures);
    fixtures = [];
  });
  afterAll(async () => {
    await h.prisma.configSetting.deleteMany({ where: { key: DIAL } });
    if (prevDial) await h.prisma.configSetting.create({ data: { key: DIAL, valueJson: prevDial.valueJson as Prisma.InputJsonValue } });
    await h.close();
  });

  async function card(finishes: Finish[] = ['normal', 'holofoil', 'reverse_holo']) {
    const fx = await newFixture(h.prisma, 'ret');
    fixtures.push(fx);
    const c = await addProduct(h.prisma, fx, `Ret ${randomUUID().slice(0, 6)}`, finishes);
    return { ...c, setId: fx.setId, fx };
  }

  async function row(cardId: string, s: RowSpec): Promise<string> {
    const r = await h.prisma.priceReference.create({
      data: {
        cardId,
        productType: s.productType ?? 'raw',
        gradeKey: s.gradeKey ?? 'raw:NM',
        finish: s.finish ?? 'normal',
        source: s.source ?? 'tcgdex',
        priceMxnCents: s.price ?? 10_000,
        capturedDate: day(s.ago),
        evidenceDate: s.evidenceAgo === undefined ? null : day(s.evidenceAgo),
        isManualOverride: s.manual ?? false,
        refKind: s.refKind ?? 'market',
        cardProductId: s.cardProductId ?? null,
      },
    });
    return r.id;
  }
  const alive = async (ids: string[]) => {
    const found = new Set((await h.prisma.priceReference.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id));
    return ids.map((id) => found.has(id));
  };
  /** Días de antigüedad (por `capturedDate`) de las filas que quedan de esa carta y fuente. */
  const ages = async (cardId: string, source: PriceSource = 'tcgdex') =>
    (await h.prisma.priceReference.findMany({ where: { cardId, source }, orderBy: { capturedDate: 'desc' } })).map((r) =>
      Math.round((day(0).getTime() - r.capturedDate.getTime()) / 86_400_000),
    );
  const audits = () => h.prisma.auditLog.findMany({ where: { action: RETENTION_AUDIT_ACTION }, orderBy: { createdAt: 'asc' } });
  const setDial = (value: unknown) =>
    h.prisma.configSetting.create({ data: { key: DIAL, valueJson: value as Prisma.InputJsonValue } });
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  /**
   * RET-Q5: el job recorre TODAS las cartas en bloques por id ⇒ en una base compartida, en qué lote o instante llega a la carta propia
   * depende de cuántas haya. Quien necesita saberlo acota el recorrido a ella (espía de la prueba; `restoreAllMocks` lo quita).
   */
  function scanOnly(cardId: string) {
    const original = h.prisma.card.findMany.bind(h.prisma.card) as (a: Prisma.CardFindManyArgs) => Promise<unknown>;
    return jest
      .spyOn(h.prisma.card, 'findMany')
      .mockImplementation(((a: Prisma.CardFindManyArgs) => original({ ...a, where: { AND: [a.where ?? {}, { id: cardId }] } })) as never);
  }

  it('RET-1: serie de 30 días ⇒ quedan las de fecha ≥ hoy−14 y ninguna anterior (cardmarket y tcgdex); bitácora', async () => {
    const c = await card();
    for (const source of ['cardmarket', 'tcgdex'] as const) for (const ago of range(0, 29)) await row(c.cardId, { ago, source, evidenceAgo: ago });
    const before = (await audits()).length;
    const res = await job.run();
    expect(await ages(c.cardId, 'cardmarket')).toEqual(range(0, 14));
    expect(await ages(c.cardId, 'tcgdex')).toEqual(range(0, 14));
    expect(res).toMatchObject({ retentionDays: 14, deleted: 30, deletedBySource: { cardmarket: 15, tcgdex: 15 }, capReached: false });
    const log = await audits();
    expect(log.length).toBe(before + 1);
    const last = log[log.length - 1];
    expect(last.actorUserId).toBeNull();
    expect(last.after).toMatchObject({ retentionDays: 14, cutoff: day(14).toISOString().slice(0, 10), deleted: 30, deletedBySource: { cardmarket: 15, tcgdex: 15 }, capReached: false });
    expect(Object.keys(last.after as object).sort()).toEqual(['batches', 'capReached', 'cutoff', 'deleted', 'deletedBySource', 'durationMs', 'retentionDays']);
    expect(JSON.stringify(last.after)).not.toContain(c.cardId);
  });

  it('RET-2: la última fila sigue aunque tenga 60 días; la serie de una sola fila queda intacta', async () => {
    const c = await card();
    const old = [await row(c.cardId, { ago: 80 }), await row(c.cardId, { ago: 70 })];
    const newest = await row(c.cardId, { ago: 60 });
    const only = await row(c.cardId, { ago: 200, finish: 'holofoil' });
    await job.run();
    expect(await alive([...old, newest, only])).toEqual([false, false, true, true]);
  });

  it('RET-3: intactas manuales, otras fuentes, graded_estimate y filas con producto', async () => {
    const c = await card();
    const keep: Record<string, string> = {};
    // Cada caso es una serie con una fila vieja y una más nueva también vieja: sin la condición que la protege, saldría.
    for (const source of ['tcgcsv_singles', 'tcgcsv', 'pokemonpricetracker', 'pokemontcg_io', 'manual'] as const) {
      keep[source] = await row(c.cardId, { ago: 60, source });
      await row(c.cardId, { ago: 50, source });
    }
    keep.manualFlag = await row(c.cardId, { ago: 60, source: 'cardmarket', manual: true });
    await row(c.cardId, { ago: 50, source: 'cardmarket' });
    keep.estimate = await row(c.cardId, { ago: 60, source: 'cardmarket', finish: 'holofoil', refKind: 'graded_estimate' });
    await row(c.cardId, { ago: 50, source: 'cardmarket', finish: 'holofoil', refKind: 'graded_estimate' });
    keep.product = await row(c.cardId, { ago: 60, finish: 'reverse_holo', cardProductId: c.cardProductId });
    await row(c.cardId, { ago: 50, finish: 'reverse_holo', cardProductId: c.cardProductId });
    await row(c.cardId, { ago: 40, finish: 'reverse_holo' });
    await job.run();
    const ids = Object.values(keep);
    expect((await alive(ids)).map((ok, i) => `${Object.keys(keep)[i]}:${ok}`)).toEqual(
      Object.keys(keep).map((k) => `${k}:true`),
    );
  });

  it('punto 1: la dominante debe ser de la MISMA serie, no manual, > 0 y estrictamente mayor en las dos fechas; corte en el borde', async () => {
    const c = await card();
    const other = await card();
    const keep: Record<string, string> = {};
    let n = 0;
    /** Cada caso usa su propia serie (gradeKey distinto) para no cruzarse con los demás. */
    const pair = async (label: string, victim: Partial<RowSpec>, newer: Partial<RowSpec> & { cardId?: string }) => {
      const gradeKey = `raw:${(n += 1)}`;
      keep[label] = await row(c.cardId, { ago: 60, gradeKey, ...victim });
      await row(newer.cardId ?? c.cardId, { ago: 40, gradeKey, ...victim, ...newer });
    };
    await pair('otra_carta', {}, { cardId: other.cardId });
    await pair('otro_tipo', {}, { productType: 'sealed' });
    await pair('otro_grado', {}, { gradeKey: 'raw:otro' });
    await pair('otro_acabado', {}, { finish: 'holofoil' });
    await pair('otra_fuente', { source: 'tcgdex' }, { source: 'cardmarket' });
    await pair('otra_naturaleza', {}, { refKind: 'graded_estimate' });
    await pair('dominante_con_producto', {}, { cardProductId: c.cardProductId });
    await pair('dominante_manual', {}, { manual: true });
    await pair('dominante_en_cero', {}, { price: 0 });
    await pair('dominante_capturada_antes', { ago: 40, evidenceAgo: 60 }, { ago: 50, evidenceAgo: 30 });
    await pair('dominante_misma_fecha_efectiva', { evidenceAgo: 45 }, { evidenceAgo: 45 });
    await pair('dominante_evidencia_menor', { evidenceAgo: 45 }, { evidenceAgo: 55 });
    // Fila vieja cuya evidencia cae dentro del plazo, y fila reciente con evidencia vieja: ambas se conservan.
    await pair('evidencia_reciente', { evidenceAgo: 3 }, { ago: 40, evidenceAgo: 1 });
    await pair('captura_reciente', { ago: 5, evidenceAgo: 60 }, { ago: 1, evidenceAgo: 1 });
    await pair('borde_hoy_menos_14', { ago: 14 }, { ago: 2 });
    const gone = await row(c.cardId, { ago: 15, gradeKey: 'raw:borde15' });
    await row(c.cardId, { ago: 2, gradeKey: 'raw:borde15' });
    await job.run();
    const labels = Object.keys(keep);
    expect((await alive(Object.values(keep))).map((ok, i) => `${labels[i]}:${ok}`)).toEqual(labels.map((l) => `${l}:true`));
    expect(await alive([gone])).toEqual([false]);
  });

  it('punto 1: la fila EXACTAMENTE en el día del corte se conserva, por captura y por evidencia (RET-Q2)', async () => {
    const c = await card();
    // Cada víctima está dominada y solo UNA de sus dos fechas cae en el día del corte: la otra ya es anterior (o el par quedaría cubierto).
    const onCapture = await row(c.cardId, { ago: 14, evidenceAgo: 20, finish: 'normal' });
    await row(c.cardId, { ago: 2, evidenceAgo: 2, finish: 'normal' });
    const onEvidence = await row(c.cardId, { ago: 20, evidenceAgo: 14, finish: 'holofoil' });
    await row(c.cardId, { ago: 2, evidenceAgo: 2, finish: 'holofoil' });
    await job.run();
    expect(await alive([onCapture, onEvidence])).toEqual([true, true]);
  });

  it('RET-4: ningún precio se mueve (lectores, valor del set y precio de venta idénticos antes y después)', async () => {
    const c = await card(['normal', 'holofoil', 'reverse_holo']);
    // RET-9: serie empatada (tcgdex y cardmarket sin cotizar hace > 7 días, mismo día), insertada en orden inverso al preferido.
    for (const [source, price] of [['cardmarket', 42_400], ['tcgdex', 27_900]] as const)
      for (const ago of [10, 30]) await row(c.cardId, { ago, evidenceAgo: ago, finish: 'reverse_holo', source, price: price + ago });
    const ball = await h.prisma.cardProduct.create({
      data: { cardId: c.cardId, tcgplayerProductId: c.productId + 5_000_000, kind: 'variant', pattern: 'poke_ball', name: 'Ret ball', finishes: ['holofoil'] },
    });
    let price = 10_000;
    for (const finish of ['normal', 'holofoil'] as const)
      for (const source of ['tcgdex', 'cardmarket'] as const)
        for (const ago of [1, 3, 20, 25, 40, 90]) await row(c.cardId, { ago, evidenceAgo: ago, finish, source, price: (price += 130) });
    await row(c.cardId, { ago: 45, source: 'manual', manual: true, finish: 'holofoil', price: 55_500 });
    await row(c.cardId, { ago: 16, evidenceAgo: 2, finish: 'normal', source: 'tcgdex', price: 12_345 });
    for (const ago of [2, 50, 80]) await row(c.cardId, { ago, finish: 'holofoil', source: 'tcgdex', cardProductId: ball.id, price: 80_000 - ago * 100 });
    const items: string[] = [];
    for (const finish of ['normal', 'holofoil', 'reverse_holo'] as const) {
      const it = await h.prisma.inventoryItem.create({
        data: { folio: `RET-${randomUUID().slice(0, 8)}`, cardId: c.cardId, productType: 'raw', rawCondition: 'NM', finish, ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date() },
      });
      items.push(it.id);
    }

    const keys = (['normal', 'holofoil', 'reverse_holo'] as const).map((finish) => ({ cardId: c.cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish }));
    const read = async () => {
      const loaded = await h.prisma.inventoryItem.findMany({ where: { id: { in: items } }, orderBy: { id: 'asc' }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } });
      const lp = h.app.get(ListingPriceService);
      const sale = await lp.previewLive(loaded as unknown as SaleItem[], await settings.getIvaDials());
      return JSON.parse(
        JSON.stringify(
          {
            refs: byKey(await pricing.getReferencesBatch(keys)),
            byProduct: byKey(await pricing.getReferencesByCardProductBatch([{ cardProductId: ball.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil' }])),
            quotes: byKey(await pricing.admittedFreshQuotes(keys)).map(([k, qs]) => [
              k,
              [...qs].sort((a, b) => byText(a.source, b.source) || byText(a.capturedDate, b.capturedDate) || a.priceMxnCents - b.priceMxnCents),
            ]),
            finishes: byKey(await pricing.getPricedRawFinishesBatch([c.cardId])).map(([k, v]) => [k, [...v].sort()]),
            stamps: byKey(await pricing.findPatternStampRefs([c.cardId])),
            setValue: await h.app.get(SetValueService, { strict: false }).computeSetValue(c.setId),
            sale: items.map((id) => sale.get(id) ?? null),
          },
          (_k, v) => (typeof v === 'bigint' ? Number(v) : v),
        ),
      );
    };
    const before = await read();
    expect(before.refs.length).toBeGreaterThan(0);
    expect((await pricing.getReferencesBatch([keys[2]])).get(variantKey(keys[2]))).toMatchObject({ referenceMxnCents: 27_910, source: 'tcgdex' });
    expect(before.byProduct.length).toBeGreaterThan(0);
    expect(before.quotes.length).toBeGreaterThan(0);
    expect(before.finishes.length).toBeGreaterThan(0);
    expect(before.stamps.length).toBeGreaterThan(0);
    expect(before.setValue.totalValueMxnCents).toBeGreaterThan(0);
    expect(before.sale.every((s: { kind?: string } | null) => s?.kind === 'priced')).toBe(true);
    const res = await job.run();
    expect(res.deleted).toBeGreaterThanOrEqual(16);
    expect(await read()).toEqual(before);
  });

  it('RET-9: empate de fuentes ⇒ gana tcgdex en lotes de 1, 40 y 80, en el valor del set y en la venta, antes y después de limpiar', async () => {
    const fx = await newFixture(h.prisma, 'ret9');
    fixtures.push(fx);
    const finishes = ['normal', 'holofoil'] as const;
    const cards: string[] = [];
    for (let i = 0; i < 40; i++) cards.push((await addProduct(h.prisma, fx, `Ret9 ${i}`, [...finishes])).cardId);
    const keys = cards.flatMap((cardId) => finishes.map((finish) => ({ cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish })));
    const winner = new Map<string, number>();
    const items: string[] = [];
    let setExpected = 0;
    for (const [i, k] of keys.entries()) {
      const tcgdex = 27_900 + i;
      const cardmarket = 42_400 + i;
      // Cuatro formas del empate: mismo día efectivo (hace 10) y, en la mitad, además con `capturedDate` distinto a favor de cardmarket.
      const tcgdexRow: RowSpec = { ago: i % 4 < 2 ? 10 : 20, evidenceAgo: 10, finish: k.finish, source: 'tcgdex', price: tcgdex };
      const cardmarketRow: RowSpec = { ago: 10, evidenceAgo: 10, finish: k.finish, source: 'cardmarket', price: cardmarket };
      // Orden de inserción en los dos sentidos (el preferido entra al final en la mitad de las claves).
      for (const spec of i % 2 === 0 ? [cardmarketRow, tcgdexRow] : [tcgdexRow, cardmarketRow]) await row(k.cardId, spec);
      // Historia vieja que la limpieza sí borra.
      for (const source of ['cardmarket', 'tcgdex'] as const) await row(k.cardId, { ago: 40, evidenceAgo: 40, finish: k.finish, source, price: 90_000 });
      winner.set(variantKey(k), tcgdex);
      if (k.finish === 'normal') setExpected += tcgdex;
      items.push(
        (
          await h.prisma.inventoryItem.create({
            data: { folio: `RET9-${randomUUID().slice(0, 8)}`, cardId: k.cardId, productType: 'raw', rawCondition: 'NM', finish: k.finish, ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date() },
          })
        ).id,
      );
    }
    const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));
    const expected = [...winner].sort();
    const check = async (moment: string) => {
      const dials = await settings.getIvaDials();
      const lp = h.app.get(ListingPriceService);
      for (const size of [1, 40, 80]) {
        const refs: [string, number | undefined][] = [];
        for (const part of chunks(keys, size))
          for (const [vk, ref] of await pricing.getReferencesBatch(part)) refs.push([vk, ref.referenceMxnCents]);
        expect([moment, size, refs.sort()]).toEqual([moment, size, expected]);
        const sale: [string, number | null][] = [];
        for (const part of chunks(items, size)) {
          const loaded = await h.prisma.inventoryItem.findMany({ where: { id: { in: part } }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } });
          const decided = await lp.previewLive(loaded as unknown as SaleItem[], dials);
          for (const it of loaded) sale.push([variantKey({ cardId: it.cardId!, productType: 'raw', gradeKey: 'raw:NM', finish: it.finish }), decided.get(it.id)?.reference.referenceMxnCents ?? null]);
        }
        expect([moment, size, sale.sort()]).toEqual([moment, size, expected]);
      }
      const set = await h.app.get(SetValueService, { strict: false }).computeSetValue(fx.setId);
      expect([moment, set.totalValueMxnCents]).toEqual([moment, setExpected]);
    };
    await check('antes');
    expect((await job.run()).deleted).toBeGreaterThanOrEqual(160);
    await check('después');
  });

  it('RET-5: frescura 7 ⇒ plazo 14; 30 ⇒ 37', async () => {
    await setDial(7);
    expect(await job.run()).toMatchObject({ retentionDays: 14 });
    await h.prisma.configSetting.update({ where: { key: DIAL }, data: { valueJson: 30 } });
    const c = await card();
    for (const ago of [1, 36, 37, 38]) await row(c.cardId, { ago });
    expect(await job.run()).toMatchObject({ retentionDays: 37, deleted: 1 });
    expect(await ages(c.cardId)).toEqual([1, 36, 37]);
  });

  it('RET-5: un dial corto (1 día) no baja el plazo de 14', async () => {
    await setDial(1);
    const c = await card();
    for (const ago of [1, 13, 14, 15]) await row(c.cardId, { ago });
    expect(await job.run()).toMatchObject({ retentionDays: 14, deleted: 1 });
    expect(await ages(c.cardId)).toEqual([1, 13, 14]);
  });

  it.each([['texto', 'abc'], ['cero', 0], ['fracción', 7.5], ['enorme', 10_000_000]])('RET-5: dial ilegible (%s) ⇒ 0 borrados y job fallido', async (_l, value) => {
    const c = await card();
    for (const ago of [1, 60, 90]) await row(c.cardId, { ago });
    await setDial(value);
    const before = (await audits()).length;
    await expect(job.run()).rejects.toThrow();
    expect(await ages(c.cardId)).toEqual([1, 60, 90]);
    const log = await audits();
    expect(log.length).toBe(before + 1);
    expect(log[log.length - 1].after).toMatchObject({ deleted: 0, error: 'RangeError' });
  });

  it('RET-5: error al LEER el dial ⇒ 0 borrados y job fallido (no cae al default)', async () => {
    const c = await card();
    for (const ago of [1, 60, 90]) await row(c.cardId, { ago });
    jest.spyOn(settings, 'getRaw').mockRejectedValueOnce(new Error('sin base'));
    await expect(job.run()).rejects.toThrow('sin base');
    expect(await ages(c.cardId)).toEqual([1, 60, 90]);
  });

  it('RET-6: respeta lote y tope (capReached), la segunda corrida termina y la tercera borra 0', async () => {
    const c = await card();
    for (const ago of range(0, 29)) await row(c.cardId, { ago });
    const first = await job.run({ batchRows: 4, maxRows: 10 });
    expect(first).toMatchObject({ deleted: 10, capReached: true });
    expect(await ages(c.cardId)).toHaveLength(20);
    expect(first.batches).toBeGreaterThanOrEqual(3);
    const second = await job.run({ batchRows: 4, maxRows: 10 });
    expect(second).toMatchObject({ deleted: 5, capReached: false });
    expect(await ages(c.cardId)).toEqual(range(0, 14));
    expect(await job.run({ batchRows: 4, maxRows: 10 })).toMatchObject({ deleted: 0, capReached: false });
  });

  it('RET-6: cada lote borra como mucho `batchRows`; el tope de tiempo detiene la corrida', async () => {
    const c = await card();
    for (const ago of range(0, 29)) await row(c.cardId, { ago });
    const spy = jest.spyOn(h.prisma, '$transaction');
    const res = await job.run({ batchRows: 4 });
    const perBatch = await Promise.all(spy.mock.results.map((r) => r.value as Promise<{ n: number }[]>));
    const sizes = perBatch.map((rows) => rows.reduce((a, b) => a + b.n, 0));
    expect(res.deleted).toBe(15);
    expect(Math.max(...sizes)).toBe(4);
    for (const ago of range(30, 34)) await row(c.cardId, { ago });
    expect(await job.run({ maxMs: 0 })).toMatchObject({ deleted: 0, capReached: true, batches: 0 });
  });

  it('RET-7: fallo entre lotes ⇒ lo confirmado se queda, el reintento completa; una fila de bitácora por intento', async () => {
    const c = await card();
    for (const ago of range(0, 29)) await row(c.cardId, { ago });
    const before = (await audits()).length;
    const scan = scanOnly(c.cardId); // un solo bloque: lotes 1 y 2 borran 4 + 4 y el 3.º es el que falla
    const original = h.prisma.$transaction.bind(h.prisma) as (...a: unknown[]) => Promise<unknown>;
    let calls = 0;
    jest.spyOn(h.prisma, '$transaction').mockImplementation(((...a: unknown[]) => {
      calls += 1;
      return calls === 3 ? Promise.reject(new TypeError(`boom ${c.cardId}`)) : original(...a);
    }) as never);
    await expect(job.run({ batchRows: 4 })).rejects.toThrow('boom');
    expect(scan).toHaveBeenCalled();
    expect(await ages(c.cardId)).toHaveLength(30 - 8);
    jest.restoreAllMocks(); // el reintento recorre la base entera
    expect(await job.run({ batchRows: 4 })).toMatchObject({ deleted: 7 });
    expect(await ages(c.cardId)).toEqual(range(0, 14));
    const log = (await audits()).slice(before);
    expect(log).toHaveLength(2);
    expect(log[0].after).toMatchObject({ deleted: 8, batches: 2, error: 'TypeError' });
    expect(JSON.stringify(log[0].after)).not.toContain(c.cardId);
    expect((log[1].after as { error?: string }).error).toBeUndefined();
  });

  /** Sostiene una transacción abierta (con lo que haga `hold`) hasta llamar `release`. */
  async function holding(hold: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    let release!: () => void;
    let ready!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const held = new Promise<void>((r) => (ready = r));
    const done = h.prisma.$transaction(
      async (tx) => {
        await hold(tx);
        ready();
        await gate;
      },
      { timeout: 60_000 },
    );
    await held;
    return { release: async () => (release(), await done) };
  }

  it('RET-8: con el candado EXCLUSIVO tomado el lote espera sin borrar; la ingesta concurrente no falla', async () => {
    const c = await card();
    for (const ago of [1, 30, 60]) await row(c.cardId, { ago, evidenceAgo: ago });
    const lock = await holding(lockPriceWriteExclusive);
    let finished = false;
    const run = job.run().then((r) => ((finished = true), r));
    const ingest = pricing.persistArbiterReference({
      source: 'tcgdex', cardId: c.cardId, finish: 'normal', productType: 'raw', gradeKey: 'raw:NM', marketCents: 500, currency: 'USD',
      priceMxnCents: 10_500, capturedDate: day(0).toISOString().slice(0, 10),
    });
    await sleep(1_500);
    expect(finished).toBe(false);
    expect(await ages(c.cardId)).toEqual([1, 30, 60]);
    await lock.release();
    await Promise.all([run, ingest]);
    expect(await ages(c.cardId)).toEqual([0, 1]);
  });

  it('RET-8: con el candado COMPARTIDO tomado (ingesta en curso) el job no espera', async () => {
    const c = await card();
    for (const ago of [1, 30]) await row(c.cardId, { ago });
    scanOnly(c.cardId); // el plazo de 8 s mide la espera del candado, no el tamaño de la base
    const lock = await holding(lockPriceWriteShared);
    let timer: NodeJS.Timeout | undefined;
    try {
      const blocked = new Promise<'bloqueado'>((r) => (timer = setTimeout(() => r('bloqueado'), 8_000)));
      expect(await Promise.race([job.run(), blocked])).toMatchObject({ deleted: 1 });
    } finally {
      clearTimeout(timer);
      await lock.release();
    }
  });

  it('carrera: una fila que otro escritor vuelve manual mientras el lote espera NO se borra', async () => {
    const c = await card();
    const victim = await row(c.cardId, { ago: 60 });
    await row(c.cardId, { ago: 1 });
    scanOnly(c.cardId); // el lote que espera es el de esta carta, haya las que haya antes
    const lock = await holding((tx) => tx.priceReference.update({ where: { id: victim }, data: { isManualOverride: true } }));
    let finished = false;
    const run = job.run().then((r) => ((finished = true), r));
    await sleep(1_000);
    expect(finished).toBe(false); // sin esto, un job que aún no llegó a la fila pasaría en vacío
    await lock.release();
    expect(await run).toMatchObject({ deleted: 0 });
    expect(await alive([victim])).toEqual([true]);
  });
});
