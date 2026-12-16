/**
 * ppt-robustez-apagon.e2e-spec.ts — §PPT-25 (apagón visible), §PPT-26 (robustez) y §PPT-27b (ambigüedad) contra Postgres REAL.
 * Propiedad: backend. Sin Redis/S3 ni créditos de PPT: proveedor falso, `PriceIngestService` + `PricingService` reales.
 */
import { randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { PptSyncStateService, PPT_SYNC_STATE_KEY } from '../../src/modules/pricing/ppt-sync-state.service';

describe('E2E — PPT-25/26/27b (Postgres real)', () => {
  const prisma = new PrismaClient();
  const tag = randomUUID().slice(0, 8);
  const set1 = `ppt25-s1-${tag}`;
  const set2 = `ppt25-s2-${tag}`;
  const base = 960000000 + Math.floor(Math.random() * 9000000);
  const c = (k: string) => `ppt25-${k}-${tag}`;
  const cardKeys = ['a', 'b', 'amb', 'pub'];
  const day = (offset: number) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + offset));

  const pricingReal = () => new PricingService(prisma as any, new SettingsService(prisma as any), { snapshot: async () => null } as any, {} as any, {} as any, {} as any);
  const mkSvc = (provider: any, pricing: any, state?: PptSyncStateService) =>
    new PriceIngestService(
      prisma as any, { getString: async () => 'pokemonpricetracker' } as any, pricing, provider, {} as any,
      { reconcile: async () => 0 } as any, { resolveForSets: async (s: any[]) => new Map(s.map((x) => [x.id, { pptSetId: '1' }])) } as any,
      { get: () => undefined } as any,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, state,
    );
  const row = (tcgPlayerId: number | null, marketCents: number, number: string, extra: Record<string, unknown> = {}) => ({
    externalId: `m-${tcgPlayerId}-${marketCents}`, tcgPlayerId, setExternalId: 'x', number, finish: 'holofoil', marketCents, currency: 'USD', finishAliasVerified: true, ...extra,
  });
  const fx = { rate: 18, bufferPct: 3 };

  beforeAll(async () => {
    await prisma.cardSet.createMany({ data: [
      { id: set1, externalId: `ppt25-e1-${tag}`, name: 'PPT25a', releaseDate: '2025/01/17' },
      { id: set2, externalId: `ppt25-e2-${tag}`, name: 'PPT25b', releaseDate: '2025/01/17' },
    ] });
    await prisma.card.createMany({ data: [
      { id: c('a'), externalId: `e-${c('a')}`, setId: set1, name: 'a', number: '1', tcgplayerId: String(base) },
      { id: c('b'), externalId: `e-${c('b')}`, setId: set1, name: 'b', number: '2', tcgplayerId: String(base + 1) },
      { id: c('amb'), externalId: `e-${c('amb')}`, setId: set1, name: 'amb', number: '3', tcgplayerId: String(base + 2) },
      { id: c('pub'), externalId: `e-${c('pub')}`, setId: set2, name: 'pub', number: '4' },
    ] });
  });

  afterAll(async () => {
    const ids = cardKeys.map(c);
    await prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: ids } } });
    await prisma.inventoryItem.deleteMany({ where: { cardId: { in: ids } } });
    await prisma.priceReference.deleteMany({ where: { cardId: { in: ids } } });
    await prisma.card.deleteMany({ where: { id: { in: ids } } });
    await prisma.cardSet.deleteMany({ where: { id: { in: [set1, set2] } } });
    await prisma.configSetting.deleteMany({ where: { key: { startsWith: 'ppt-alarm:' } } });
    await prisma.$disconnect();
  });

  it('PPT-27b: misma (carta, acabado) con precio DISTINTO (700 vs 9000) ⇒ ninguna gana (0 filas); mismo id y mismo precio ⇒ una', async () => {
    const rows = [row(base + 2, 700, '3'), row(base + 2, 9000, '3'), row(base, 500, '1'), row(base, 500, '1')];
    const writes: Array<[string, number]> = [];
    const pricing = { persistMarketReference: jest.fn(async (cid: string, _f: string, p: { marketCents: number }) => { writes.push([cid, p.marketCents]); }) };
    const provider = { source: 'pokemonpricetracker', fetchPricesForSet: jest.fn(async () => ({ rows, fetchedRaw: 4, skipped: 0, requestOk: true })) };
    await mkSvc(provider, pricing).ingestSet(set1, fx);
    expect(writes.sort()).toEqual([[c('a'), 500]]);
  });

  it('PPT-26: una fila que no se puede escribir no tumba el set; un set fallido no corta los siguientes (ingestAll)', async () => {
    const writes: string[] = [];
    const pricing = {
      persistMarketReference: jest.fn(async (cid: string) => { if (cid === c('a')) throw new Error('INT4 fuera de rango'); writes.push(cid); }),
    };
    let calls = 0;
    const provider = {
      source: 'pokemonpricetracker',
      fetchPricesForSet: jest.fn(async () => {
        calls += 1;
        if (calls === 1) throw new Error('payload hostil');
        return { rows: [row(base, 100, '1'), row(base + 1, 200, '2')], fetchedRaw: 2, skipped: 0, requestOk: true };
      }),
    };
    const svc = mkSvc(provider, pricing);
    jest.spyOn(svc as any, 'providerFor').mockResolvedValue(provider);
    jest.spyOn(svc as any, 'listSetIdsForIngest').mockResolvedValue([set2, set1]);
    jest.spyOn(svc as any, 'ingestStamped').mockResolvedValue(undefined);
    const res = await svc.ingestAll(fx);
    expect(res.sets).toBe(2);
    expect(provider.fetchPricesForSet).toHaveBeenCalledTimes(2); // el 2.º set SÍ se ingirió
    expect(writes).toEqual([c('b')]); // la fila rota (a) no tumbó a la sana (b)
  });

  it('PPT-25: pieza publicada con ÚNICA fuente PPT sin enlace ⇒ 1 PendingPriceEntry tras el cálculo; se cierra al llegar tcgdex', async () => {
    await prisma.inventoryItem.create({
      data: { folio: `P25-${tag}`, cardId: c('pub'), productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date() },
    });
    await prisma.priceReference.create({ data: { id: randomUUID(), cardId: c('pub'), productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'pokemonpricetracker' as any, priceMxnCents: 100_00, capturedDate: day(0) } });
    const state = new PptSyncStateService(prisma as any);
    const svc = mkSvc({ source: 'pokemonpricetracker' }, pricingReal(), state);
    const set = await prisma.cardSet.findUniqueOrThrow({ where: { id: set2 } });
    await (svc as any).reconcilePublishedPrices(set);
    const open = () => prisma.pendingPriceEntry.count({ where: { cardId: c('pub'), status: 'open' } });
    expect(await open()).toBe(1);
    // llega una fuente fresca que sí cotiza ⇒ la cola se cierra sola
    await prisma.priceReference.create({ data: { id: randomUUID(), cardId: c('pub'), productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgdex' as any, priceMxnCents: 120_00, capturedDate: day(0) } });
    await (svc as any).reconcilePublishedPrices(set);
    expect(await open()).toBe(0);
    const st = await state.get();
    expect(st?.pendingByPpt22).toBeGreaterThanOrEqual(1); // cuenta para la alarma (iii)
  });

  it('PPT-25: PPT sin captura 3 días UTC ⇒ exactamente 1 correo por día aunque se evalúe varias veces; con captura reciente ⇒ 0', async () => {
    const sent: any[] = [];
    const mail = { send: jest.fn(async (m: any) => { sent.push(m); return {}; }) };
    const spy = jest.spyOn(prisma.user, 'findMany').mockResolvedValue([{ isOwner: true, role: 'super_admin', email: 'dueno@example.test', status: 'active', deletedAt: null }] as any);
    const state = new PptSyncStateService(prisma as any, mail as any);
    const put = (lastCaptureAt: string | null) =>
      prisma.configSetting.upsert({
        where: { key: PPT_SYNC_STATE_KEY },
        create: { key: PPT_SYNC_STATE_KEY, valueJson: { day: '2000-01-01', entries: 0, lastCaptureAt } as any },
        update: { valueJson: { day: '2000-01-01', entries: 0, lastCaptureAt } as any },
      });
    try {
      await prisma.configSetting.deleteMany({ where: { key: { startsWith: 'ppt-alarm:' } } });
      await put(new Date(Date.now() - 1 * 86_400_000).toISOString());
      await state.evaluateAlarms();
      expect(sent).toHaveLength(0);
      await put(new Date(Date.now() - 3 * 86_400_000).toISOString());
      await state.evaluateAlarms();
      await state.evaluateAlarms();
      expect(sent).toHaveLength(1);
      expect(sent[0].idempotencyKey).toContain(`ppt-alarm:sin-captura:${new Date().toISOString().slice(0, 10)}`);
    } finally {
      spy.mockRestore();
      await prisma.configSetting.deleteMany({ where: { key: PPT_SYNC_STATE_KEY } });
    }
  });

  it('PPT-25: los contadores se persisten (sobreviven a una instancia nueva) y se leen por sync-status', async () => {
    await prisma.configSetting.deleteMany({ where: { key: PPT_SYNC_STATE_KEY } });
    await new PptSyncStateService(prisma as any).record({ entries: 150, unlinked: 40, badId: 2 }, { captured: true });
    const st = await new PptSyncStateService(prisma as any).get();
    expect(st).toMatchObject({ entries: 150, unlinked: 40, badId: 2 });
    expect(st?.lastCaptureAt).not.toBeNull();
    expect(PptSyncStateService.alarmsFor(st, new Date()).map((a) => a.type)).toEqual(['sin-enlace']);
    await prisma.configSetting.deleteMany({ where: { key: PPT_SYNC_STATE_KEY } });
  });

  describe('PPT-25 correo: fallo de envío, concurrencia y «nunca capturó»', () => {
    const owner = [{ isOwner: true, role: 'super_admin', email: 'dueno@example.test', status: 'active', deletedAt: null }] as any;
    const putState = (v: Record<string, unknown>) =>
      prisma.configSetting.upsert({ where: { key: PPT_SYNC_STATE_KEY }, create: { key: PPT_SYNC_STATE_KEY, valueJson: v as any }, update: { valueJson: v as any } });
    const clean = () => prisma.configSetting.deleteMany({ where: { OR: [{ key: PPT_SYNC_STATE_KEY }, { key: { startsWith: 'ppt-alarm:' } }] } });
    const old = new Date(Date.now() - 4 * 86_400_000).toISOString();
    let spy: jest.SpyInstance;
    beforeEach(async () => { spy = jest.spyOn(prisma.user, 'findMany').mockResolvedValue(owner); await clean(); });
    afterEach(async () => { spy.mockRestore(); await clean(); });

    it('si el envío FALLA no queda marca: el siguiente barrido reintenta y sale 1 correo', async () => {
      await putState({ day: '2000-01-01', lastCaptureAt: old, since: old.slice(0, 10) });
      let fail = true;
      const sent: any[] = [];
      const mail = { send: jest.fn(async (m: any) => { if (fail) throw new Error('resend caído'); sent.push(m); return {}; }) };
      const state = new PptSyncStateService(prisma as any, mail as any);
      expect(await state.evaluateAlarms()).toEqual([]);
      fail = false;
      expect(await state.evaluateAlarms()).toHaveLength(1);
      expect(await state.evaluateAlarms()).toEqual([]); // ya avisado hoy
      expect(sent).toHaveLength(1);
    });

    it('8 barridos concurrentes ⇒ exactamente 1 correo por tipo y día', async () => {
      await putState({ day: '2000-01-01', lastCaptureAt: old, since: old.slice(0, 10) });
      const mail = { send: jest.fn(async () => ({})) };
      await Promise.all(Array.from({ length: 8 }, () => new PptSyncStateService(prisma as any, mail as any).evaluateAlarms()));
      expect(mail.send).toHaveBeenCalledTimes(1);
    });

    it('PPT que NUNCA capturó (sin lastCaptureAt) y activa hace > 2 días ⇒ alarma «sin captura»', async () => {
      await putState({ day: '2000-01-01', lastCaptureAt: null, since: old.slice(0, 10) });
      const mail = { send: jest.fn(async () => ({})) };
      await new PptSyncStateService(prisma as any, mail as any).evaluateAlarms();
      expect(mail.send).toHaveBeenCalledTimes(1);
      expect((mail.send.mock.calls[0] as any)[0].idempotencyKey).toContain('ppt-alarm:sin-captura:');
    });

    it('PPT recién activada sin estado ⇒ se crea `since`=hoy y NO se avisa el primer día', async () => {
      const mail = { send: jest.fn(async () => ({})) };
      const state = new PptSyncStateService(prisma as any, mail as any);
      await state.evaluateAlarms();
      expect(mail.send).not.toHaveBeenCalled();
      expect((await state.get())?.since).toBe(new Date().toISOString().slice(0, 10));
    });
  });
});
