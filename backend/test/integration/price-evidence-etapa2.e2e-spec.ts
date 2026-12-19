/**
 * price-evidence-etapa2.e2e-spec.ts — 💰 §PRECIO-EVIDENCIA L1, ETAPA 2 «corte» (API_CONTRACT_PRECIO_EVIDENCIA §6) contra Postgres REAL y la app, con
 * TCGCSV, PPT y TCGdex SIMULADOS (0 créditos). Con `on` la regla corta de verdad:
 *  A1 (el barrido emite el mid y deja UN `evidence_cut` + UN correo) · A7 (barrido ×10) · A11 (dos barridos simultáneos) · PE-8 (freno: bajada sin
 *  retención, subida ≥ 1.5× retenida, caso con candidato vigente, caducidad solo del candidato de hoy) · A6 · A13 · invariante de TODO escritor
 *  (refresco puntual no reescribe con el market descartado) · autopromoción.
 */
import { Finish } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { markOwner } from './helpers/spend-db';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { SaleDecisionService, SaleItem, isPricePending } from '../../src/modules/pricing/sale-decision.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { SEALED_SALE_PRICE_INCLUDE } from '../../src/common/money';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceEvidenceService, AUDIT_CUT, AUDIT_CUT_MAIL, AUDIT_FUSE, AUDIT_PROMOTED, AUDIT_RUN } from '../../src/modules/pricing/price-evidence.service';
import { releaseTcgcsvRow } from '../../src/modules/pricing/providers/tcgcsv-group-match';
import { usdToMxnCents } from '../../src/common/money';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { FakePpt, FakeTcgcsv, Fixture, addProduct, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(180_000);

const FX = { rate: 20, bufferPct: 0 };
const MARKET_USD = 385_000; // Umbreon H29: market 3850.00
const MID_USD = 74_940; // mid 749.40

describe('E2E — §PRECIO-EVIDENCIA L1 etapa 2: corte (on)', () => {
  let h: E2EHarness;
  let ingest: PriceIngestService;
  let pricing: PricingService;
  let evidence: PriceEvidenceService;
  let lp: ListingPriceService;
  let decider: SaleDecisionService;
  let prevOwnerId: string | null;
  const tcgcsv = new FakeTcgcsv();
  const ppt = new FakePpt();
  const fixtures: Fixture[] = [];
  const sent: MailMessage[] = [];
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const today = () => new Date(`${ymd(new Date())}T00:00:00.000Z`);
  const daysAgo = (n: number) => new Date(today().getTime() - n * 86_400_000);
  const at3h = (n: number) => new Date(daysAgo(n).getTime() + 3 * 3_600_000);
  const d = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

  async function setting(key: string, value: unknown): Promise<void> {
    await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
    evidence.resetCache();
  }
  const mode = (m: 'off' | 'shadow' | 'on') => setting('price_evidence_mode', m);
  const run = (fx: Fixture) => ingest.ingestSetByExternalId(fx.setExternalId, FX);
  const refUsd = async (cardId: string, finish: Finish) =>
    (await h.prisma.priceReference.findFirst({ where: { cardId, finish, source: 'tcgcsv_singles' }, orderBy: { capturedDate: 'desc' } }))?.priceUsdCents ?? null;
  const cuts = () => h.prisma.auditLog.findMany({ where: { action: AUDIT_CUT } });

  async function umbreonWorld(tag: string) {
    const fx = await newFixture(h.prisma, tag);
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, `Umbreon H29 ${tag}`, ['holofoil']);
    tcgcsv.set(fx.groupId, [{ productId: p.productId, name: `Umbreon H29 ${tag}`, number: p.number, subs: [{ sub: 'Holofoil', market: MARKET_USD / 100, low: MID_USD / 100, mid: MID_USD / 100, high: MID_USD / 100 }] }]);
    ppt.history.set(p.productId, { Holofoil: [{ date: d(20), market: 3850, volume: 1 }, { date: d(40), market: 2120, volume: 1 }] });
    return { fx, p };
  }

  // ─── freno: piezas sembradas, el paso real del candado (`runPriceCandado`) ───
  let seq = 0;
  async function brakeCard(verdict: string | null, midUsd = MID_USD) {
    seq += 1;
    const fx = await newFixture(h.prisma, `br${seq}`);
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, `Freno ${seq}`, ['holofoil']);
    if (verdict)
      await h.prisma.priceEvidence.create({
        data: {
          cardProductId: p.cardProductId, finish: 'holofoil', lowUsdCents: midUsd, midUsdCents: midUsd, highUsdCents: midUsd, marketUsdCents: MARKET_USD, verdict,
          verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: midUsd, sellOwnAnchorUsdCents: midUsd,
        },
      });
    return p;
  }
  async function quoteRow(cardId: string, cents: number, day: Date) {
    const where = { cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const, source: 'tcgcsv_singles' as const, capturedDate: day, cardProductId: null };
    const n = await h.prisma.priceReference.updateMany({ where, data: { priceMxnCents: cents } });
    if (n.count === 0)
      await h.prisma.priceReference.create({ data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: cents, capturedDate: day, refKind: 'market' } });
  }
  const key = (cardId: string) => ({ cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const });
  const sweep = (cardId: string) => (ingest as unknown as { runPriceCandado(k: ReturnType<typeof key>[]): Promise<void> }).runPriceCandado([key(cardId)]);
  const cases = (cardId: string) => h.prisma.priceReviewCase.findMany({ where: { cardId, finish: 'holofoil' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  async function openCase(cardId: string, proposed: number, baseline: number, ageDays: number, status: 'open' | 'kept' = 'open') {
    await h.prisma.priceReviewCase.create({
      data: {
        cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', axis: 'sell', proposedMxnCents: proposed, baselineMxnCents: baseline, jumpFactorMilli: 12_000,
        sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status, createdAt: at3h(ageDays), chainStartedAt: at3h(ageDays),
      },
    });
  }
  let FXS = { rate: 20, bufferPct: 0 };
  let MARKET_MXN = 0;
  let MID_MXN = 0;

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(tcgcsv, ppt));
    await seedE2E(h.prisma);
    ingest = h.app.get(PriceIngestService);
    pricing = h.app.get(PricingService);
    evidence = h.app.get(PriceEvidenceService);
    lp = h.app.get(ListingPriceService);
    decider = h.app.get(SaleDecisionService);
    const adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    prevOwnerId = (await h.prisma.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id ?? null;
    await markOwner(h, adminId);
    jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      sent.push(msg);
      return {};
    });
    await setting('price_provider', 'tcgcsv_singles');
    const fx = (await pricing.fxSnapshotSafe()) ?? FX;
    FXS = fx;
    MARKET_MXN = usdToMxnCents(MARKET_USD, fx.rate, fx.bufferPct);
    MID_MXN = usdToMxnCents(MID_USD, fx.rate, fx.bufferPct);
  });

  beforeEach(async () => {
    ppt.calls = [];
    ppt.mode = 'ok';
    ppt.limited = false;
    ppt.history.clear();
    sent.length = 0;
    await h.prisma.priceEvidence.deleteMany({});
    await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
    await mode('on');
    await setting('thin_market_sell_policy', 'listado');
    await setting('ppt_evidence_daily_credits', 900);
    await setting('price_evidence_max_suspects', 150);
  });

  afterAll(async () => {
    if (h) {
      await markOwner(h, prevOwnerId);
      await h.prisma.priceEvidence.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
      await cleanup(h.prisma, fixtures);
      await h.close();
    }
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────

  it('A1 (on) Umbreon: el barrido publica el mid (749.40, no 3850), deja UN evidence_cut {antes,despues,veredicto} y la limpieza manda UN correo con el acabado', async () => {
    const { fx, p } = await umbreonWorld('a1on');
    await mode('off');
    await run(fx);
    expect(await refUsd(p.cardId, 'holofoil')).toBe(MARKET_USD); // hoy: el market descartado
    await mode('on');
    await run(fx);
    expect(await refUsd(p.cardId, 'holofoil')).toBe(MID_USD);
    const c = await cuts();
    expect(c).toHaveLength(1);
    expect(c[0].after).toMatchObject({ cardProductId: p.cardProductId, finish: 'holofoil', antes: MARKET_USD, despues: MID_USD, veredicto: 'sin_respaldo' });
    await evidence.finishRun();
    expect(sent.filter((m) => m.subject.startsWith('Precios corregidos'))).toHaveLength(1);
    const mail = sent.find((m) => m.subject.startsWith('Precios corregidos'))!;
    expect(mail.text).toContain('Holofoil');
    expect(mail.text).toContain('Umbreon H29 a1on');
    expect(mail.text).not.toMatch(/sin_respaldo|sin_verificar|evidence/);
  });

  it('A7 barrido ×10 el mismo día ⇒ 1 evidence_cut y 1 correo', async () => {
    const { fx, p } = await umbreonWorld('a7');
    await mode('off');
    await run(fx);
    await mode('on');
    for (let i = 0; i < 10; i += 1) {
      await run(fx);
      await evidence.finishRun();
    }
    expect(await cuts()).toHaveLength(1);
    expect(sent.filter((m) => m.subject.startsWith('Precios corregidos'))).toHaveLength(1);
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_CUT_MAIL } })).toBe(1);
    expect(await refUsd(p.cardId, 'holofoil')).toBe(MID_USD);
  });

  it('A11 dos barridos simultáneos del mismo set ⇒ 1 fila de evidencia y 0 doble corte', async () => {
    const { fx, p } = await umbreonWorld('a11');
    await mode('off');
    await run(fx);
    await mode('on');
    await Promise.all([run(fx), run(fx)]);
    expect(await h.prisma.priceEvidence.count({ where: { cardProductId: p.cardProductId } })).toBe(1);
    expect(await cuts()).toHaveLength(1);
    expect(await refUsd(p.cardId, 'holofoil')).toBe(MID_USD);
  });

  it('PE-8 (a) bajada: el market de ayer cae al mid de hoy (≥ ×5) y se publica el mismo día SIN retención; el caso vigente se cierra `evidence_cut`', async () => {
    const a = await brakeCard('sin_respaldo');
    await quoteRow(a.cardId, MARKET_MXN, daysAgo(1));
    await quoteRow(a.cardId, MID_MXN, today());
    await sweep(a.cardId);
    expect(await cases(a.cardId)).toHaveLength(0);
    // con un caso vigente (retenido por el freno de siempre): se cierra con `evidence_cut`
    const b = await brakeCard('sin_respaldo');
    await quoteRow(b.cardId, MARKET_MXN, daysAgo(1));
    await quoteRow(b.cardId, MID_MXN, today());
    await openCase(b.cardId, MID_MXN, MARKET_MXN, 1);
    await sweep(b.cardId);
    const cs = await cases(b.cardId);
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({ status: 'superseded', resolvedAction: 'evidence_cut' });
  });

  it('PE-8 (a2) subida ≥ ×1.5 hacia el mid ⇒ se retiene (caso abierto con la base); una subida < ×1.5 se publica', async () => {
    const a = await brakeCard('sin_respaldo');
    await quoteRow(a.cardId, Math.round(MID_MXN / 1.87), daysAgo(1));
    await quoteRow(a.cardId, MID_MXN, today());
    await sweep(a.cardId);
    const cs = await cases(a.cardId);
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({ status: 'open', proposedMxnCents: MID_MXN, baselineMxnCents: Math.round(MID_MXN / 1.87) });
    const b = await brakeCard('sin_respaldo');
    await quoteRow(b.cardId, Math.round(MID_MXN / 1.25), daysAgo(1));
    await quoteRow(b.cardId, MID_MXN, today());
    await sweep(b.cardId);
    expect(await cases(b.cardId)).toHaveLength(0);
  });

  it('PE-8 (c) un caso abierto cuyo candidato ya no es la referencia de hoy se cierra solo `evidence_resolved`, sin correo por carta', async () => {
    const a = await brakeCard('sin_respaldo');
    const base = Math.round(MID_MXN / 1.87);
    await quoteRow(a.cardId, base, daysAgo(1));
    await quoteRow(a.cardId, MID_MXN, today());
    await openCase(a.cardId, MARKET_MXN, base, 1); // retuvo el market descartado
    await sweep(a.cardId);
    const cs = await cases(a.cardId);
    const old = cs.find((c) => c.proposedMxnCents === MARKET_MXN)!;
    expect(old).toMatchObject({ status: 'superseded', resolvedAction: 'evidence_resolved' });
    expect(cs.filter((c) => c.status === 'open' && c.proposedMxnCents === MID_MXN)).toHaveLength(1);
    expect(sent).toHaveLength(0);
  });

  it('A6 `sin_respaldo` + 3 días estable con candidato = market descartado ⇒ NO libera (hoy sí: auto_expire)', async () => {
    const a = await brakeCard('sin_respaldo');
    const base = Math.round(MID_MXN / 1.87);
    for (let n = 1; n <= 3; n += 1) await quoteRow(a.cardId, MARKET_MXN, daysAgo(n));
    await quoteRow(a.cardId, MARKET_MXN, today()); // un escritor sin la regla dejó el market
    await openCase(a.cardId, MARKET_MXN, base, 3);
    await sweep(a.cardId);
    const cs = await cases(a.cardId);
    expect(cs.some((c) => c.resolvedAction === 'auto_expire')).toBe(false);
    expect(cs.some((c) => c.status === 'open' || c.status === 'kept')).toBe(true);
    expect(sent.filter((m) => /liberado/i.test(m.subject))).toHaveLength(0);
  });

  it('PE-8 (b) caducidad: un candidato que SÍ es la referencia de hoy (el mid) estable 3 días se libera como siempre', async () => {
    const a = await brakeCard('sin_respaldo');
    const base = Math.round(MID_MXN / 1.87);
    for (let n = 1; n <= 3; n += 1) await quoteRow(a.cardId, MID_MXN, daysAgo(n));
    await quoteRow(a.cardId, MID_MXN, today());
    await openCase(a.cardId, MID_MXN, base, 3);
    await sweep(a.cardId);
    expect((await cases(a.cardId)).some((c) => c.resolvedAction === 'auto_expire')).toBe(true);
  });

  it('A13 `mercado_bajo` (y sin veredicto de corte) se libera a los 3 días como hoy', async () => {
    const a = await brakeCard('mercado_bajo');
    const base = Math.round(MARKET_MXN / 6);
    for (let n = 1; n <= 3; n += 1) await quoteRow(a.cardId, MARKET_MXN, daysAgo(n));
    await quoteRow(a.cardId, MARKET_MXN, today());
    await openCase(a.cardId, MARKET_MXN, base, 3);
    await sweep(a.cardId);
    expect((await cases(a.cardId)).some((c) => c.resolvedAction === 'auto_expire')).toBe(true);
    const d2 = await brakeCard(null); // clase D / sin fila de evidencia
    for (let n = 1; n <= 3; n += 1) await quoteRow(d2.cardId, MARKET_MXN, daysAgo(n));
    await quoteRow(d2.cardId, MARKET_MXN, today());
    await openCase(d2.cardId, MARKET_MXN, base, 3);
    await sweep(d2.cardId);
    expect((await cases(d2.cardId)).some((c) => c.resolvedAction === 'auto_expire')).toBe(true);
  });

  it('invariante de TODO escritor: un refresco puntual de una fila `sin_respaldo` NO reescribe con el market descartado (la referencia sigue en mid); `coherente` escribe lo que trae; con `off` escribe lo que trae', async () => {
    const a = await brakeCard('sin_respaldo');
    const input = (cents: number) => releaseTcgcsvRow({ groupId: null, via: 'confirmed' }, false, { marketCents: cents, currency: 'USD' as const, source: 'tcgcsv_singles' as const })!;
    await pricing.persistMarketReference(a.cardId, 'holofoil', input(MARKET_USD), FX, a.cardProductId);
    expect(await refUsd(a.cardId, 'holofoil')).toBe(MID_USD);
    const c = await brakeCard('coherente');
    await pricing.persistMarketReference(c.cardId, 'holofoil', input(MARKET_USD), FX, c.cardProductId);
    expect(await refUsd(c.cardId, 'holofoil')).toBe(MARKET_USD);
    await mode('off');
    const o = await brakeCard('sin_respaldo');
    await pricing.persistMarketReference(o.cardId, 'holofoil', input(MARKET_USD), FX, o.cardProductId);
    expect(await refUsd(o.cardId, 'holofoil')).toBe(MARKET_USD);
  });

  // ─── compra y venta de la pieza propia ───
  let itemSeq = 0;
  async function ownItem(cardId: string, extra: { listPriceCents?: number } = {}): Promise<string> {
    itemSeq += 1;
    return (
      await h.prisma.inventoryItem.create({
        data: {
          folio: `PE2-${Date.now()}-${itemSeq}`, cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ownerType: 'platform', status: 'listed',
          acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date(), ...extra,
        },
      })
    ).id;
  }
  async function live(id: string): Promise<number | 'pending'> {
    const it = (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } })) as SaleItem;
    try {
      return (await decider.decide(it, await h.app.get(SettingsService).getIvaDials())).unitPriceCents;
    } catch (e) {
      if (isPricePending(e)) return 'pending';
      throw e;
    }
  }
  async function control(mxn: number): Promise<number | 'pending'> {
    const c = await brakeCard(null);
    await quoteRow(c.cardId, mxn, today());
    return live(await ownItem(c.cardId));
  }
  const rowPrice = async (id: string) => (await h.prisma.listingPrice.findUnique({ where: { inventoryItemId: id } }))?.unitPriceCents ?? null;
  async function reprice(cardId: string, id: string) {
    await lp.enqueueVariant('manual_price', { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil' });
    await lp.idle();
    return rowPrice(id);
  }
  const buyQuoteCents = async (cardId: string) => {
    const r = await h.api<{ quote: { quotedPriceCents: number | null } }>('POST', '/buylist/quote', { json: { cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' } });
    return r.status === 200 ? r.body.quote.quotedPriceCents : `HTTP ${r.status}`;
  };

  it('PE-5/PE-6 compra: el ancla (mediana de ventas ≥ 3 si es menor que el mid) topa la oferta; sin señal creíble ⇒ sin oferta; la fila normal y `off` no cambian', async () => {
    const low = Math.round(MID_USD * 0.5);
    const a = await brakeCard('sin_respaldo');
    await h.prisma.priceEvidence.update({ where: { cardProductId_finish: { cardProductId: a.cardProductId, finish: 'holofoil' } }, data: { buyAnchorUsdCents: low } });
    await quoteRow(a.cardId, MID_MXN, today());
    const plain = await brakeCard(null);
    await quoteRow(plain.cardId, MID_MXN, today());
    const noSignal = await brakeCard('sin_verificar');
    await h.prisma.priceEvidence.update({ where: { cardProductId_finish: { cardProductId: noSignal.cardProductId, finish: 'holofoil' } }, data: { midUsdCents: null, buyAnchorUsdCents: null, sellOwnAnchorUsdCents: null } });
    await quoteRow(noSignal.cardId, MID_MXN, today());
    const qPlain = await buyQuoteCents(plain.cardId);
    expect(typeof qPlain).toBe('number');
    const qA = await buyQuoteCents(a.cardId);
    expect(typeof qA === 'number' && qA < (qPlain as number)).toBe(true);
    expect(await buyQuoteCents(noSignal.cardId)).toBeNull();
    await mode('off');
    expect(await buyQuoteCents(a.cardId)).toBe(qPlain);
    expect(await buyQuoteCents(noSignal.cardId)).toBe(qPlain);
  });

  it('PE-7 venta propia: `listado` ⇒ mid; `alto` ⇒ la venta NM más alta (tope market); fila coherente sin cambio', async () => {
    const high = Math.round(MID_USD * 2);
    const a = await brakeCard('sin_respaldo');
    await h.prisma.priceEvidence.update({ where: { cardProductId_finish: { cardProductId: a.cardProductId, finish: 'holofoil' } }, data: { sellOwnAnchorUsdCents: high } });
    await quoteRow(a.cardId, MID_MXN, today());
    const id = await ownItem(a.cardId);
    const atMid = await control(MID_MXN);
    const atHigh = await control(usdToMxnCents(high, FXS.rate, FXS.bufferPct));
    expect(typeof atMid === 'number' && typeof atHigh === 'number' && atHigh > atMid).toBe(true);
    await setting('thin_market_sell_policy', 'listado');
    expect(await live(id)).toBe(atMid);
    await setting('thin_market_sell_policy', 'alto');
    expect(await live(id)).toBe(atHigh);
    const coh = await brakeCard('coherente');
    await quoteRow(coh.cardId, MID_MXN, today());
    expect(await live(await ownItem(coh.cardId))).toBe(atMid);
  });

  it('A4/A5 pieza propia: `sin_verificar` y sin señal creíble CONSERVAN su fila (ni sube ni baja); `sin_respaldo` con mid SÍ se reprecia; el precio a mano gana', async () => {
    const a = await brakeCard(null);
    await quoteRow(a.cardId, MARKET_MXN, today());
    const id = await ownItem(a.cardId);
    const before = await reprice(a.cardId, id);
    expect(typeof before).toBe('number');
    await h.prisma.priceEvidence.create({
      data: { cardProductId: a.cardProductId, finish: 'holofoil', midUsdCents: MID_USD, marketUsdCents: MARKET_USD, verdict: 'sin_verificar', verdictSince: new Date(), capturedDate: today(), buyAnchorUsdCents: MID_USD, sellOwnAnchorUsdCents: MID_USD },
    });
    evidence.resetCache();
    await quoteRow(a.cardId, MID_MXN, today());
    expect(await reprice(a.cardId, id)).toBe(before); // conserva su último precio
    await h.prisma.priceEvidence.update({ where: { cardProductId_finish: { cardProductId: a.cardProductId, finish: 'holofoil' } }, data: { verdict: 'sin_respaldo' } });
    evidence.resetCache();
    const after = await reprice(a.cardId, id);
    expect(typeof after === 'number' && after < (before as number)).toBe(true);
    // sin señal creíble (sin mid): conserva aunque cambie la referencia
    await h.prisma.priceEvidence.update({ where: { cardProductId_finish: { cardProductId: a.cardProductId, finish: 'holofoil' } }, data: { midUsdCents: null, sellOwnAnchorUsdCents: null, buyAnchorUsdCents: null } });
    evidence.resetCache();
    await quoteRow(a.cardId, MID_MXN * 2, today());
    expect(await reprice(a.cardId, id)).toBe(after);
    // el precio a mano gana: con precio propio la fila SÍ sigue al dueño aunque la evidencia la congele
    await h.prisma.inventoryItem.update({ where: { id }, data: { listPriceCents: 777_00 } });
    await reprice(a.cardId, id);
    expect(await rowPrice(id)).not.toBe(after);
  });

  it('PE-9 efecto: tras la corrida que corta, la pieza propia queda repreciada sin esperar al `daily`', async () => {
    const { fx, p } = await umbreonWorld('pe9');
    await mode('off');
    await run(fx);
    await quoteRow(p.cardId, MARKET_MXN, daysAgo(1)); // la base de ayer: la bajada se publica sin caso (y sin el aviso `review_open` que también reprecia)
    const id = await ownItem(p.cardId);
    const before = await reprice(p.cardId, id);
    expect(typeof before).toBe('number');
    await mode('on');
    await run(fx);
    await lp.idle();
    expect(await h.prisma.priceReviewCase.count({ where: { cardId: p.cardId } })).toBe(0);
    const after = await rowPrice(id);
    expect(typeof after === 'number' && after < (before as number)).toBe(true);
  });

  it('autopromoción: 2 corridas en shadow ⇒ la 3.ª pasa a `on` sola si el fusible no saltó y hubo 0 cambios en no sospechosas; con fusible o con un cambio, se queda en shadow', async () => {
    const seed = async (fuseOnLast: boolean, cp: string) => {
      await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
      await h.prisma.priceEvidence.deleteMany({});
      for (const n of [2, 1]) await h.prisma.auditLog.create({ data: { action: AUDIT_RUN, entityType: 'PriceEvidence', entityId: ymd(daysAgo(n)), after: { mode: 'shadow' } } });
      await h.prisma.priceEvidence.create({
        data: { cardProductId: cp, finish: 'holofoil', marketUsdCents: 1000, midUsdCents: 900, verdict: 'coherente', verdictSince: daysAgo(1), capturedDate: daysAgo(1), buyAnchorUsdCents: 1000, sellOwnAnchorUsdCents: 1000 },
      });
      if (fuseOnLast) await h.prisma.auditLog.create({ data: { action: AUDIT_FUSE, entityType: 'PriceEvidence', entityId: ymd(daysAgo(1)), after: {} } });
    };
    const { fx, p } = await umbreonWorld('promo');
    await mode('shadow');
    await seed(true, p.cardProductId);
    await run(fx);
    expect(await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_mode' } }).then((r) => r?.valueJson)).toBe('shadow');
    await seed(false, p.cardProductId);
    await h.prisma.priceEvidence.updateMany({ data: { buyAnchorUsdCents: 1 } }); // un cambio en una fila no sospechosa
    await run(fx);
    expect(await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_mode' } }).then((r) => r?.valueJson)).toBe('shadow');
    await seed(false, p.cardProductId);
    await run(fx);
    expect(await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_mode' } }).then((r) => r?.valueJson)).toBe('on');
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_PROMOTED } })).toBe(1);
  });
});
