/**
 * price-evidence-rondaE.e2e-spec.ts — 💰 §PRECIO-EVIDENCIA L1, RONDA E (API_CONTRACT_PRECIO_EVIDENCIA A22: clase efectiva, PE-2/PE-4/PE-14/L1) contra Postgres REAL
 * y la app, con TCGCSV y PPT SIMULADOS (0 créditos):
 *  A15 presupuesto duradero de PPT (PE-12, EV-S2) · A16 fallo cerrado (PE-4, EV-S3) · A17 tope y coherencia (PE-5/PE-6, EV-S4) · A18 autopromoción solo
 *  en el estreno (EV-S5) · A19 fusible acotado (PE-14) · owner_set por el PUT.
 */
import { Finish } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { markOwner } from './helpers/spend-db';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PriceEvidenceService, AUDIT_ALARM, AUDIT_RUN } from '../../src/modules/pricing/price-evidence.service';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { FakePpt, FakeTcgcsv, FeedItem, Fixture, addProduct, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

const FX = { rate: 20, bufferPct: 0 };

describe('E2E — §PRECIO-EVIDENCIA L1 ronda E: clase efectiva (falta de `high` hoy)', () => {
  let h: E2EHarness;
  let ingest: PriceIngestService;
  let evidence: PriceEvidenceService;
  let adminId: string;
  let prevOwnerId: string | null;
  const tcgcsv = new FakeTcgcsv();
  const ppt = new FakePpt();
  const fixtures: Fixture[] = [];
  const sent: MailMessage[] = [];
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const dayN = (n: number) => new Date(new Date(`${ymd(new Date())}T00:00:00.000Z`).getTime() - n * 86_400_000);

  async function setting(key: string, value: unknown): Promise<void> {
    await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
    evidence.resetCache();
  }
  const mode = (m: 'off' | 'shadow' | 'on') => setting('price_evidence_mode', m);
  type Spec = { name: string; finish: Finish; sub: FeedItem['subs'][number] };
  async function world(tag: string, feed: Spec[]) {
    const fx = await newFixture(h.prisma, tag);
    fixtures.push(fx);
    const items: FeedItem[] = [];
    const made: { cardId: string; cardProductId: string; productId: number; finish: Finish }[] = [];
    for (const f of feed) {
      const p = await addProduct(h.prisma, fx, f.name, [f.finish]);
      items.push({ productId: p.productId, name: f.name, number: p.number, subs: [f.sub] });
      made.push({ cardId: p.cardId, cardProductId: p.cardProductId, productId: p.productId, finish: f.finish });
    }
    tcgcsv.set(fx.groupId, items);
    return { fx, made };
  }
  const suspects = (tag: string, n: number): Spec[] =>
    Array.from({ length: n }, (_, i) => ({ name: `${tag} ${i}`, finish: 'holofoil' as Finish, sub: { sub: 'Holofoil', market: 900 + i, low: 100, mid: 100, high: 100 } }));
  const run = (fx: Fixture) => ingest.ingestSetByExternalId(fx.setExternalId, FX);
  const evRow = (cardProductId: string, finish: Finish) => h.prisma.priceEvidence.findUnique({ where: { cardProductId_finish: { cardProductId, finish } } });
  const refUsd = async (cardId: string, finish: Finish) =>
    (await h.prisma.priceReference.findFirst({ where: { cardId, finish, source: 'tcgcsv_singles' }, orderBy: { capturedDate: 'desc' } }))?.priceUsdCents ?? null;

  /** Modo previo del candado de evidencia: la suite lo deja como lo encontró (`null` = no había fila). */
  let prevMode: { valueJson: unknown } | null | undefined;

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(tcgcsv, ppt));
    prevMode = await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_mode' }, select: { valueJson: true } });
    await seedE2E(h.prisma);
    ingest = h.app.get(PriceIngestService);
    evidence = h.app.get(PriceEvidenceService);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    prevOwnerId = (await h.prisma.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id ?? null;
    await markOwner(h, adminId);
    jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      sent.push(msg);
      return {};
    });
    await setting('price_provider', 'tcgcsv_singles');
  });

  beforeEach(async () => {
    await h.prisma.priceEvidenceBudget.deleteMany({});
    ppt.calls = [];
    ppt.mode = 'ok';
    ppt.limited = false;
    ppt.history.clear();
    sent.length = 0;
    await h.prisma.priceEvidence.deleteMany({});
    await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
    await mode('shadow');
    await setting('price_evidence_owner_set', false);
    await setting('thin_market_sell_policy', 'listado');
    await setting('ppt_evidence_daily_credits', 900);
    await setting('price_evidence_max_suspects', 150);
    jest.restoreAllMocks();
    jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      sent.push(msg);
      return {};
    });
  });

  afterAll(async () => {
    if (h) {
      await markOwner(h, prevOwnerId);
      await h.prisma.priceEvidenceBudget.deleteMany({});
      await h.prisma.priceEvidence.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
      await setting('price_evidence_owner_set', false);
      await cleanup(h.prisma, fixtures);
      if (prevMode === null) await h.prisma.configSetting.deleteMany({ where: { key: 'price_evidence_mode' } });
      else if (prevMode) {
        const valueJson = prevMode.valueJson as never;
        await h.prisma.configSetting.upsert({ where: { key: 'price_evidence_mode' }, update: { valueJson }, create: { key: 'price_evidence_mode', valueJson } });
      }
      await h.close();
    }
  });


  // ─── A18 autopromoción, solo en el estreno ───
  async function seedCoverage(day: Date, made: { cardId: string; cardProductId: string }[], extra?: { suspect?: { cp: string }; badNonSuspect?: { cp: string } }) {
    for (const m of made)
      await h.prisma.priceReference.create({
        data: { cardId: m.cardId, cardProductId: m.cardProductId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: 20_000, priceUsdCents: 1000, capturedDate: day, refKind: 'market' },
      });
    const pairs = await h.prisma.$queryRaw<{ cardProductId: string; finish: Finish }[]>`
      SELECT DISTINCT "cardProductId", "finish" FROM "PriceReference"
      WHERE "source" = 'tcgcsv_singles' AND "cardProductId" IS NOT NULL AND "productType" = 'raw' AND "isManualOverride" = false
        AND COALESCE("evidenceDate", "capturedDate") >= (${ymd(day)}::date - 4) AND COALESCE("evidenceDate", "capturedDate") <= ${ymd(day)}::date`;
    for (const p of pairs) {
      await h.prisma.priceEvidence.upsert({
        where: { cardProductId_finish: { cardProductId: p.cardProductId, finish: p.finish } },
        create: { cardProductId: p.cardProductId, finish: p.finish, marketUsdCents: 1000, midUsdCents: 900, lowUsdCents: 800, highUsdCents: 1000, verdict: 'coherente', verdictSince: day, capturedDate: day, buyAnchorUsdCents: 1000, sellOwnAnchorUsdCents: 1000 },
        update: { capturedDate: day },
      });
    }
    if (extra?.suspect)
      await h.prisma.priceEvidence.update({
        where: { cardProductId_finish: { cardProductId: extra.suspect.cp, finish: 'holofoil' } },
        data: { marketUsdCents: 385_000, midUsdCents: 74_940, lowUsdCents: 74_940, highUsdCents: 74_940, verdict: 'sin_verificar' },
      });
    if (extra?.badNonSuspect)
      await h.prisma.priceEvidence.update({
        where: { cardProductId_finish: { cardProductId: extra.badNonSuspect.cp, finish: 'holofoil' } },
        data: { marketUsdCents: 1000, midUsdCents: 900, lowUsdCents: 800, highUsdCents: 1000, verdict: 'sin_respaldo' },
      });
    return pairs.length;
  }
  const startMarker = (day: Date) => h.prisma.auditLog.create({ data: { action: AUDIT_RUN, entityType: 'PriceEvidence', entityId: ymd(day), after: { kind: 'start', mode: 'shadow' } } });
  const resultMarker = (day: Date, valid: boolean) =>
    h.prisma.auditLog.create({ data: { action: AUDIT_RUN, entityType: 'PriceEvidence', entityId: ymd(day), after: { kind: 'result', mode: 'shadow', covered: 10, expected: 10, valid, reason: valid ? null : 'x' } } });
  const modeNow = async () => (await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_mode' } }))?.valueJson;


  // ─── A22 clase efectiva: la falta de `high` HOY no absuelve un veredicto guardado ───
  const d = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const HI = 500_000; // market de hoy: US$ 5000
  type P = { verdict: string; verifiedUsd?: number; checkedDaysAgo?: number } | null;
  /** Una fila `victima` (market 5000 USD, low=mid 60, SIN high), previa 6000 cts y evidencia de ayer; más `fillers` con high (no sospechosas). */
  async function ew(tag: string, prior: P, opts: { high?: number | null; market?: number; fillers?: number } = {}) {
    const feed: Spec[] = [
      { name: `${tag} victima`, finish: 'holofoil', sub: { sub: 'Holofoil', market: opts.market ?? 5000, low: 60, mid: 60, high: opts.high === undefined ? null : opts.high } },
      ...Array.from({ length: opts.fillers ?? 0 }, (_, i) => ({ name: `${tag} sana ${i}`, finish: 'normal' as Finish, sub: { sub: 'Normal' as const, market: 10 + i, low: 5, mid: 8, high: 20 } })),
    ];
    const w = await world(tag, feed);
    const v = w.made[0];
    await h.prisma.priceReference.create({
      data: { cardId: v.cardId, cardProductId: v.cardProductId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: 120_000, priceUsdCents: 6000, fxRate: 20, fxBufferPct: 0, capturedDate: dayN(1), refKind: 'market' },
    });
    if (prior)
      await h.prisma.priceEvidence.create({
        data: {
          cardProductId: v.cardProductId, finish: 'holofoil', lowUsdCents: 6000, midUsdCents: 6000, highUsdCents: 6000, marketUsdCents: prior.verdict === 'respaldada' ? (prior.verifiedUsd ?? HI) : 6000, verdict: prior.verdict,
          verdictSince: dayN(1), verifiedMarketUsdCents: prior.verifiedUsd ?? null, pptCheckedAt: prior.verifiedUsd != null ? new Date(Date.now() - (prior.checkedDaysAgo ?? 1) * 86_400_000) : null,
          nmSales90: prior.verifiedUsd != null ? 5 : null, capturedDate: dayN(1), buyAnchorUsdCents: 6000, sellOwnAnchorUsdCents: 6000,
        },
      });
    return { ...w, v };
  }
  const control = async (fxId: Fixture) => {
    const c = await h.prisma.card.create({ data: { externalId: `e22-ctl-${fxId.setExternalId}`, setId: fxId.setId, name: 'Control E22', number: '9999', rarity: 'Rare', rarityCanonical: 'Rare', imageSmallUrl: 'https://images.pokemontcg.io/pe/99.png', availableFinishes: ['holofoil'] } });
    fxId.cardIds.push(c.id);
    await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceUsdCents: 6000, priceMxnCents: 120_000, fxRate: 20, fxBufferPct: 0, capturedDate: new Date(), refKind: 'market' } });
    return c.id;
  };
  const quote = (cardId: string) => h.api<{ quote: { quotedPriceCents: number | null } }>('POST', '/buylist/quote', { json: { cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' } }).then((r) => r.body.quote.quotedPriceCents);
  const batchQuote = (cardId: string) =>
    h.api<{ results: { ok: boolean; quote?: { quotedPriceCents: number | null } }[] }>('POST', '/buylist/quote/batch', { json: { items: [{ cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' }] } }).then((r) => r.body.results[0]?.quote?.quotedPriceCents ?? null);
  const verdictOf = async (w: { v: { cardProductId: string } }) => (await evRow(w.v.cardProductId, 'holofoil'))!.verdict;
  const CUT = ['sin_respaldo', 'sin_verificar'];
  /** La oferta pública NO sale del market de hoy: ≤ la de una carta de control cuya referencia es la previa (6000). */
  async function offerNotFromMarket(w: Awaited<ReturnType<typeof ew>>) {
    const ctl = await quote(await control(w.fx));
    const one = await quote(w.v.cardId);
    const batch = await batchQuote(w.v.cardId);
    for (const q of [one, batch]) if (q != null) expect(q).toBeLessThanOrEqual(ctl as number);
  }

  it('A22(a) `sin_respaldo` ayer, hoy sin high, sin fusible, PPT sin ventas ⇒ sigue de corte; la referencia no pasa al market; el cotizador público (suelto y por lote) no ofrece sobre el market', async () => {
    await mode('on');
    const w = await ew('e22a', { verdict: 'sin_respaldo' });
    ppt.history.set(w.v.productId, { Holofoil: [] });
    await run(w.fx);
    expect(await verdictOf(w)).toBe('sin_respaldo');
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(6000);
    await offerNotFromMarket(w);
  });

  it('A22(b) `sin_verificar` ayer + PPT caído ⇒ `sin_verificar`; la previa queda', async () => {
    await mode('on');
    ppt.mode = '500';
    const w = await ew('e22b', { verdict: 'sin_verificar' });
    await run(w.fx);
    expect(await verdictOf(w)).toBe('sin_verificar');
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(6000);
  });

  it('A22(c) `sospechosa` congelada ayer: sin fusible ⇒ consulta y queda de corte; con fusible ⇒ sigue congelada; la oferta pública no sale del market', async () => {
    await mode('on');
    const w = await ew('e22c1', { verdict: 'sospechosa' });
    await run(w.fx);
    expect(ppt.calls.length).toBeGreaterThan(0);
    expect(CUT).toContain(await verdictOf(w));
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(6000);
    await offerNotFromMarket(w);
    await h.prisma.priceEvidenceBudget.deleteMany({});
    await setting('price_evidence_max_suspects', 0);
    const f = await ew('e22c2', { verdict: 'sospechosa' });
    await run(f.fx);
    expect(await verdictOf(f)).toBe('sospechosa');
    expect(await refUsd(f.v.cardId, 'holofoil')).toBe(6000);
    await offerNotFromMarket(f);
  });

  it('A22(d) `respaldada`: memoria vigente ⇒ respaldada y publica el market; vencida ⇒ consulta; 5 ventas ⇒ respaldada; 3 o 4 ⇒ sin_respaldo', async () => {
    await mode('on');
    const keep = await ew('e22d1', { verdict: 'respaldada', verifiedUsd: HI, checkedDaysAgo: 1 });
    await run(keep.fx);
    expect(await verdictOf(keep)).toBe('respaldada');
    expect(await refUsd(keep.v.cardId, 'holofoil')).toBe(HI);
    const old = await ew('e22d2', { verdict: 'respaldada', verifiedUsd: HI, checkedDaysAgo: 20 });
    ppt.calls = [];
    await run(old.fx);
    expect(ppt.calls.length).toBeGreaterThan(0);
    for (const [tag, n, want] of [['e22d3', 5, 'respaldada'], ['e22d4', 4, 'sin_respaldo'], ['e22d5', 3, 'sin_respaldo']] as const) {
      const w = await ew(tag, { verdict: 'sin_respaldo' });
      ppt.history.set(w.v.productId, { Holofoil: Array.from({ length: n }, (_, i) => ({ date: d(5 + i), market: 5000, volume: 1 })) });
      await run(w.fx);
      expect(await verdictOf(w)).toBe(want);
    }
  });

  it('A22(e) `coherente`/`mercado_bajo` ayer o sin previo ⇒ como hoy (residual H6): publica el market', async () => {
    await mode('on');
    for (const [tag, prior] of [['e22e1', { verdict: 'coherente' }], ['e22e2', { verdict: 'mercado_bajo' }], ['e22e3', null]] as const) {
      const w = await ew(tag, prior);
      await run(w.fx);
      expect(await verdictOf(w)).toBe('coherente');
      expect(await refUsd(w.v.cardId, 'holofoil')).toBe(HI);
    }
  });

  it('A22(f) la protección se sostiene en la 2.ª corrida del mismo día y el día siguiente, todavía sin high', async () => {
    await mode('on');
    const w = await ew('e22f', { verdict: 'sin_respaldo' });
    ppt.history.set(w.v.productId, { Holofoil: [] });
    await run(w.fx);
    await run(w.fx);
    expect(CUT).toContain(await verdictOf(w));
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(6000);
    await h.prisma.priceEvidence.update({ where: { cardProductId_finish: { cardProductId: w.v.cardProductId, finish: 'holofoil' } }, data: { capturedDate: dayN(1) } });
    await h.prisma.priceEvidenceBudget.deleteMany({});
    await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
    await run(w.fx);
    expect(CUT).toContain(await verdictOf(w));
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(6000);
    await offerNotFromMarket(w);
  });

  it('A22(g) vuelve `high` y market ≤ 1.5×high ⇒ `coherente` (sale del régimen) y publica el market', async () => {
    await mode('on');
    const w = await ew('e22g', { verdict: 'sin_respaldo' }, { high: 4000 }); // market 5000 ≤ 1.5 × 4000 = 6000
    await run(w.fx);
    expect(await verdictOf(w)).toBe('coherente');
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(HI);
  });

  it('A22(h) la autopromoción NO se bloquea por una fila de corte sin `high` guardado', async () => {
    const { fx, made } = await world('e22h', suspects('E22h', 2));
    await seedCoverage(dayN(1), made, { suspect: { cp: made[0].cardProductId } });
    await h.prisma.priceEvidence.update({ where: { cardProductId_finish: { cardProductId: made[0].cardProductId, finish: 'holofoil' } }, data: { highUsdCents: null, verdict: 'sin_respaldo' } });
    await startMarker(dayN(1));
    await resultMarker(dayN(2), true);
    await run(fx);
    expect(await modeNow()).toBe('on');
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_ALARM, entityId: 'promotion_blocked:non_suspect_change' } })).toBe(0);
  });

  it('A22(j) `shadow`: el veredicto registrado es el MISMO que con `on` y el dinero no cambia (se escribe el market)', async () => {
    const out: Record<string, string> = {};
    for (const m of ['on', 'shadow'] as const) {
      await h.prisma.priceEvidence.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
      await h.prisma.priceEvidenceBudget.deleteMany({});
      await mode(m);
      const w = await ew(`e22j${m}`, { verdict: 'sin_respaldo' });
      ppt.history.set(w.v.productId, { Holofoil: [] });
      await run(w.fx);
      out[m] = await verdictOf(w);
      expect(await refUsd(w.v.cardId, 'holofoil')).toBe(m === 'on' ? 6000 : HI);
    }
    expect(out['shadow']).toBe(out['on']);
    expect(CUT).toContain(out['on']);
  });

  it('A22(k) con `on`, si falla la corrida ENTERA: la fila con market y sin high NO se escribe (queda la previa); las filas con high no sospechosas sí', async () => {
    await mode('on');
    const w = await ew('e22k', null, { fillers: 2 });
    jest.spyOn(evidence as unknown as { applyInner: () => Promise<unknown> }, 'applyInner').mockRejectedValue(new Error('boom'));
    await run(w.fx);
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(6000);
    for (const m of w.made.slice(1)) expect(await refUsd(m.cardId, 'normal')).not.toBeNull();
  });
});
