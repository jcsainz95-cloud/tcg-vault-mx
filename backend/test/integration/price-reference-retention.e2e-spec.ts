/**
 * price-reference-retention.e2e-spec.ts — 💰 §PRECIOS-RETENCION (RET-1…RET-9) y §PRECIOS-RETENCION-2 (RET2-1…RET2-8), `docs/DECISIONES.md`, Postgres REAL.
 * `tcgcsv_singles` está en `null` en el código (pendiente del dueño): sus casos inyectan la tabla (`daysBySource`, solo pruebas) con 30 y con 14.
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
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { priorTcgcsvRefKeys } from '../../src/modules/pricing/providers/tcgcsv-prior-refs';
import { coverageOf } from '../../src/modules/pricing/price-evidence-promotion';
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
  usd?: number;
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
        priceUsdCents: s.usd ?? null,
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
    const days = { cardmarket: 14, tcgdex: 14, pokemonpricetracker: 30, pokemontcg_io: 14 };
    expect(res).toMatchObject({ daysBySource: days, deleted: 30, deletedBySource: { cardmarket: 15, tcgdex: 15 }, capReached: false });
    const log = await audits();
    expect(log.length).toBe(before + 1);
    const last = log[log.length - 1];
    expect(last.actorUserId).toBeNull();
    const cutoffs = Object.fromEntries(Object.entries(days).map(([src, d]) => [src, day(d).toISOString().slice(0, 10)]));
    expect(last.after).toMatchObject({ daysBySource: days, cutoffBySource: cutoffs, deleted: 30, deletedBySource: { cardmarket: 15, tcgdex: 15 }, capReached: false });
    expect(Object.keys(last.after as object).sort()).toEqual(['batches', 'capReached', 'cutoffBySource', 'daysBySource', 'deleted', 'deletedBySource', 'durationMs']);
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

  it('RET-3 (con §PRECIOS-RETENCION-2): intactas manuales, sellado `tcgcsv`, `tcgcsv_singles` sin elegir, poketrace y graded_estimate', async () => {
    const c = await card();
    const keep: Record<string, string> = {};
    // Cada caso es una serie con una fila vieja y una más nueva también vieja: sin la condición que la protege, saldría.
    for (const source of ['tcgcsv_singles', 'tcgcsv', 'manual', 'poketrace'] as const) {
      keep[source] = await row(c.cardId, { ago: 60, source });
      await row(c.cardId, { ago: 50, source });
    }
    keep.manualFlag = await row(c.cardId, { ago: 60, source: 'cardmarket', manual: true });
    await row(c.cardId, { ago: 50, source: 'cardmarket' });
    keep.estimate = await row(c.cardId, { ago: 60, source: 'cardmarket', finish: 'holofoil', refKind: 'graded_estimate' });
    await row(c.cardId, { ago: 50, source: 'cardmarket', finish: 'holofoil', refKind: 'graded_estimate' });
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
    expect((await job.run()).daysBySource).toMatchObject({ cardmarket: 14, tcgdex: 14 });
    await h.prisma.configSetting.update({ where: { key: DIAL }, data: { valueJson: 30 } });
    const c = await card();
    for (const ago of [1, 36, 37, 38]) await row(c.cardId, { ago });
    expect(await job.run()).toMatchObject({ daysBySource: { tcgdex: 37 }, deleted: 1 });
    expect(await ages(c.cardId)).toEqual([1, 36, 37]);
  });

  it('RET-5: un dial corto (1 día) no baja el plazo de 14', async () => {
    await setDial(1);
    const c = await card();
    for (const ago of [1, 13, 14, 15]) await row(c.cardId, { ago });
    expect(await job.run()).toMatchObject({ daysBySource: { tcgdex: 14 }, deleted: 1 });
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

  // ───────────────────────────── §PRECIOS-RETENCION-2 (norma B) ─────────────────────────────

  /** La respuesta del dueño sobre TCGplayer (30 o 14), inyectada SOLO en pruebas. */
  const singles = (days: number) => ({ daysBySource: { tcgcsv_singles: days } });
  let nextProductId = 800_000_000 + Math.floor(Math.random() * 100_000_000);
  async function product(cardId: string, extra: Partial<Prisma.CardProductUncheckedCreateInput> = {}) {
    nextProductId += 1;
    return h.prisma.cardProduct.create({
      data: { cardId, tcgplayerProductId: nextProductId, kind: 'variant', name: `P${nextProductId}`, finishes: ['normal', 'holofoil'], ...extra },
    });
  }
  const many = (cardId: string, agos: number[], s: Omit<RowSpec, 'ago'>) =>
    h.prisma.priceReference.createMany({
      data: agos.map((ago) => ({
        cardId,
        productType: s.productType ?? 'raw',
        gradeKey: s.gradeKey ?? 'raw:NM',
        finish: s.finish ?? 'normal',
        source: s.source ?? 'tcgdex',
        priceMxnCents: s.price ?? 10_000,
        priceUsdCents: s.usd ?? null,
        capturedDate: day(ago),
        isManualOverride: s.manual ?? false,
        refKind: s.refKind ?? 'market',
        cardProductId: s.cardProductId ?? null,
      })),
    });
  /** Antigüedades que quedan de UNA serie exacta. */
  const seriesAges = async (where: Prisma.PriceReferenceWhereInput) =>
    (await h.prisma.priceReference.findMany({ where, orderBy: { capturedDate: 'desc' } })).map((r) => Math.round((day(0).getTime() - r.capturedDate.getTime()) / 86_400_000));
  /** Las filas de esas cartas, ordenadas por contenido (no por orden físico). */
  const rowsOf = async (cardIds: string[]) =>
    (await h.prisma.priceReference.findMany({ where: { cardId: { in: cardIds } } }))
      .map((r) => ({ id: r.id, captured: r.capturedDate, evidence: r.evidenceDate, text: [r.cardId, r.productType, r.gradeKey, r.finish, r.cardProductId, r.source, r.refKind, r.capturedDate.toISOString(), r.priceMxnCents].join('|') }))
      .sort((a, b) => byText(a.text, b.text));

  it.each([30, 14])('RET2-1: cada fuente con días guarda SU plazo y la última, con producto, sin producto y graded de mercado (TCGplayer=%s)', async (tcg) => {
    const c = await card();
    const table = { tcgcsv_singles: tcg, pokemonpricetracker: 30, pokemontcg_io: 14, cardmarket: 14, tcgdex: 14 } as const;
    await job.run(singles(tcg)); // el drenado de `beforeEach` no toca tcgcsv_singles: los conteos de abajo deben ser solo de esta carta
    const shapes: Record<string, Partial<RowSpec>> = {
      sinProducto: { finish: 'normal' },
      conProducto: { finish: 'holofoil', cardProductId: c.cardProductId },
      graded: { productType: 'graded', gradeKey: 'graded:PSA:10' },
    };
    for (const source of Object.keys(table) as PriceSource[])
      for (const spec of Object.values(shapes)) await many(c.cardId, range(0, 59), { source, ...spec });
    // Intactas: sellado, manual, estimados y serie corta de una sola fila.
    await many(c.cardId, range(0, 59), { source: 'tcgcsv', productType: 'sealed', gradeKey: 'sealed' });
    await many(c.cardId, range(0, 59), { source: 'manual', manual: true });
    await many(c.cardId, range(0, 59), { source: 'tcgdex', finish: 'reverse_holo', refKind: 'graded_estimate' });
    const res = await job.run(singles(tcg));
    // La fila con producto y precio constante: su testigo del mínimo es la de ayer, así que nada de más se queda.
    for (const [source, days] of Object.entries(table) as [PriceSource, number][])
      for (const [name, spec] of Object.entries(shapes)) {
        const where = { cardId: c.cardId, source, finish: spec.finish ?? 'normal', productType: spec.productType ?? 'raw', refKind: 'market' as const };
        expect([source, name, await seriesAges(where)]).toEqual([source, name, range(0, days)]);
      }
    expect(await seriesAges({ cardId: c.cardId, source: 'tcgcsv' })).toEqual(range(0, 59));
    expect(await seriesAges({ cardId: c.cardId, source: 'manual' })).toEqual(range(0, 59));
    expect(await seriesAges({ cardId: c.cardId, refKind: 'graded_estimate' })).toEqual(range(0, 59));
    expect(res.daysBySource).toEqual(table);
    expect(res.cutoffBySource).toEqual(Object.fromEntries(Object.entries(table).map(([s, d]) => [s, day(d).toISOString().slice(0, 10)])));
    expect(res.deletedBySource).toMatchObject(Object.fromEntries(Object.entries(table).map(([s, d]) => [s, 3 * (59 - d)])));
  });

  it('RET2-1: con la tabla del código (TCGplayer sin elegir) no se borra NADA de tcgcsv_singles; las demás fuentes sí', async () => {
    const c = await card();
    await many(c.cardId, range(0, 59), { source: 'tcgcsv_singles', cardProductId: c.cardProductId });
    await many(c.cardId, range(0, 59), { source: 'pokemonpricetracker' });
    const res = await job.run();
    expect(await ages(c.cardId, 'tcgcsv_singles')).toEqual(range(0, 59));
    expect(await ages(c.cardId, 'pokemonpricetracker')).toEqual(range(0, 30));
    expect(res.daysBySource.tcgcsv_singles).toBeUndefined();
    expect(res.deletedBySource.tcgcsv_singles).toBeUndefined();
  });

  it('RET2-2: frescura 30 ⇒ 37 en todas; 7 ⇒ los de la tabla', async () => {
    const c = await card();
    await setDial(30);
    for (const source of ['tcgcsv_singles', 'pokemonpricetracker', 'pokemontcg_io', 'cardmarket', 'tcgdex'] as const) await many(c.cardId, [1, 36, 37, 38], { source });
    const res = await job.run(singles(14));
    expect(res.daysBySource).toEqual({ tcgcsv_singles: 37, pokemonpricetracker: 37, pokemontcg_io: 37, cardmarket: 37, tcgdex: 37 });
    for (const source of ['tcgcsv_singles', 'pokemonpricetracker', 'pokemontcg_io', 'cardmarket', 'tcgdex'] as const)
      expect([source, await ages(c.cardId, source)]).toEqual([source, [1, 36, 37]]);
    await h.prisma.configSetting.update({ where: { key: DIAL }, data: { valueJson: 7 } });
    expect((await job.run(singles(30))).daysBySource).toEqual({ tcgcsv_singles: 30, pokemonpricetracker: 30, pokemontcg_io: 14, cardmarket: 14, tcgdex: 14 });
    expect(await ages(c.cardId, 'tcgdex')).toEqual([1]);
    expect(await ages(c.cardId, 'pokemonpricetracker')).toEqual([1]);
  });

  it('RET2-2: un valor de tabla bajo su piso no lo baja (14; PPT nunca bajo su ventana de 30)', async () => {
    const c = await card();
    for (const source of ['tcgcsv_singles', 'pokemontcg_io'] as const) await many(c.cardId, [1, 13, 14, 15], { source });
    await many(c.cardId, [1, 29, 30, 31], { source: 'pokemonpricetracker' });
    const res = await job.run({ daysBySource: { tcgcsv_singles: 1, pokemontcg_io: 2, pokemonpricetracker: 5 } });
    expect(res.daysBySource).toMatchObject({ tcgcsv_singles: 14, pokemontcg_io: 14, pokemonpricetracker: 30 });
    expect(await ages(c.cardId, 'tcgcsv_singles')).toEqual([1, 13, 14]);
    expect(await ages(c.cardId, 'pokemontcg_io')).toEqual([1, 13, 14]);
    expect(await ages(c.cardId, 'pokemonpricetracker')).toEqual([1, 29, 30]);
  });

  it('RET2-2: dial ilegible ⇒ 0 borrados de TODAS las fuentes y job fallido', async () => {
    const c = await card();
    for (const source of ['tcgcsv_singles', 'pokemonpricetracker', 'pokemontcg_io'] as const) await many(c.cardId, [1, 60, 90], { source });
    await setDial('x');
    await expect(job.run(singles(30))).rejects.toThrow();
    for (const source of ['tcgcsv_singles', 'pokemonpricetracker', 'pokemontcg_io'] as const) expect(await ages(c.cardId, source)).toEqual([1, 60, 90]);
    const log = await audits();
    expect(log[log.length - 1].after).toMatchObject({ deleted: 0, error: 'RangeError', daysBySource: null, cutoffBySource: null });
  });

  it.each([30, 14])('RET2-3: serie estable (captura vieja, evidencia de hoy) conserva su vigente; captura más nueva con evidencia más vieja ⇒ siguen las dos (TCGplayer=%s)', async (tcg) => {
    const c = await card();
    const keep: string[] = [];
    for (const cardProductId of [undefined, c.cardProductId]) {
      const base = { source: 'tcgcsv_singles' as const, cardProductId };
      keep.push(await row(c.cardId, { ...base, ago: 60, evidenceAgo: 0, price: 100 }));
      keep.push(await row(c.cardId, { ...base, ago: 70, evidenceAgo: 40, finish: 'holofoil', price: 100 }));
      keep.push(await row(c.cardId, { ...base, ago: 60, evidenceAgo: 50, finish: 'holofoil', price: 200 }));
    }
    const gone = await row(c.cardId, { source: 'tcgcsv_singles', ago: 80, evidenceAgo: 80, price: 300 });
    await job.run(singles(tcg));
    expect(await alive(keep)).toEqual(keep.map(() => true));
    expect(await alive([gone])).toEqual([false]);
  });

  it('B2.3: la dominante es del MISMO producto (nulo solo con nulo) y trae USD si la borrada lo tiene', async () => {
    const c = await card();
    const a = await product(c.cardId);
    const b = await product(c.cardId);
    const src = { source: 'pokemonpricetracker' as const };
    // Testigo del mínimo de A (más barato, otro acabado): así solo la dominancia decide.
    await row(c.cardId, { ...src, ago: 1, finish: 'holofoil', cardProductId: a.id, price: 1 });
    const keep: Record<string, string> = {};
    const gradeKey = 'raw:NM';
    keep.dominanteDeOtroProducto = await row(c.cardId, { ...src, ago: 90, gradeKey, cardProductId: a.id });
    await row(c.cardId, { ...src, ago: 80, gradeKey, cardProductId: b.id });
    keep.dominanteSinProducto = await row(c.cardId, { ...src, ago: 70, gradeKey });
    await row(c.cardId, { ...src, ago: 60, gradeKey, cardProductId: b.id, finish: 'normal', price: 20_000 });
    keep.sinUsdNoDomina = await row(c.cardId, { ...src, ago: 90, gradeKey: 'raw:usd1', usd: 500 });
    await row(c.cardId, { ...src, ago: 80, gradeKey: 'raw:usd1' });
    const conUsd = await row(c.cardId, { ...src, ago: 90, gradeKey: 'raw:usd2', usd: 500 });
    await row(c.cardId, { ...src, ago: 80, gradeKey: 'raw:usd2', usd: 600 });
    const sinUsd = await row(c.cardId, { ...src, ago: 90, gradeKey: 'raw:usd3' });
    await row(c.cardId, { ...src, ago: 80, gradeKey: 'raw:usd3' });
    const mismoProducto = await row(c.cardId, { ...src, ago: 90, gradeKey: 'raw:prod', cardProductId: a.id });
    await row(c.cardId, { ...src, ago: 80, gradeKey: 'raw:prod', cardProductId: a.id });
    await job.run();
    const labels = Object.keys(keep);
    expect((await alive(Object.values(keep))).map((ok, i) => `${labels[i]}:${ok}`)).toEqual(labels.map((l) => `${l}:true`));
    expect(await alive([conUsd, sinUsd, mismoProducto])).toEqual([false, false, false]);
  });

  it('B2.4: la fila del mínimo histórico de cada producto nunca sale; solo cuentan testigos raw NM de mercado, automáticos, > 0 y de antes de hoy', async () => {
    const c = await card();
    const expected: Record<string, boolean> = {};
    const ids: Record<string, string> = {};
    /**
     * Un producto por caso. Víctima (hace 60 días, precio 100) dominada por otra de su serie más nueva y más cara (500), así que
     * sin mínimo saldría; `extra` son los posibles testigos (otro acabado o fuente para no ser dominantes).
     */
    const caso = async (label: string, survives: boolean, extra: Partial<RowSpec>[] = [], victim: Partial<RowSpec> = {}) => {
      const p = await product(c.cardId);
      const serie: Partial<RowSpec> = { source: 'tcgdex', price: 100, cardProductId: p.id, ...victim };
      ids[label] = await row(c.cardId, { ago: 60, ...serie });
      await row(c.cardId, { ago: 40, ...serie, price: 500 });
      for (const e of extra) await row(c.cardId, { ago: 30, source: 'cardmarket', finish: 'holofoil', cardProductId: p.id, price: 50, ...e });
      expected[label] = survives;
    };
    await caso('es_el_minimo', true);
    await caso('testigo_mas_barato_mas_nuevo_de_otra_fuente_y_acabado', false, [{}]);
    await caso('testigo_mas_barato_mas_viejo', false, [{ ago: 90 }]);
    await caso('testigo_de_ayer', false, [{ ago: 1 }]);
    await caso('testigo_de_hoy', true, [{ ago: 0 }]);
    await caso('testigo_manual', true, [{ manual: true }]);
    await caso('testigo_fuente_manual_con_bandera', true, [{ manual: true, source: 'manual' }]);
    await caso('testigo_en_cero', true, [{ price: 0 }]);
    await caso('testigo_graded', true, [{ productType: 'graded' }]);
    await caso('testigo_otro_grado', true, [{ gradeKey: 'raw:LP' }]);
    await caso('testigo_estimado', true, [{ refKind: 'graded_estimate' }]);
    await caso('testigo_mas_caro', true, [{ price: 101 }]);
    await caso('testigo_igual_mas_nuevo', false, [{ price: 100 }]);
    await caso('testigo_igual_mas_viejo', true, [{ price: 100, ago: 90 }]);
    await caso('testigo_igual_mismo_dia', true, [{ price: 100, ago: 60 }]);
    // A la que no protege el mínimo: graded con producto, otra condición y precio 0.
    await caso('victima_no_raw', false, [], { productType: 'graded' });
    await caso('victima_otro_grado', false, [], { gradeKey: 'raw:LP' });
    await caso('victima_en_cero', false, [], { price: 0 });
    // El testigo de OTRO producto no cuenta.
    await caso('testigo_de_otro_producto', true);
    const otro = await product(c.cardId);
    await row(c.cardId, { ago: 30, cardProductId: otro.id, price: 1 });
    await job.run();
    const labels = Object.keys(expected);
    expect((await alive(labels.map((l) => ids[l]))).map((ok, i) => `${labels[i]}:${ok}`)).toEqual(labels.map((l) => `${l}:${expected[l]}`));
  });

  it('B2.4: precios que solo bajan (cada fila es testigo de la anterior y todas se borran en el mismo lote) ⇒ quedan el plazo y el mínimo', async () => {
    const c = await card();
    // El mínimo es la fila de hace 50 días; después solo sube. Antes de ella, solo baja.
    for (const ago of range(0, 59)) await row(c.cardId, { ago, source: 'pokemonpricetracker', cardProductId: c.cardProductId, price: 1_000 + Math.abs(ago - 50) * 10 });
    await job.run();
    expect(await ages(c.cardId, 'pokemonpricetracker')).toEqual([...range(0, 30), 50]);
  });

  /** RET2-4: productos normales, separados, hermanas y dos del mismo patrón con el mínimo en una fila vieja. */
  async function readersFixture() {
    const c = await card(['normal', 'holofoil', 'reverse_holo']);
    const promo = await product(c.cardId, { kind: 'promo', finishes: ['holofoil'] });
    const deck = await product(c.cardId, { kind: 'deck_exclusive', finishes: ['holofoil'] });
    const league = await product(c.cardId, { kind: 'stamped', stampType: 'league', finishes: ['normal'] });
    const ballA = await product(c.cardId, { pattern: 'poke_ball', finishes: ['holofoil'] });
    const ballB = await product(c.cardId, { pattern: 'poke_ball', finishes: ['holofoil'] });
    const all = [c.cardProductId, promo.id, deck.id, league.id, ballA.id, ballB.id];
    let price = 10_000;
    for (const [i, cardProductId] of all.entries())
      for (const finish of i === 0 ? (['normal', 'holofoil'] as const) : ([i < 3 ? 'holofoil' : i === 3 ? 'normal' : 'holofoil'] as const))
        for (const ago of [1, 3, 5, 20, 33, 40, 59, 90]) await row(c.cardId, { ago, evidenceAgo: ago, source: 'tcgcsv_singles', finish, cardProductId, price: (price += 70), usd: price });
    // El mínimo de A está en una fila VIEJA y es menor que todo lo de B: hoy gana A solo por esa fila.
    await row(c.cardId, { ago: 75, source: 'tcgcsv_singles', finish: 'holofoil', cardProductId: ballA.id, price: 500, usd: 50 });
    for (const source of ['tcgdex', 'cardmarket', 'pokemonpricetracker', 'pokemontcg_io'] as const)
      for (const finish of ['normal', 'holofoil', 'reverse_holo'] as const)
        for (const ago of [2, 10, 35, 45, 80]) await row(c.cardId, { ago, evidenceAgo: ago, source, finish, price: (price += 30) });
    await row(c.cardId, { ago: 45, source: 'manual', manual: true, finish: 'holofoil', price: 55_500 });
    const items: string[] = [];
    for (const finish of ['normal', 'holofoil', 'reverse_holo'] as const)
      items.push(
        (
          await h.prisma.inventoryItem.create({
            data: { folio: `RET2-${randomUUID().slice(0, 8)}`, cardId: c.cardId, productType: 'raw', rawCondition: 'NM', finish, ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date() },
          })
        ).id,
      );
    return { ...c, items, products: [ballA, ballB], productIds: [c.productId, ...[promo, deck, league, ballA, ballB].map((p) => p.tcgplayerProductId)], cardProductIds: all };
  }

  it.each([30, 14])('RET2-4: todos los lectores idénticos antes y después (TCGplayer=%s)', async (tcg) => {
    const f = await readersFixture();
    const keys = (['normal', 'holofoil', 'reverse_holo'] as const).map((finish) => ({ cardId: f.cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish }));
    const read = async () => {
      const loaded = await h.prisma.inventoryItem.findMany({ where: { id: { in: f.items } }, orderBy: { id: 'asc' }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } });
      const sale = await h.app.get(ListingPriceService).previewLive(loaded as unknown as SaleItem[], await settings.getIvaDials());
      const psa = h.app.get(PriceIngestService) as unknown as { rawFinishKeysFor(ids: string[], since: Date): Promise<Set<string>> };
      return JSON.parse(
        JSON.stringify(
          {
            refs: byKey(await pricing.getReferencesBatch(keys)),
            byProduct: byKey(
              await pricing.getReferencesByCardProductBatch(
                f.cardProductIds.flatMap((cardProductId) => (['normal', 'holofoil'] as const).map((finish) => ({ cardProductId, productType: 'raw' as const, gradeKey: 'raw:NM', finish }))),
              ),
            ),
            quotes: byKey(await pricing.admittedFreshQuotes(keys)).map(([k, qs]) => [k, [...qs].sort((a, b) => byText(a.source, b.source))]),
            finishes: byKey(await pricing.getPricedRawFinishesBatch([f.cardId])).map(([k, v]) => [k, [...v].sort()]),
            separate: byKey(await pricing.getSeparateProductsByCard([f.cardId])),
            stamps: byKey(await pricing.findPatternStampRefs([f.cardId])),
            canonical: await Promise.all(f.products.map((p) => pricing.canonicalProductId(p.tcgplayerProductId))),
            prior: [...(await priorTcgcsvRefKeys(h.prisma, f.productIds))].sort(),
            coverage: await coverageOf(h.prisma, day(0).toISOString().slice(0, 10)),
            psa: [...(await psa.rawFinishKeysFor([f.cardId], day(30)))].sort(),
            setValue: await h.app.get(SetValueService, { strict: false }).computeSetValue(f.setId),
            sale: f.items.map((id) => sale.get(id) ?? null),
          },
          (_k, v) => (typeof v === 'bigint' ? Number(v) : v),
        ),
      );
    };
    const before = await read();
    for (const k of ['refs', 'byProduct', 'quotes', 'finishes', 'separate', 'stamps', 'prior', 'psa'] as const) expect([k, before[k].length > 0]).toEqual([k, true]);
    expect(before.canonical).toEqual([f.products[0].tcgplayerProductId, f.products[0].tcgplayerProductId]);
    const rows = (await rowsOf([f.cardId])).length;
    await job.run(singles(tcg));
    expect(rows - (await rowsOf([f.cardId])).length).toBeGreaterThan(20);
    expect(await read()).toEqual(before);
  });

  it.each([30, 14])('RET2-5: un segundo producto del patrón creado DESPUÉS de limpiar da el mismo ganador; con un manual más barato que luego se quita, igual (TCGplayer=%s)', async (tcg) => {
    const c = await card();
    const a = await product(c.cardId, { pattern: 'poke_ball', finishes: ['holofoil'] });
    const base = { source: 'tcgcsv_singles' as const, finish: 'holofoil' as const, cardProductId: a.id };
    await row(c.cardId, { ...base, ago: 70, price: 500 }); // el mínimo histórico de A
    for (const ago of [60, 45, 20, 1]) await row(c.cardId, { ...base, ago, price: 3_000 });
    const manual = await row(c.cardId, { ...base, ago: 40, source: 'manual', manual: true, price: 10 });
    await job.run(singles(tcg));
    await h.prisma.priceReference.delete({ where: { id: manual } });
    const b = await product(c.cardId, { pattern: 'poke_ball', finishes: ['holofoil'] });
    await row(c.cardId, { ...base, cardProductId: b.id, ago: 1, price: 1_000 });
    expect((await pricing.findPatternStampRefs([c.cardId])).get(c.cardId)!.map((r) => r.productId)).toEqual([a.tcgplayerProductId]);
    expect(await pricing.canonicalProductId(b.tcgplayerProductId)).toBe(a.tcgplayerProductId);
  });

  it.each([30, 14])('RET2-6: árbitro (detalle y vista previa) idéntico, con hueco de 60 días; nada borrado cae en la ventana de frescura (TCGplayer=%s)', async (tcg) => {
    const c = await card();
    const hueco = await card();
    const viejo = await card();
    let price = 10_000;
    for (const source of ['tcgcsv_singles', 'tcgdex', 'cardmarket'] as const) {
      for (const ago of range(0, 59)) await row(c.cardId, { ago, evidenceAgo: ago, source, price: (price += 7), cardProductId: source === 'tcgcsv_singles' ? c.cardProductId : undefined });
      for (const ago of [0, 65, 70]) await row(hueco.cardId, { ago, evidenceAgo: ago, source, price: (price += 11) });
      for (const ago of [65, 70]) await row(viejo.cardId, { ago, evidenceAgo: ago, source, price: (price += 13) });
    }
    const cardIds = [c.cardId, hueco.cardId, viejo.cardId];
    const keys = cardIds.map((cardId) => ({ cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'normal' as const }));
    const candidate = { source: 'tcgcsv_singles', priceMxnCents: 90_000, capturedDate: day(0).toISOString().slice(0, 10) };
    /** Las listas de cotizaciones del resultado siguen el orden de las filas de la base: se ordenan aquí, por contenido. */
    const sorted = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(sorted).sort((x, y) => byText(JSON.stringify(x), JSON.stringify(y)))
        : v !== null && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => byText(x, y)).map(([k, x]) => [k, sorted(x)]))
          : v;
    const read = async () => ({
      detail: byKey(await pricing.arbiterDetailForKeys(keys)).map(([k, v]) => [k, sorted(v)] as [string, { baselineMxnCents: number | null }]),
      preview: byKey(await pricing.arbiterPreviewWithCandidates(keys.map((key) => ({ key, candidate })))).map(([k, v]) => [k, sorted(v)]),
      vigente: byKey(await pricing.getReferencesBatch(keys)),
    });
    const before = await read();
    expect(before.detail.some(([, v]) => v.baselineMxnCents !== null)).toBe(true);
    const rowsBefore = await rowsOf(cardIds);
    await job.run(singles(tcg));
    const left = new Set((await rowsOf(cardIds)).map((r) => r.id));
    const gone = rowsBefore.filter((r) => !left.has(r.id));
    expect(gone.length).toBeGreaterThan(50);
    const window = day(7 + 7);
    expect(gone.filter((r) => r.captured >= window || (r.evidence ?? r.captured) >= window)).toEqual([]);
    expect(await read()).toEqual(before);
  });

  it.each([30, 14])('RET2-7: el «antes → ahora» del correo de las 8:00 es idéntico con series diarias y fallos de 0 a 12 días (TCGplayer=%s)', async (tcg) => {
    const c = await card();
    let price = 10_000;
    for (const source of ['tcgcsv_singles', 'tcgdex', 'cardmarket'] as const)
      for (const ago of range(0, 59)) await row(c.cardId, { ago, evidenceAgo: ago, source, price: (price += 9), cardProductId: source === 'tcgcsv_singles' ? c.cardProductId : undefined });
    const key = { cardId: c.cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'normal' as const };
    const read = async () => {
      const out: unknown[] = [];
      for (const k of range(0, 12)) out.push([k, byKey(await pricing.marketMovesSince([{ key, failedAt: day(k) }]))]);
      return out;
    };
    const before = await read();
    expect(JSON.stringify(before)).not.toContain('null');
    const res = await job.run(singles(tcg));
    expect(res.deleted).toBeGreaterThanOrEqual(3 * (59 - 30));
    expect(await read()).toEqual(before);
  });

  /**
   * RET2-8: el recorrido queda acotado a esas cartas y de UNA en una (como si cada una fuera una tanda), para que el cursor sea observable
   * haya las cartas que haya en la base.
   */
  async function cursorFixture() {
    const made = [await card(), await card(), await card()];
    const ids = (await h.prisma.card.findMany({ where: { id: { in: made.map((m) => m.cardId) } }, select: { id: true }, orderBy: { id: 'asc' } })).map((r) => r.id);
    const original = h.prisma.card.findMany.bind(h.prisma.card) as (a: Prisma.CardFindManyArgs) => Promise<unknown>;
    jest
      .spyOn(h.prisma.card, 'findMany')
      .mockImplementation(((a: Prisma.CardFindManyArgs) => original({ ...a, take: 1, where: { AND: [a.where ?? {}, { id: { in: ids } }] } })) as never);
    /** 5 borrables de tcgdex y 5 de PPT, más la vigente de cada una. */
    const fill = async (cardId: string, from = 40) => {
      await many(cardId, range(from, from + 4), { source: 'tcgdex' });
      await many(cardId, range(from, from + 4), { source: 'pokemonpricetracker' });
    };
    for (const id of ids) {
      await fill(id);
      await many(id, [1], { source: 'tcgdex' });
      await many(id, [1], { source: 'pokemonpricetracker' });
    }
    const counts = async () => {
      const out: number[] = [];
      for (const id of ids) out.push((await h.prisma.priceReference.count({ where: { cardId: id } })) - 2);
      return out;
    };
    return { ids, fill, counts };
  }
  const lastAfter = async () => (await audits()).slice(-1)[0].after as { resumeAfterCardId?: string; capReached: boolean; error?: string };

  it('RET2-8: tope compartido entre fuentes; la siguiente corrida reanuda por el cursor, da la vuelta y una final borra 0', async () => {
    const { ids, fill, counts } = await cursorFixture();
    const limits = { batchRows: 4, maxRows: 12 };
    const first = await job.run(limits);
    expect(first).toMatchObject({ deleted: 12, capReached: true, resumeAfterCardId: ids[0] });
    expect(first.deletedBySource.tcgdex + first.deletedBySource.pokemonpricetracker).toBe(12);
    expect((await lastAfter()).resumeAfterCardId).toBe(ids[0]);
    expect(await counts()).toEqual([0, 8, 10]);
    await fill(ids[0], 60); // filas nuevas vencidas ANTES del cursor: no deben adelantarse a las que esperan
    expect(await job.run(limits)).toMatchObject({ deleted: 12, capReached: true, resumeAfterCardId: ids[1] });
    expect(await counts()).toEqual([10, 0, 6]);
    const third = await job.run({ batchRows: 4 });
    expect(third).toMatchObject({ deleted: 16, capReached: false });
    expect(third.resumeAfterCardId).toBeUndefined();
    expect((await lastAfter()).resumeAfterCardId).toBeUndefined();
    expect(await counts()).toEqual([0, 0, 0]);
    expect(await job.run({ batchRows: 4 })).toMatchObject({ deleted: 0, capReached: false });
  });

  it('RET2-8: una corrida fallida no pierde el cursor', async () => {
    const { ids, fill, counts } = await cursorFixture();
    const limits = { batchRows: 4, maxRows: 12 };
    await job.run(limits);
    await setDial('x');
    await expect(job.run(limits)).rejects.toThrow();
    await h.prisma.configSetting.deleteMany({ where: { key: DIAL } });
    await fill(ids[0], 60);
    await job.run(limits);
    expect(await counts()).toEqual([10, 0, 6]);
  });

  it('RET2-8: el tope alcanzado antes de terminar ninguna tanda conserva el cursor heredado; un cursor a una carta que ya no existe sigue valiendo', async () => {
    const { ids, counts } = await cursorFixture();
    // Cursor justo después de la primera carta, apuntando a un id que no es de ninguna carta.
    const ghost = `${ids[0]}0`;
    await h.prisma.auditLog.create({ data: { actorUserId: null, action: RETENTION_AUDIT_ACTION, entityType: 'PriceReference', after: { capReached: true, resumeAfterCardId: ghost } } });
    expect(await job.run({ maxMs: 0 })).toMatchObject({ deleted: 0, capReached: true, resumeAfterCardId: ghost });
    await job.run({ batchRows: 4, maxRows: 4 });
    expect(await counts()).toEqual([10, 6, 10]);
  });
});
