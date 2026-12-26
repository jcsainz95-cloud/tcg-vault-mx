/**
 * price-evidence-rondaA.e2e-spec.ts — 💰 §PRECIO-EVIDENCIA PE-8 (EV-S1): el RESOLVER REAL de catálogo (auto-enlace/reparación, unión de acabados y
 * confirmación de enlace) no escribe el market descartado de una fila con veredicto de corte (`sin_respaldo`/`sin_verificar`) en modo `on`; con `off`
 * y `shadow` escribe lo mismo que hoy. TCGCSV/PPT/TCGdex simulados (0 créditos).
 */
import { Finish } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { CardProductResolverService } from '../../src/modules/catalog/card-product-resolver.service';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { markOwner } from './helpers/spend-db';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { BuylistService } from '../../src/modules/buylist/buylist.service';
import { AUDIT_CUT, AUDIT_CUT_MAIL } from '../../src/modules/pricing/price-evidence.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { FakePpt, FakeTcgcsv, Fixture, addProduct, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(180_000);
const MARKET = 385_000;
const MID = 74_940;
const FX = { rate: 20, bufferPct: 0 };

describe('E2E — PE-8 invariante del escritor: resolver de catálogo (EV-S1)', () => {
  let h: E2EHarness;
  let resolver: CardProductResolverService;
  let evidence: PriceEvidenceService;
  let ingest: PriceIngestService;
  let adminId: string;
  let prevOwnerId: string | null;
  const sent: MailMessage[] = [];
  let failMail = false;
  const tcgcsv = new FakeTcgcsv();
  const ppt = new FakePpt();
  const fixtures: Fixture[] = [];

  const setting = async (key: string, value: unknown) => {
    await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
    evidence.resetCache();
  };
  const mode = (m: 'off' | 'shadow' | 'on') => setting('price_evidence_mode', m);
  const refUsd = async (cardId: string, finish: Finish) =>
    (await h.prisma.priceReference.findFirst({ where: { cardId, finish, source: 'tcgcsv_singles' }, orderBy: { capturedDate: 'desc' } }))?.priceUsdCents ?? null;
  const seedEvidence = (cardProductId: string, finish: Finish, verdict: string) =>
    h.prisma.priceEvidence.upsert({
      where: { cardProductId_finish: { cardProductId, finish } },
      create: { cardProductId, finish, lowUsdCents: MID, midUsdCents: MID, highUsdCents: MID, marketUsdCents: MARKET, verdict, verdictSince: new Date(), capturedDate: new Date(), buyAnchorUsdCents: MID, sellOwnAnchorUsdCents: MID },
      update: { verdict },
    });

  /** Un set con una carta ya enlazada (Holofoil) y, opcionalmente, un acabado EXTRA en el feed que el producto aún no tiene. */
  async function resolverWorld(tag: string, extra: boolean) {
    const fx = await newFixture(h.prisma, tag);
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, `Resolver ${tag}`, ['holofoil']);
    const subs = [{ sub: 'Holofoil' as const, market: MARKET / 100, low: MID / 100, mid: MID / 100, high: MID / 100 }];
    if (extra) subs.push({ sub: 'Reverse Holofoil' as never, market: MARKET / 100, low: MID / 100, mid: MID / 100, high: MID / 100 });
    tcgcsv.set(fx.groupId, [{ productId: p.productId, name: `Resolver ${tag}`, number: p.number, subs }]);
    return { fx, p };
  }

  async function world(tag: string, extra: boolean) {
    const fx = await newFixture(h.prisma, tag);
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, `Mundo ${tag}`, ['holofoil']);
    const subs = [{ sub: 'Holofoil' as const, market: MARKET / 100, low: MID / 100, mid: MID / 100, high: MID / 100 }];
    tcgcsv.set(fx.groupId, [{ productId: p.productId, name: `Mundo ${tag}`, number: p.number, subs }]);
    void extra;
    return { fx, p };
  }
  const umbreon = () => world(`ub${Date.now()}`, false);

  /** Modo previo del candado de evidencia: la suite lo deja como lo encontró (`null` = no había fila). */
  let prevMode: { valueJson: unknown } | null | undefined;

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(tcgcsv, ppt));
    prevMode = await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_mode' }, select: { valueJson: true } });
    await seedE2E(h.prisma);
    resolver = h.app.get(CardProductResolverService);
    evidence = h.app.get(PriceEvidenceService);
    ingest = h.app.get(PriceIngestService);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    prevOwnerId = (await h.prisma.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id ?? null;
    await markOwner(h, adminId);
    jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      if (failMail) throw new Error('resend caído');
      sent.push(msg);
      return {};
    });
    await setting('price_provider', 'tcgcsv_singles');
  });
  beforeEach(async () => {
    await h.prisma.priceEvidenceBudget.deleteMany({});
    sent.length = 0;
    failMail = false;
    ppt.calls = [];
    ppt.history.clear();
  });
  afterAll(async () => {
    if (h) {
      await markOwner(h, prevOwnerId);
      await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
      await h.prisma.priceEvidence.deleteMany({});
      await cleanup(h.prisma, fixtures);
      if (prevMode === null) await h.prisma.configSetting.deleteMany({ where: { key: 'price_evidence_mode' } });
      else if (prevMode) {
        const valueJson = prevMode.valueJson as never;
        await h.prisma.configSetting.upsert({ where: { key: 'price_evidence_mode' }, update: { valueJson }, create: { key: 'price_evidence_mode', valueJson } });
      }
      await h.close();
    }
  });

  it('reparación de enlazados (`onlyUnlinked`): `on` + sin_respaldo/sin_verificar ⇒ escribe el mid, nunca el market; `off` y `shadow` ⇒ el market de hoy', async () => {
    for (const verdict of ['sin_respaldo', 'sin_verificar']) {
      for (const [m, expected] of [['off', MARKET], ['shadow', MARKET], ['on', MID]] as const) {
        const { fx, p } = await resolverWorld(`rep-${verdict}-${m}`, false);
        await seedEvidence(p.cardProductId, 'holofoil', verdict);
        await mode(m);
        await resolver.resolveCardProductsForSet(fx.setId, { onlyUnlinked: true });
        expect([verdict, m, await refUsd(p.cardId, 'holofoil')]).toEqual([verdict, m, expected]);
      }
    }
  });

  it('reparación de enlazados: `on` + sin_respaldo SIN mid ⇒ no escribe nada (jamás el market)', async () => {
    const { fx, p } = await resolverWorld('rep-nomid', false);
    await seedEvidence(p.cardProductId, 'holofoil', 'sin_respaldo');
    await h.prisma.priceEvidence.update({ where: { cardProductId_finish: { cardProductId: p.cardProductId, finish: 'holofoil' } }, data: { midUsdCents: null } });
    await mode('on');
    await resolver.resolveCardProductsForSet(fx.setId, { onlyUnlinked: true });
    expect(await refUsd(p.cardId, 'holofoil')).toBeNull();
  });

  it('unión de acabados (`finish_add`): el acabado añadido con veredicto de corte entra con el mid en `on`, con el market en `off`/`shadow`', async () => {
    for (const [m, expected] of [['off', MARKET], ['shadow', MARKET], ['on', MID]] as const) {
      const { fx, p } = await resolverWorld(`add-${m}`, true);
      await seedEvidence(p.cardProductId, 'reverse_holo', 'sin_respaldo');
      await mode(m);
      await resolver.resolveCardProductsForSet(fx.setId, { onlyUnlinked: true });
      expect([m, await refUsd(p.cardId, 'reverse_holo')]).toEqual([m, expected]);
    }
  });

  it('confirmación de enlace (`writeConfirmedLink`): producto nuevo ⇒ sin evidencia ⇒ escribe el market en los tres modos (la evidencia nace después, en el barrido)', async () => {
    for (const m of ['off', 'shadow', 'on'] as const) {
      await mode(m);
      const fx = await newFixture(h.prisma, `cl-${m}`);
      fixtures.push(fx);
      const card = await h.prisma.card.create({ data: { externalId: `cl-${fx.setExternalId}`, setId: fx.setId, name: 'Confirmada', number: '1', rarity: 'Rare', rarityCanonical: 'Rare', imageSmallUrl: 'https://images.pokemontcg.io/pe/1.png', availableFinishes: ['holofoil'] } });
      fx.cardIds.push(card.id);
      await h.prisma.$transaction(async (tx) => {
        const productId = 62_000_000 + Math.floor(Math.random() * 900_000);
        const r = await resolver.writeConfirmedLink(tx, {
          cardId: card.id,
          dp: { productId, name: 'Confirmada', number: '1', kind: 'set_base', finishes: ['holofoil'], pricesByFinish: [{ finish: 'holofoil', marketPrice: MARKET / 100 }] } as never,
          held: new Set(),
          fx: FX,
          resolution: { groupId: fx.groupId, via: 'confirmed' },
          prior: new Set(),
        });
        expect(r?.priced).toEqual(['holofoil']);
      });
      expect([m, await refUsd(card.id, 'holofoil')]).toEqual([m, MARKET]);
    }
  });

  it('A20 correo: un fallo de envío NO lo pierde (se reintenta), nunca dos por carrera, y un día sin corrida se recupera', async () => {
    await mode('on');
    const { p } = await world('mail', false);
    const ymd = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    const cut = (day: string) => h.prisma.auditLog.create({ data: { action: AUDIT_CUT, entityType: 'PriceEvidence', entityId: p.cardProductId, after: { cardProductId: p.cardProductId, finish: 'holofoil', antes: MARKET, despues: MID, veredicto: 'sin_respaldo', marketUsdCents: MARKET, day } } });
    await h.prisma.auditLog.deleteMany({ where: { action: { in: [AUDIT_CUT, AUDIT_CUT_MAIL] } } });
    sent.length = 0;
    await cut(ymd(1));
    failMail = true;
    await evidence.digestCuts(ymd(1));
    failMail = false;
    expect(sent).toHaveLength(0);
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_CUT_MAIL } })).toBe(0); // nada marcado ⇒ se puede reintentar
    await evidence.digestCuts(ymd(1));
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('Hoy se corrigió 1 precio');
    expect(sent[0].text).not.toContain('MX$0.00');
    await Promise.all([evidence.digestCuts(ymd(1)), evidence.digestCuts(ymd(1))]);
    expect(sent).toHaveLength(1); // nunca dos
    // un día sin corrida (hace 3 días) se recupera en la corrida siguiente
    await cut(ymd(3));
    await evidence.digestPending(ymd(0));
    expect(sent).toHaveLength(2);
    await Promise.all([evidence.digestPending(ymd(0)), evidence.digestPending(ymd(0))]);
    expect(sent).toHaveLength(2);
  });

  it('A5 (mutación) ancla de compra REAL del barrido: mediana de ventas ≥ 3 menor que el mid ⇒ la oferta baja; min(mid, mediana) ≠ mid', async () => {
    await mode('on');
    const fx = await newFixture(h.prisma, 'a5');
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, 'Ancla A5', ['holofoil']);
    tcgcsv.set(fx.groupId, [{ productId: p.productId, name: 'Ancla A5', number: p.number, subs: [{ sub: 'Holofoil', market: MARKET / 100, low: MID / 100, mid: MID / 100, high: MID / 100 }] }]);
    const d = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    ppt.history.set(p.productId, { Holofoil: [{ date: d(5), market: 300, volume: 1 }, { date: d(9), market: 310, volume: 1 }, { date: d(12), market: 320, volume: 1 }] });
    await ingest.ingestSetByExternalId(fx.setExternalId, FX);
    const row = await h.prisma.priceEvidence.findUniqueOrThrow({ where: { cardProductId_finish: { cardProductId: p.cardProductId, finish: 'holofoil' } } });
    expect([row.verdict, row.nmSales90, row.buyAnchorUsdCents]).toEqual(['sin_respaldo', 3, 31_000]);
    const buy = await h.api<{ quote: { quotedPriceCents: number | null } }>('POST', '/buylist/quote', { json: { cardId: p.cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' } });
    const plain = await h.prisma.card.create({ data: { externalId: `a5p-${fx.setExternalId}`, setId: fx.setId, name: 'Control A5', number: '99', rarity: 'Rare', rarityCanonical: 'Rare', imageSmallUrl: 'https://images.pokemontcg.io/pe/99.png', availableFinishes: ['holofoil'] } });
    fx.cardIds.push(plain.id);
    await h.prisma.priceReference.create({ data: { cardId: plain.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceUsdCents: MID, priceMxnCents: MID * 20, fxRate: 20, fxBufferPct: 0, capturedDate: new Date(), refKind: 'market' } });
    const ctlQuote = await h.api<{ quote: { quotedPriceCents: number | null } }>('POST', '/buylist/quote', { json: { cardId: plain.id, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' } });
    expect(typeof buy.body.quote.quotedPriceCents).toBe('number');
    expect(buy.body.quote.quotedPriceCents as number).toBeLessThan(ctlQuote.body.quote.quotedPriceCents as number);
  });

  it('EV-S6 cotizador por lote: la evidencia de TODO el lote en UNA consulta', async () => {
    await mode('on');
    const ids: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const w = await world(`bq${i}`, false);
      await seedEvidence(w.p.cardProductId, 'holofoil', 'sin_respaldo');
      ids.push(w.p.cardId);
    }
    evidence.resetCache();
    const spy = jest.spyOn(h.prisma.priceEvidence, 'findMany');
    const svc = h.app.get(BuylistService);
    const res = await svc.batchQuote(ids.map((cardId) => ({ cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' })) as never);
    expect(res.results).toHaveLength(6);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('EV-S6 consulta a PPT con plazo y tope de cuerpo', async () => {
    await mode('on');
    const w = await umbreon();
    await ingest.ingestSetByExternalId(w.fx.setExternalId, FX);
    expect(ppt.calls.length).toBeGreaterThan(0);
    const o = ppt.calls[0].opts as { signal?: AbortSignal; maxBodyBytes?: number } | undefined;
    expect(o?.signal).toBeInstanceOf(AbortSignal);
    expect(o?.maxBodyBytes).toBeGreaterThan(0);
  });
});
