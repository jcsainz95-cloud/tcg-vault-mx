/**
 * price-evidence-l6-liga.e2e-spec.ts — 💰 §EVIDENCIA-L6, criterio 9 (L6-S2) contra Postgres REAL.
 * La versión Staff la crean los escritores REALES: import del grupo (`TcgcsvSetImportService`) → barrido (`ingestSet`, provider
 * `tcgcsv_singles`) → corrida `daily`. Solo el proveedor es simulado (TCGCSV, PPT, TCGdex, pokemontcg.io): nada sale a internet.
 */
import { Logger } from '@nestjs/common';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { LISTING_PRICE_FORMULA_VERSION_KEY, ListingPriceService, formulaVersionOf } from '../../src/modules/pricing/listing-price.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { TcgcsvSetImportService } from '../../src/modules/catalog/tcgcsv-set-import.service';
import { PokemonTcgIoClient } from '../../src/modules/catalog/pokemontcg-io.client';
import { SEALED_SALE_PRICE_INCLUDE, saleDisplayCentsOf, usdToMxnCents } from '../../src/common/money';
import { resetEvidenceSignal } from '../../src/modules/pricing/price-evidence-signal';
import type { SaleItem } from '../../src/modules/pricing/sale-decision.service';
import { FakePpt, FakeTcgcsv, cleanup, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

const NORMAL_P = 106_000;
const STAFF_P = 260_300;
const STAFF_MID_P = 7_300;
const DIALS = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036 };
const TOUCHED = ['price_evidence_mode', 'price_provider', 'thin_market_sell_policy', 'cost_floor_mode', ...Object.keys(DIALS)];
const DAY = 86_400_000;

/** El TCGCSV del kit más lo que pide el import (`listGroups`, `getCardProducts`). */
class ImportableTcgcsv extends FakeTcgcsv {
  override async listGroups(): Promise<never[]> {
    return [...this.groups.keys()].map((groupId) => ({ groupId, name: `L6 Liga ${groupId}` })) as never[];
  }
  async getCardProducts(groupId: number) {
    return (this.groups.get(groupId) ?? []).map((i) => ({ productId: i.productId, name: i.name, number: i.number, rarity: 'Rare' }));
  }
}

describe('E2E — §EVIDENCIA-L6 criterio 9: la Staff de los escritores reales conserva por su propia fila', () => {
  const tcgcsv = new ImportableTcgcsv();
  const ppt = new FakePpt();
  let h: E2EHarness;
  let pricing: PricingService;
  let evidence: PriceEvidenceService;
  let ingest: PriceIngestService;
  let lp: ListingPriceService;
  let settings: SettingsService;
  let prevSettings: { key: string; valueJson: unknown }[] = [];
  const groupId = 910_000 + Math.floor(Math.random() * 80_000);
  const base = 69_000_000 + Math.floor(Math.random() * 900_000);
  const NORMAL_ID = base;
  const STAFF_ID = base + 1;
  let setId = '';
  let cardId = '';

  async function setting(key: string, value: unknown): Promise<void> {
    await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
    evidence.resetCache();
    lp.resetFormulaStaleCache();
  }

  beforeAll(async () => {
    h = await E2EHarness.create((b) => withFakes(tcgcsv, ppt)(b).overrideProvider(PokemonTcgIoClient).useValue({ getSets: async () => [], getSetsBounded: async () => [] }));
    await seedE2E(h.prisma);
    pricing = h.app.get(PricingService);
    evidence = h.app.get(PriceEvidenceService);
    ingest = h.app.get(PriceIngestService);
    lp = h.app.get(ListingPriceService);
    settings = h.app.get(SettingsService);
    prevSettings = await h.prisma.configSetting.findMany({ where: { key: { in: TOUCHED } }, select: { key: true, valueJson: true } });
    await setting('price_provider', 'tcgcsv_singles');
    for (const [k, v] of Object.entries(DIALS)) await setting(k, v);
    await setting('cost_floor_mode', 'shadow');
    await setting('thin_market_sell_policy', 'listado');
    await setting('price_evidence_mode', 'on');
    await setting(LISTING_PRICE_FORMULA_VERSION_KEY, { v: formulaVersionOf(await settings.getIvaDials()) });
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    resetEvidenceSignal();
    await h.prisma.priceEvidence.deleteMany({});
  });

  afterAll(async () => {
    if (!h) return;
    await lp.idle();
    await h.prisma.priceEvidence.deleteMany({});
    await h.prisma.listingPriceRun.updateMany({
      where: { trigger: 'daily', businessDate: { gt: new Date(Date.now() + 300 * DAY) } },
      data: { trigger: 'manual_price', businessDate: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`) },
    });
    if (setId) await cleanup(h.prisma, [{ setId, setExternalId: '', groupId, cardIds: [cardId], productIds: [NORMAL_ID, STAFF_ID] }]);
    await h.prisma.configSetting.deleteMany({ where: { key: { in: TOUCHED } } });
    for (const r of prevSettings) await h.prisma.configSetting.create({ data: { key: r.key, valueJson: r.valueJson as never } });
    lp.resetFormulaStaleCache();
    await h.close();
  });

  it('C9 importar → barrer (Staff `sin_verificar`, normal sana) → `daily`: ficha, fila y cobro conservan 260300', async () => {
    const fx = (await pricing.fxSnapshotSafe())!;
    const curve = await pricing.loadPricingCurve();
    const premiumFloorPolicy = await pricing.loadSalePremiumFloorPolicy();
    const dials = await settings.getIvaDials();
    const usdFor = (target: number): number => {
      const shown = (usd: number) => {
        const s = pricing.decideSalePrice({ referenceMxnCents: usdToMxnCents(usd, fx.rate, fx.bufferPct), rarityCanonical: 'Rare', controls: null, curve, premiumFloorPolicy });
        return saleDisplayCentsOf({ listPriceCents: s.priceCents!, fixedDisplayCents: null }, dials);
      };
      let lo = 1;
      let hi = 2_000_000;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (shown(m) < target) lo = m + 1;
        else hi = m;
      }
      expect(shown(lo)).toBe(target);
      return lo;
    };
    const normal = usdFor(NORMAL_P);
    const staff = usdFor(STAFF_P);
    const staffMid = usdFor(STAFF_MID_P);
    const sub = (market: number, list: number) => [{ sub: 'Holofoil' as const, market: market / 100, low: list / 100, mid: list / 100, high: list / 100 }];
    const feed = (staffList: number) =>
      tcgcsv.set(groupId, [
        { productId: NORMAL_ID, name: 'Zelda Liga', number: '001', subs: sub(normal, normal) },
        { productId: STAFF_ID, name: 'Zelda Liga [Staff]', number: '001', subs: sub(staff, staffList) },
      ]);

    // 1) importar (escritor real): la Staff cuelga como `stamped` de la carta normal.
    feed(staff);
    const imported = await h.app.get(TcgcsvSetImportService).importGroup(groupId, { kind: 'system', job: 'l6-liga' }, { discovered: { name: `L6 Liga ${groupId}` } });
    setId = imported.setId;
    expect([imported.created, imported.stamped]).toEqual([1, 1]);
    const staffCp = await h.prisma.cardProduct.findUniqueOrThrow({ where: { tcgplayerProductId: STAFF_ID } });
    const normalCp = await h.prisma.cardProduct.findUniqueOrThrow({ where: { tcgplayerProductId: NORMAL_ID } });
    cardId = staffCp.cardId;
    expect([staffCp.kind, staffCp.inheritsBase, normalCp.kind, normalCp.cardId]).toEqual(['stamped', false, 'set_base', cardId]);

    // 2) primer barrido (mercado sano): los dos productos ganan fila de evidencia; la pieza Staff se publica en 260300.
    const sweepFx = fx as unknown as Parameters<PriceIngestService['ingestSet']>[1];
    await ingest.ingestSet(setId, sweepFx);
    const row = (cp: string) => h.prisma.priceEvidence.findUnique({ where: { cardProductId_finish: { cardProductId: cp, finish: 'holofoil' } } });
    expect([(await row(staffCp.id))?.verdict, (await row(normalCp.id))?.verdict]).toEqual(['coherente', 'coherente']);
    const id = (
      await h.prisma.inventoryItem.create({
        data: {
          folio: `PL6L-${Date.now()}`, cardId, cardProductId: STAFF_ID, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ownerType: 'platform', status: 'listed',
          acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date(),
        },
      })
    ).id;
    const loadItem = async () =>
      (await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } })) as unknown as SaleItem;
    const stored = async () => (await h.prisma.listingPrice.findUnique({ where: { inventoryItemId: id } }))?.unitPriceCents;
    const listing = async () => (await h.api<{ displayPriceCents?: number }>('GET', `/catalog/listings/${id}`)).body.displayPriceCents;
    const charge = async () => (await lp.chargeDecisionsFor([await loadItem()], await settings.getIvaDials()))[0].unitPriceCents;
    await lp.idle();
    await lp.run('manual_price', [id]);
    await lp.idle();
    expect([await stored(), await listing(), await charge()]).toEqual([STAFF_P, STAFF_P, STAFF_P]);

    // 3) segundo barrido: el listado de la Staff se hunde y PPT no contesta ⇒ su fila `sin_verificar` (el feed emite su mid).
    feed(staffMid);
    ppt.mode = '500';
    evidence.resetCache();
    await ingest.ingestSet(setId, sweepFx);
    await lp.idle();
    expect([(await row(staffCp.id))?.verdict, (await row(normalCp.id))?.verdict]).toEqual(['sin_verificar', 'coherente']);
    const ref = await h.prisma.priceReference.findFirst({ where: { cardProductId: staffCp.id }, orderBy: { capturedDate: 'desc' } });
    expect(ref?.priceMxnCents).toBe(usdToMxnCents(staffMid, fx.rate, fx.bufferPct));

    // 4) la corrida diaria.
    evidence.resetCache();
    expect((await lp.dailyTick(new Date(Date.now() + 500 * DAY))).status).toBe('ran');
    await lp.idle();
    expect([await stored(), await listing(), await charge()]).toEqual([STAFF_P, STAFF_P, STAFF_P]);
  });
});
