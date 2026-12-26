/**
 * sibling-reference.e2e-spec.ts — 💰 §REFERENCIA-HERMANA (API_CONTRACT_REFERENCIA_HERMANA.md, RH-1…RH-7, RH-9, RH-10).
 * El precio de la carta NORMAL sale solo de la normal. Importador y barrido REALES contra Postgres REAL; proveedores SIMULADOS
 * (ni TCGCSV, ni pokemontcg.io, ni PPT, ni TCGdex). FX fija 20 MXN/USD: normal US$53 = 106000; hermanas 2061000 o 7300.
 * Cada orden de inserción se fuerza reescribiendo el id del `CardProduct` (es el último desempate del árbitro).
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { FakePpt, FakeTcgcsv, FeedItem, withFakes } from './helpers/price-evidence-kit';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { PokemonTcgIoClient } from '../../src/modules/catalog/pokemontcg-io.client';
import { TcgcsvSetImportService } from '../../src/modules/catalog/tcgcsv-set-import.service';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { FxService } from '../../src/modules/pricing/fx.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { StampedIngestService } from '../../src/modules/pricing/stamped-ingest.service';
import { CardProductResolverService } from '../../src/modules/catalog/card-product-resolver.service';
import { SupplySuggestService } from '../../src/modules/supply/supply-suggest.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { SettingKey } from '../../src/modules/settings/settings.constants';
import { BuylistService } from '../../src/modules/buylist/buylist.service';
import { variantKey } from '../../src/common/variant-key';

jest.setTimeout(900_000);

const FX = { rate: 20, bufferPct: 0 };
const NORMAL_USD = 53;
const HIGH_USD = 1030.5; // 2061000
const LOW_USD = 3.65; // 7300
const run = randomUUID().slice(0, 6);
const day = (n: number) => new Date(new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10));

class Feed extends FakeTcgcsv {
  meta = new Map<number, { name: string; publishedOn: string }>();
  override async listGroups(): Promise<never[]> {
    return [...this.meta].map(([groupId, m]) => ({ groupId, ...m })) as never[];
  }
  async getCardProducts(groupId: number) {
    return (this.groups.get(groupId) ?? []).map((i) => ({ productId: i.productId, name: i.name, number: i.number, rarity: 'Rare', imageUrl: null }));
  }
}

type Order = 'sister_first' | 'normal_first';
/** RH-6 / RH-7: cifras MEDIDAS sobre la base `432ec830` (antes del cambio); el lote no las puede mover. */
const RH6_BASE: Record<string, string> = {
  stamped: 'venta=556900 compra=200000',
  promo: 'venta=sin compra=300000', // promo/deck: la pieza de set no se vende por su producto (contrato §3 «solo compra»)
  deck_exclusive: 'venta=sin compra=400000',
  variant: 'venta=1392200 compra=500000',
};
const RH7_BASE: Record<string, string> = {
  '0': 'venta=556900 compra=pending', // solo promo
  '1': 'venta=835300 compra=pending', // solo sello
  '2': 'venta=1113800 compra=pending', // solo deck
  '3': 'venta=sin compra=pending', // solo patrón (nunca cotizó a la normal)
};
interface Slot {
  n: number;
  order: Order;
  /** `null` = carta de control (sin hermana). */
  sisterUsd: number | null;
  cardId: string;
  itemId: string;
  normalPid: number;
  sisterPid: number;
}
interface SetFx {
  setId: string;
  groupId: number;
  slots: Slot[];
}

describe('E2E — §REFERENCIA-HERMANA: el precio de la normal no sale de otra versión', () => {
  let h: E2EHarness;
  const feed = new Feed();
  const ppt = new FakePpt();
  let importer: TcgcsvSetImportService;
  let ingest: PriceIngestService;
  let listing: ListingPriceService;
  let pricing: PricingService;
  let settings: SettingsService;
  let customerToken: string;
  let addressId: string;
  const sets: SetFx[] = [];
  const extraSetIds: string[] = [];
  let gseq = 0;
  let pidSeq = 40_000_000 + Math.floor(Math.random() * 40_000_000);
  let folio = 0;

  beforeAll(async () => {
    h = await E2EHarness.create((b) => withFakes(feed, ppt)(b).overrideProvider(PokemonTcgIoClient).useValue({ getSetsBounded: async () => [] }));
    await seedE2E(h.prisma);
    importer = h.app.get(TcgcsvSetImportService);
    ingest = h.app.get(PriceIngestService);
    listing = h.app.get(ListingPriceService);
    pricing = h.app.get(PricingService);
    settings = h.app.get(SettingsService);
    jest.spyOn(h.app.get(FxService), 'getCurrent').mockResolvedValue({ ...FX, source: 'banxico', effectiveDate: day(0).toISOString().slice(0, 10) } as never);
    customerToken = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    const user = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId: user.id } })).id;
  });

  afterAll(async () => {
    if (!h) return;
    await h.prisma.configSetting.deleteMany({ where: { key: SettingKey.PRICE_EVIDENCE_MODE } });
    await listing.idle();
    const cardIds = sets.flatMap((s) => s.slots.map((x) => x.cardId));
    const setIds = [...sets.map((s) => s.setId), ...extraSetIds];
    const all = (await h.prisma.card.findMany({ where: { setId: { in: setIds } }, select: { id: true } })).map((c) => c.id).concat(cardIds);
    const reqs = await h.prisma.sellRequest.findMany({ where: { items: { some: { cardId: { in: all } } } }, select: { id: true } });
    await h.prisma.sellRequestItem.deleteMany({ where: { cardId: { in: all } } });
    await h.prisma.sellRequest.deleteMany({ where: { id: { in: reqs.map((r) => r.id) }, items: { none: {} } } });
    const items = (await h.prisma.inventoryItem.findMany({ where: { cardId: { in: all } }, select: { id: true } })).map((i) => i.id);
    const orders = await h.prisma.order.findMany({ where: { items: { some: { inventoryItemId: { in: items } } } }, select: { id: true } });
    await h.prisma.orderItem.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
    await h.prisma.order.deleteMany({ where: { id: { in: orders.map((o) => o.id) } } });
    await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: items } } });
    await h.prisma.inventoryItem.deleteMany({ where: { id: { in: items } } });
    await h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: all } } });
    await h.prisma.variantPriceOverride.deleteMany({ where: { cardId: { in: all } } });
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: all } } });
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: all } } });
    await h.prisma.priceEvidence.deleteMany({ where: { cardProduct: { cardId: { in: all } } } });
    await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: all } } });
    await h.prisma.card.deleteMany({ where: { id: { in: all } } });
    await h.prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
    await h.close();
  });

  // ───────────────────────────── montaje: importador + barrido reales ─────────────────────────────

  const sub = (usd: number) => [{ sub: 'Holofoil' as const, market: usd, low: usd, mid: usd, high: usd }];

  /** Declara un grupo TCGCSV simulado; `kinds[i] = null` ⇒ carta de control. */
  function plan(spec: { order: Order; sisterUsd: number | null }[]): { groupId: number; slots: Omit<Slot, 'cardId' | 'itemId'>[] } {
    gseq += 1;
    const groupId = 810_000 + gseq * 3 + (parseInt(run.slice(0, 4), 16) % 3000) * 100;
    feed.meta.set(groupId, { name: `Hermana ${run} ${gseq}`, publishedOn: '2026-01-01' });
    const slots = spec.map((s, i) => ({ n: i + 1, order: s.order, sisterUsd: s.sisterUsd, normalPid: (pidSeq += 1), sisterPid: (pidSeq += 1) }));
    return { groupId, slots };
  }
  const name = (groupId: number, n: number) => `Zeta${run}g${groupId}n${n}`;
  function publishFeed(groupId: number, slots: Omit<Slot, 'cardId' | 'itemId'>[], withSisters: boolean): void {
    const items: FeedItem[] = [];
    for (const s of slots) {
      items.push({ productId: s.normalPid, name: name(groupId, s.n), number: `${s.n}/200`, subs: sub(NORMAL_USD) });
      if (withSisters && s.sisterUsd != null) items.push({ productId: s.sisterPid, name: `${name(groupId, s.n)} [Staff]`, number: `${s.n}/200`, subs: sub(s.sisterUsd) });
    }
    feed.set(groupId, items);
  }

  /** El id del `CardProduct` es el último desempate del árbitro: se fija para probar los dos órdenes (la FK cae en cascada). */
  async function forceOrder(slots: Omit<Slot, 'cardId' | 'itemId'>[]): Promise<void> {
    for (const s of slots) {
      const tail = `${run}-${s.normalPid}`;
      const pairs: [number, string][] = [
        [s.normalPid, s.order === 'normal_first' ? `0-${tail}-n` : `z-${tail}-n`],
        [s.sisterPid, s.order === 'normal_first' ? `z-${tail}-s` : `0-${tail}-s`],
      ];
      for (const [pid, id] of pairs) await h.prisma.cardProduct.updateMany({ where: { tcgplayerProductId: pid }, data: { id } });
    }
  }

  const importGroup = (groupId: number) => importer.importGroup(groupId, undefined, { discovered: { name: feed.meta.get(groupId)!.name } });
  const sweep = async (setId: string) => {
    await ingest.ingestSet(setId, FX);
    await listing.idle();
  };

  async function build(groupId: number, slots: Omit<Slot, 'cardId' | 'itemId'>[], withSisters: boolean): Promise<SetFx> {
    publishFeed(groupId, slots, withSisters);
    const res = await importGroup(groupId);
    await forceOrder(slots);
    const full: Slot[] = [];
    for (const s of slots) {
      const cp = await h.prisma.cardProduct.findUniqueOrThrow({ where: { tcgplayerProductId: s.normalPid }, select: { cardId: true } });
      folio += 1;
      const it = await h.prisma.inventoryItem.create({
        data: { folio: `RH-${run}-${folio}`, cardId: cp.cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date() },
      });
      full.push({ ...s, cardId: cp.cardId, itemId: it.id });
    }
    const fx = { setId: res.setId, groupId, slots: full };
    sets.push(fx);
    return fx;
  }

  /** Envejece 3 días lo escrito y quita los casos del alta: una carta establecida, con base (la de la normal). */
  async function age(fx: SetFx, days = 3): Promise<void> {
    await h.prisma.priceReference.updateMany({ where: { cardId: { in: fx.slots.map((s) => s.cardId) } }, data: { capturedDate: day(days), evidenceDate: day(days) } });
    await h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: fx.slots.map((s) => s.cardId) } } });
  }

  // ───────────────────────────── medición: lo que ve y paga el cliente ─────────────────────────────

  interface Money {
    ficha: unknown;
    listing: unknown;
    cart: unknown;
    charge: unknown;
    row: unknown;
    quote: unknown;
    bounty: unknown;
    request: unknown;
    cases: number;
    ref: unknown;
  }

  async function measure(fx: SetFx, opts: { charge?: boolean; buy?: boolean } = {}): Promise<Map<number, Money>> {
    const out = new Map<number, Money>();
    await listing.run('manual_price', fx.slots.map((s) => s.itemId));
    await listing.idle();
    const keys = fx.slots.map((s) => ({ cardId: s.cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const }));
    const refs = await pricing.getReferencesBatch(keys);
    const held = await pricing.saleRetentionFor(keys);

    const shown = new Map<string, { ficha: unknown; listing: unknown }>();
    for (const s of fx.slots) {
      const card = await h.api<any>('GET', `/catalog/cards/${s.cardId}`);
      const one = await h.api<any>('GET', `/catalog/listings/${s.itemId}`);
      shown.set(s.itemId, {
        ficha: card.status === 200 ? (card.body.listings.find((l: any) => l.representativeInventoryItemId === s.itemId)?.displayPriceCents ?? 'sin') : card.status,
        listing: one.status === 200 ? (one.body.displayPriceCents ?? 'sin') : one.status,
      });
    }

    const charged = new Map<string, number | string>();
    const cart = new Map<string, number | string>();
    for (let i = 0; i < fx.slots.length; i += 8) {
      const ids = fx.slots.slice(i, i + 8).map((s) => s.itemId);
      const q = await h.api<any>('POST', '/checkout/quote', { token: customerToken, json: { inventoryItemIds: ids } });
      for (const id of ids) cart.set(id, q.status === 200 ? (q.body.items.find((x: any) => x.inventoryItemId === id)?.unitPriceCents ?? 'ausente') : `${q.status} ${q.body?.error?.code}`);
      if (opts.charge !== false) {
        const c = await h.api<any>('POST', '/checkout/session', { token: customerToken, json: { inventoryItemIds: ids } });
        const lines = c.status < 300 ? await h.prisma.orderItem.findMany({ where: { inventoryItemId: { in: ids } }, orderBy: { id: 'asc' }, select: { inventoryItemId: true, unitPriceCents: true } }) : [];
        for (const id of ids) charged.set(id, c.status < 300 ? (lines.find((l) => l.inventoryItemId === id)?.unitPriceCents ?? 'ausente') : `${c.status} ${c.body?.error?.code}`);
        // libera las piezas para la siguiente medición
        const orders = await h.prisma.order.findMany({ where: { items: { some: { inventoryItemId: { in: ids } } } }, select: { id: true } });
        await h.prisma.orderItem.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
        await h.prisma.order.deleteMany({ where: { id: { in: orders.map((o) => o.id) } } });
        await h.prisma.inventoryItem.updateMany({ where: { id: { in: ids } }, data: { status: 'listed', reservedUntil: null, reservedByOrderId: null } });
      }
    }

    const quote = new Map<string, unknown>();
    const bounty = new Map<string, unknown>();
    const request = new Map<string, unknown>();
    if (opts.buy !== false) {
      for (let i = 0; i < fx.slots.length; i += 50) {
        const chunk = fx.slots.slice(i, i + 50);
        const r = await h.api<any>('POST', '/buylist/quote/batch', { json: { items: chunk.map((s) => ({ cardId: s.cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' })) } });
        chunk.forEach((s, j) => {
          const x = r.body.results?.[j];
          quote.set(s.cardId, x?.ok ? (x.quote.quotedPriceCents ?? 'pendiente') : `${r.status} ${x?.error?.code}`);
        });
      }
      // la vitrina pública de bounties corta en 50: se mide la cotización con el bounty puesto, que es lo que un bounty paga (§M2-B).
      const buy = h.app.get(BuylistService);
      for (const s of fx.slots) {
        await h.prisma.variantPriceOverride.upsert({
          where: { cardId_productType_gradeKey_finish: { cardId: s.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil' } },
          create: { cardId: s.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', bountyEnabled: true, bountyPriceCents: 90_000 },
          update: { bountyEnabled: true, bountyPriceCents: 90_000 },
        });
        const q: any = await buy.publicQuote(s.cardId, 'raw', 'NM', 'holofoil');
        bounty.set(s.cardId, `${q.priceBasis}:${q.quote.quotedPriceCents}`);
      }
      await h.prisma.variantPriceOverride.deleteMany({ where: { cardId: { in: fx.slots.map((s) => s.cardId) } } });
      // solicitud de compra: muestra de 2 por orden + 1 control (tope por solicitud)
      const pick = (o: Order) => fx.slots.filter((s) => s.order === o && s.sisterUsd != null).slice(0, 2);
      const sample = [...pick('sister_first'), ...pick('normal_first'), fx.slots.find((s) => s.sisterUsd == null)!];
      const rq = await h.api<any>('POST', '/buylist/requests', {
        token: customerToken,
        json: { items: sample.map((s) => ({ cardId: s.cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' })), clabe: '032180000118359719', addressId },
      });
      const rows = rq.status < 300 ? await h.prisma.sellRequestItem.findMany({ where: { cardId: { in: sample.map((s) => s.cardId) } } }) : [];
      for (const s of sample) request.set(s.cardId, rq.status < 300 ? ((rows.find((x) => x.cardId === s.cardId) as any)?.quotedPriceCents ?? 'pendiente') : `${rq.status} ${rq.body?.error?.code} ${JSON.stringify(rq.body?.error?.details)}`);
      if (rq.status < 300) {
        const ids = [...new Set(rows.map((x) => x.sellRequestId))];
        await h.prisma.sellRequestItem.deleteMany({ where: { sellRequestId: { in: ids } } });
        await h.prisma.sellRequest.deleteMany({ where: { id: { in: ids } } });
      }
    }

    for (const s of fx.slots) {
      const k = variantKey({ cardId: s.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil' });
      const row = await h.prisma.listingPrice.findFirst({ where: { inventoryItemId: s.itemId } });
      out.set(s.n, {
        ...shown.get(s.itemId)!,
        cart: cart.get(s.itemId),
        charge: charged.get(s.itemId) ?? null,
        row: (row as any)?.unitPriceCents ?? 'sin',
        quote: quote.get(s.cardId) ?? null,
        bounty: bounty.get(s.cardId) ?? null,
        request: request.get(s.cardId) ?? null,
        cases: await h.prisma.priceReviewCase.count({ where: { cardId: s.cardId } }),
        ref: held.get(k)?.referenceMxnCents ?? held.get(k)?.status ?? refs.get(k)?.referenceMxnCents ?? 'pending',
      });
    }
    return out;
  }

  const FIELDS: (keyof Money)[] = ['ficha', 'listing', 'cart', 'charge', 'row', 'quote', 'bounty', 'request', 'cases', 'ref'];
  /** Compara cada carta CON hermana contra las de control (mismo precio, sin hermana); devuelve «campo: orden k/N» y las cifras vistas. */
  function compare(fx: SetFx, m: Map<number, Money>, only: (keyof Money)[] = FIELDS): { ok: Record<string, string>; wrong: string[] } {
    const control = fx.slots.filter((s) => s.sisterUsd == null).map((s) => m.get(s.n)!);
    expect(control.length).toBeGreaterThan(0);
    const ok: Record<string, string> = {};
    const wrong: string[] = [];
    for (const f of only) {
      // la solicitud solo se mide en la muestra
      const expected = control.map((c) => c[f]).find((v) => v != null);
      process.stdout.write(`CTRL ${f}=${String(expected)} `);
      for (const order of ['sister_first', 'normal_first'] as const) {
        const rows = fx.slots.filter((s) => s.sisterUsd != null && s.order === order && m.get(s.n)![f] != null);
        const good = rows.filter((s) => m.get(s.n)![f] === expected).length;
        ok[`${f} ${order}`] = `${good}/${rows.length}`;
        if (good !== rows.length) {
          const seen = new Map<string, number>();
          for (const s of rows) if (m.get(s.n)![f] !== expected) seen.set(`${s.sisterUsd}->${String(m.get(s.n)![f])}`, (seen.get(`${s.sisterUsd}->${String(m.get(s.n)![f])}`) ?? 0) + 1);
          wrong.push(`${f} ${order}: esperado ${String(expected)}, mal ${rows.length - good}/${rows.length} ${JSON.stringify([...seen])}`);
        }
      }
    }
    return { ok, wrong };
  }

  /** 32 sister-first + 32 normal-first (mitad hermana cara, mitad barata) + 4 de control. */
  const sixtyFour = () => [
    ...Array.from({ length: 32 }, (_, i) => ({ order: 'sister_first' as const, sisterUsd: i % 2 === 0 ? HIGH_USD : LOW_USD })),
    ...Array.from({ length: 32 }, (_, i) => ({ order: 'normal_first' as const, sisterUsd: i % 2 === 0 ? HIGH_USD : LOW_USD })),
    ...Array.from({ length: 4 }, () => ({ order: 'normal_first' as const, sisterUsd: null })),
  ];
  const sisterRowsWithoutProduct = (fx: SetFx) =>
    h.prisma.priceReference.count({ where: { cardId: { in: fx.slots.map((s) => s.cardId) }, cardProductId: null, priceMxnCents: { in: [2_061_000, 7_300] } } });

  async function scenario(history: boolean, spec = sixtyFour()): Promise<SetFx> {
    const p = plan(spec);
    if (!history) {
      const fx = await build(p.groupId, p.slots, true);
      await sweep(fx.setId);
      return fx;
    }
    const fx = await build(p.groupId, p.slots, false);
    await sweep(fx.setId);
    await age(fx);
    publishFeed(p.groupId, p.slots, true);
    await importGroup(p.groupId);
    await forceOrder(p.slots);
    await sweep(fx.setId);
    return fx;
  }

  it('RH-1 / RH-3 sin historia: venta y compra de la normal iguales a la carta sin hermana, en los dos órdenes', async () => {
    const fx = await scenario(false);
    const m = await measure(fx);
    const r = compare(fx, m);
    process.stdout.write(`RH-1 ${JSON.stringify(r.ok)}\n`);
    process.stdout.write(`S3 sin producto con cifra de hermana=${await sisterRowsWithoutProduct(fx)}\n`);
    expect(r.wrong).toEqual([]);
    expect(m.get(65)!.listing).toEqual(expect.any(Number));
    expect(await sisterRowsWithoutProduct(fx)).toBe(0);
  });

  it('RH-2 / RH-3 con 3 días de historia: mismo precio y 0 casos por la hermana', async () => {
    const fx = await scenario(true);
    const m = await measure(fx);
    const r = compare(fx, m);
    process.stdout.write(`RH-2 ${JSON.stringify(r.ok)}\n`);
    expect(r.wrong).toEqual([]);
    expect(await h.prisma.priceReviewCase.count({ where: { cardId: { in: fx.slots.map((s) => s.cardId) } } })).toBe(0);
    expect(await sisterRowsWithoutProduct(fx)).toBe(0);
  });

  it('RH-9 en off, shadow y on la normal no cambia por la hermana (on: hermana sin evidencia y con ella)', async () => {
    const small = () => [
      ...Array.from({ length: 8 }, (_, i) => ({ order: 'sister_first' as const, sisterUsd: i % 2 === 0 ? HIGH_USD : LOW_USD })),
      ...Array.from({ length: 8 }, (_, i) => ({ order: 'normal_first' as const, sisterUsd: i % 2 === 0 ? HIGH_USD : LOW_USD })),
      ...Array.from({ length: 2 }, () => ({ order: 'normal_first' as const, sisterUsd: null })),
    ];
    const report: Record<string, unknown> = {};
    const failures: string[] = [];
    for (const mode of ['off', 'shadow', 'on'] as const) {
      await h.prisma.configSetting.upsert({ where: { key: SettingKey.PRICE_EVIDENCE_MODE }, create: { key: SettingKey.PRICE_EVIDENCE_MODE, valueJson: mode }, update: { valueJson: mode } });
      (settings as any).invalidate?.();
      for (const history of [false, true]) {
        const fx = await scenario(history, small());
        if (mode === 'on') await h.prisma.priceEvidence.deleteMany({ where: { cardProduct: { cardId: { in: fx.slots.map((s) => s.cardId) }, kind: 'stamped' } } });
        const m = await measure(fx, { charge: mode === 'off', buy: true });
        const r = compare(fx, m);
        report[`${mode} ${history ? '3d' : 'sin'}`] = r.wrong.length === 0 ? 'igual' : r.wrong;
        failures.push(...r.wrong.map((w) => `${mode} ${history ? '3d' : 'sin'} ${w}`));
      }
      if (mode === 'on') {
        // «con evidencia de la hermana» se REPORTA (k/N), no se exige (§EVIDENCIA-L4/L6).
        const fx = await scenario(false, small());
        const m = await measure(fx, { charge: false });
        const r = compare(fx, m);
        report['on con evidencia de la hermana'] = r.wrong.length === 0 ? 'igual' : r.wrong;
        report['filas de evidencia de hermanas'] = await h.prisma.priceEvidence.count({ where: { cardProduct: { cardId: { in: fx.slots.map((s) => s.cardId) }, kind: 'stamped' } } });
      }
    }
    await h.prisma.configSetting.deleteMany({ where: { key: SettingKey.PRICE_EVIDENCE_MODE } });
    (settings as any).invalidate?.();
    process.stdout.write(`RH-9 ${JSON.stringify(report)}\n`);
    expect(failures).toEqual([]);
  });

  // ───────────────────────────── los otros escritores (b3 y resolver) ─────────────────────────────

  type Kind = 'set_base' | 'promo' | 'deck_exclusive' | 'stamped' | 'variant' | 'other';
  const nextPid = () => (pidSeq += 1);
  const ref = (cardId: string, cardProductId: string | null, usd: number, ago: number, source = 'tcgcsv_singles') =>
    h.prisma.priceReference.create({
      data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: source as never, cardProductId, priceUsdCents: Math.round(usd * 100), fxRate: FX.rate, fxBufferPct: 0, priceMxnCents: Math.round(usd * 100) * FX.rate, capturedDate: day(ago), evidenceDate: day(ago), refKind: 'market' },
    });
  interface Prod {
    id: string;
    pid: number;
    kind: Kind;
    name: string;
    number: string;
  }
  async function product(cardId: string, number: string, cardName: string, kind: Kind, suffix = ''): Promise<Prod> {
    const pid = nextPid();
    const name = `${cardName}${suffix}`;
    const cp = await h.prisma.cardProduct.create({
      data: { cardId, tcgplayerProductId: pid, kind, name, finishes: [kind === 'variant' ? 'reverse_holo' : 'holofoil'], ...(kind === 'stamped' ? { stampType: 'prize_pack' as const } : {}), ...(kind === 'variant' ? { pattern: 'master_ball', patternLabel: 'Master Ball' } : {}) },
    });
    return { id: cp.id, pid, kind, name, number };
  }
  async function card(setId: string, groupId: number, n: number): Promise<{ id: string; name: string; number: string }> {
    const cardName = name(groupId, n);
    const c = await h.prisma.card.create({ data: { externalId: `rh-${run}-${groupId}-${n}`, setId, name: cardName, number: String(n), availableFinishes: ['holofoil', 'reverse_holo'], rarity: 'Rare', rarityCanonical: 'Rare' } });
    return { id: c.id, name: cardName, number: String(n) };
  }
  /** Set con grupo propio confirmado (`release`) o sin confirmar por la regla B3. */
  async function manualSet(mode: 'release' | 'b3'): Promise<{ setId: string; groupId: number }> {
    gseq += 1;
    const groupId = 610_000 + gseq * 4 + (parseInt(run.slice(0, 4), 16) % 3000) * 100;
    const word = `Zorua${run}${gseq}`.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]);
    if (mode === 'b3') {
      feed.meta.set(groupId, { name: `EX ${word}`, publishedOn: '2020-01-01' });
      feed.meta.set(groupId + 1, { name: `EX ${word} Frontiers`, publishedOn: '2021-06-01' });
    } else feed.meta.set(groupId, { name: `Liberado ${run} ${gseq}`, publishedOn: '2026-01-01' });
    const set = await h.prisma.cardSet.create({
      data: mode === 'b3' ? { externalId: `rh-b3-${run}-${gseq}`, name: word, series: 'EX', releaseDate: '2020/01/01' } : { externalId: `rh-rel-${run}-${gseq}`, name: `Liberado ${run} ${gseq}`, pptSetId: String(groupId), tcgcsvGroupId: groupId },
    });
    extraSetIds.push(set.id);
    return { setId: set.id, groupId };
  }
  const feedOf = (groupId: number, prods: [Prod, number][]) =>
    feed.set(groupId, prods.map(([p, usd]) => ({ productId: p.pid, name: p.name, number: `${p.number}/200`, subs: p.kind === 'variant' ? [{ ...sub(usd)[0], sub: 'Reverse Holofoil' as const }] : sub(usd) })));
  /** La última referencia escrita de un producto. */
  const lastUsd = async (p: Prod) => (await h.prisma.priceReference.findFirst({ where: { cardProductId: p.id }, orderBy: [{ capturedDate: 'desc' }, { evidenceDate: 'desc' }] }))?.priceUsdCents ?? null;
  const casesOf = (cardId: string) => h.prisma.priceReviewCase.count({ where: { cardId } });
  const holdsOf = (p: Prod) => h.prisma.auditLog.count({ where: { action: 'pricing.sibling_hold', entityId: p.id } });

  /** Refresco B3 (§14.2) real: el paso de liga del barrido sobre productos `stamped` ya colgados. */
  const refreshB3 = async (prods: [Prod, number][]) => {
    const svc = h.app.get(StampedIngestService);
    const items = prods.map(([p, usd]) => ({ productId: p.pid, name: p.name, number: `${p.number}/200`, subs: sub(usd) }));
    return svc.ingestGroup(
      22880,
      items.map((i) => ({ productId: i.productId, name: i.name, number: i.number })),
      items.map((i) => ({ productId: i.productId, subTypeName: 'Holofoil', marketPrice: i.subs[0].market })),
      new Map(),
      FX,
    );
  };
  /** Enlace/reparación real (`onlyUnlinked`): precia los productos ya colgados pasando por el candado. */
  const resolve = (setId: string) => h.app.get(CardProductResolverService).resolveCardProductsForSet(setId, { onlyUnlinked: true });

  it('RH-4 refresco B3 de cada hermana: 0 casos en la normal y ningún veredicto cruzado', async () => {
    const { setId, groupId } = await manualSet('b3');
    const c = await card(setId, groupId, 1);
    const normal = await product(c.id, c.number, c.name, 'set_base');
    const stable = await product(c.id, c.number, c.name, 'stamped', ' [Staff]');
    const jumper = await product(c.id, c.number, c.name, 'stamped', ' [League]');
    await ref(c.id, normal.id, NORMAL_USD, 3);
    await ref(c.id, stable.id, 1000, 1);
    await ref(c.id, jumper.id, 100, 1);
    const r = await refreshB3([[stable, 1100], [jumper, 600]]);
    expect({ cases: await casesOf(c.id), stable: await lastUsd(stable), jumper: await lastUsd(jumper), held: r.log.refreshHeld ?? 0 }).toEqual({ cases: 0, stable: 110_000, jumper: 10_000, held: 1 });
    expect(await lastUsd(normal)).toBe(5300);
  });

  it('RH-4 enlace/reparación con promo y deck ya colgados: 0 casos en la normal, cada quien con su veredicto', async () => {
    const { setId, groupId } = await manualSet('release');
    const c = await card(setId, groupId, 1);
    const normal = await product(c.id, c.number, c.name, 'set_base');
    const promo = await product(c.id, c.number, c.name, 'promo', ' (Prerelease)');
    const deck = await product(c.id, c.number, c.name, 'deck_exclusive', ' (Deck Exclusive)');
    await ref(c.id, normal.id, NORMAL_USD, 3);
    await ref(c.id, promo.id, 1000, 1);
    await ref(c.id, deck.id, 100, 1);
    feedOf(groupId, [[normal, NORMAL_USD], [promo, 1100], [deck, 600]]);
    const r = await resolve(setId);
    expect({ cases: await casesOf(c.id), normal: await lastUsd(normal), promo: await lastUsd(promo), deck: await lastUsd(deck), held: r!.held }).toEqual({ cases: 0, normal: 5300, promo: 110_000, deck: 10_000, held: 1 });
  });

  it('RH-4 primer precio de una promo colgada (sin fila propia): se escribe y no abre caso a la normal', async () => {
    const { setId, groupId } = await manualSet('release');
    const c = await card(setId, groupId, 1);
    const normal = await product(c.id, c.number, c.name, 'set_base');
    const promo = await product(c.id, c.number, c.name, 'promo', ' (Prerelease)');
    await ref(c.id, normal.id, NORMAL_USD, 3);
    feedOf(groupId, [[normal, NORMAL_USD], [promo, HIGH_USD]]);
    await resolve(setId);
    expect({ cases: await casesOf(c.id), promo: await lastUsd(promo), normal: await lastUsd(normal) }).toEqual({ cases: 0, promo: 103_050, normal: 5300 });
  });

  it.each(['b3', 'resolver'] as const)('RH-5 salto ×5 de una hermana (%s): retenido, rastro, y escrito pasado el plazo', async (path) => {
    const { setId, groupId } = await manualSet(path === 'b3' ? 'b3' : 'release');
    const c = await card(setId, groupId, 1);
    const normal = await product(c.id, c.number, c.name, 'set_base');
    const sister = await product(c.id, c.number, c.name, path === 'b3' ? 'stamped' : 'promo', path === 'b3' ? ' [Staff]' : ' (Prerelease)');
    await ref(c.id, normal.id, NORMAL_USD, 5);
    await ref(c.id, sister.id, 100, 0);
    const go = async () => {
      if (path === 'b3') await refreshB3([[sister, 500]]);
      else {
        feedOf(groupId, [[normal, NORMAL_USD], [sister, 500]]);
        await resolve(setId);
      }
      return lastUsd(sister);
    };
    expect(await go()).toBe(10_000); // día 1
    expect(await holdsOf(sister)).toBe(1);
    const log = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'pricing.sibling_hold', entityId: sister.id } });
    expect(log).toMatchObject({ entityType: 'CardProduct', actorUserId: null, after: { cardId: c.id, finish: 'holofoil', previousMxnCents: 200_000, candidateMxnCents: 1_000_000 } });
    await h.prisma.priceReference.updateMany({ where: { cardProductId: sister.id }, data: { capturedDate: day(3), evidenceDate: day(3) } });
    expect(await go()).toBe(10_000); // justo en el plazo (PRICE_HOLD_MAX_DAYS = 3): aún retiene
    await h.prisma.priceReference.updateMany({ where: { cardProductId: sister.id }, data: { capturedDate: day(4), evidenceDate: day(4) } });
    expect(await go()).toBe(50_000); // pasado el plazo: se escribe
    expect(await casesOf(c.id)).toBe(0);
  });

  it('RH-5 la edad es la de la última CONFIRMACIÓN (evidenceDate), no la de la captura', async () => {
    const { setId, groupId } = await manualSet('b3');
    const c = await card(setId, groupId, 1);
    const sister = await product(c.id, c.number, c.name, 'stamped', ' [Staff]');
    const normal = await product(c.id, c.number, c.name, 'set_base');
    await ref(c.id, normal.id, NORMAL_USD, 5);
    await h.prisma.priceReference.update({ where: { id: (await ref(c.id, sister.id, 100, 30)).id }, data: { evidenceDate: day(1) } });
    await refreshB3([[sister, 500]]);
    expect(await lastUsd(sister)).toBe(10_000);
  });

  it('S7 con precio igual, la fila de una hermana avanza de fecha en sus tres escritores (barrido, resolver, b3)', async () => {
    const rel = await manualSet('release');
    const c = await card(rel.setId, rel.groupId, 1);
    const normal = await product(c.id, c.number, c.name, 'set_base');
    const promo = await product(c.id, c.number, c.name, 'promo', ' (Prerelease)');
    const fresh = async (p: Prod) => {
      const rows = await h.prisma.priceReference.findMany({ where: { cardProductId: p.id } });
      return Math.max(...rows.map((r) => (r.evidenceDate ?? r.capturedDate).getTime()));
    };
    const today = day(0).getTime();
    await ref(c.id, normal.id, NORMAL_USD, 2);
    await ref(c.id, promo.id, 100, 2);
    feedOf(rel.groupId, [[normal, NORMAL_USD], [promo, 100]]);
    await sweep(rel.setId);
    expect(await fresh(promo)).toBe(today);
    await h.prisma.priceReference.updateMany({ where: { cardProductId: promo.id }, data: { capturedDate: day(2), evidenceDate: day(2) } });
    await resolve(rel.setId);
    expect(await fresh(promo)).toBe(today);
    const b3 = await manualSet('b3');
    const d = await card(b3.setId, b3.groupId, 1);
    const stamped = await product(d.id, d.number, d.name, 'stamped', ' [Staff]');
    await ref(d.id, stamped.id, 100, 2);
    await refreshB3([[stamped, 100]]);
    expect(await fresh(stamped)).toBe(today);
  });

  /** Piezas de venta de un set manual (una por producto), tras el barrido real; devuelve venta (fila publicada) y compra por clave. */
  async function saleAndBuy(entries: { key: string; cardId: string; prod: Prod | null; separate: boolean }[], setId: string) {
    const items: { key: string; id: string }[] = [];
    for (const e of entries) {
      folio += 1;
      const it = await h.prisma.inventoryItem.create({
        data: { folio: `RH-${run}-${folio}`, cardId: e.cardId, productType: 'raw', rawCondition: 'NM', finish: e.prod?.kind === 'variant' ? 'reverse_holo' : 'holofoil', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 1000, firstListedAt: new Date(), ...(e.separate ? { cardProductId: e.prod!.pid } : {}) },
      });
      items.push({ key: e.key, id: it.id });
    }
    await sweep(setId);
    await listing.run('manual_price', items.map((i) => i.id));
    await listing.idle();
    const buy = h.app.get(BuylistService);
    const out: Record<string, string> = {};
    for (const e of entries) {
      const row = await h.prisma.listingPrice.findFirst({ where: { inventoryItemId: items.find((i) => i.key === e.key)!.id } });
      const q: any = await buy.publicQuote(e.cardId, 'raw', 'NM', e.prod?.kind === 'variant' ? 'reverse_holo' : 'holofoil', e.separate ? e.prod!.pid : undefined).catch((x: Error) => ({ priceBasis: x.message, quote: {} }));
      out[e.key] = `venta=${(row as any)?.unitPriceCents ?? 'sin'} compra=${q.quote.quotedPriceCents ?? q.priceBasis}`;
    }
    return out;
  }

  it('RH-6 piezas sello, promo, deck y patrón: venta y compra de SU producto, como en la base', async () => {
    const { setId, groupId } = await manualSet('release');
    const entries: { key: string; cardId: string; prod: Prod | null; separate: boolean }[] = [];
    const prods: [Prod, number][] = [];
    const usd: Record<string, number> = { stamped: 200, promo: 300, deck_exclusive: 400, variant: 500 };
    let n = 0;
    for (const kind of ['stamped', 'promo', 'deck_exclusive', 'variant'] as const) {
      n += 1;
      const c = await card(setId, groupId, n);
      const normal = await product(c.id, c.number, c.name, 'set_base');
      const sister = await product(c.id, c.number, c.name, kind, ` sister ${kind}`);
      prods.push([normal, NORMAL_USD], [sister, usd[kind]]);
      entries.push({ key: kind, cardId: c.id, prod: sister, separate: true });
    }
    feedOf(groupId, prods);
    await sweep(setId); // el barrido real escribe las filas de cada producto
    await age({ setId, groupId, slots: entries.map((e) => ({ cardId: e.cardId }) as Slot) });
    expect(await saleAndBuy(entries, setId)).toEqual(RH6_BASE);
  });

  it('RH-7 carta SIN producto normal: sus hermanas cuentan como hoy (árbitro, mínimo fresco, venta, compra)', async () => {
    const { setId, groupId } = await manualSet('release');
    const c = await card(setId, groupId, 1);
    const promo = await product(c.id, c.number, c.name, 'promo', ' (Prerelease)');
    const d = await card(setId, groupId, 2);
    const stamped = await product(d.id, d.number, d.name, 'stamped', ' [Staff]');
    const e = await card(setId, groupId, 3);
    const deck = await product(e.id, e.number, e.name, 'deck_exclusive', ' (Deck Exclusive)');
    const f = await card(setId, groupId, 4);
    const variant = await product(f.id, f.number, f.name, 'variant', ' (Master Ball Pattern)');
    feedOf(groupId, [[promo, 200], [stamped, 300], [deck, 400], [variant, 500]]);
    await sweep(setId);
    const keys = [c, d, e, f].map((x) => ({ cardId: x.id, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const }));
    const detail = await pricing.arbiterDetailForKeys(keys);
    const min = await pricing.admittedFreshQuotes(keys);
    expect(keys.map((k) => [detail.get(variantKey(k))?.result.robustMarketMxnCents ?? null, min.get(variantKey(k))?.[0]?.priceMxnCents ?? null])).toEqual([
      [400_000, 400_000],
      [600_000, 600_000],
      [800_000, 800_000],
      [null, null], // el patrón nunca votó
    ]);
    const sales = await saleAndBuy([c, d, e, f].map((x, i) => ({ key: String(i), cardId: x.id, prod: null, separate: false })), setId);
    expect(sales).toEqual(RH7_BASE);
  });

  it('RH-11 primer enlace (`onlyUnlinked`) de una carta sin `CardProduct`: la hermana aún sin guardar no toca a la normal', async () => {
    const NOW_USD = 54; // 108000: distinta de la historia (106000) para ver que la normal trae SU cifra de hoy
    const suffix = { variant: ' (Master Ball Pattern)', promo: ' (Prerelease)', deck_exclusive: ' (Deck Exclusive)' } as const;
    const got: Record<string, string> = {};
    const want: Record<string, unknown> = {};
    for (const kind of ['variant', 'promo', 'deck_exclusive'] as const) {
      for (const [mag, usd] of [['x20', NOW_USD * 20], ['entre20', NOW_USD / 20]] as const) {
        for (const order of ['normal_first', 'sister_first'] as const) {
          const { setId, groupId } = await manualSet('release');
          const c = await card(setId, groupId, 1);
          for (const ago of [3, 2, 1]) await ref(c.id, null, NORMAL_USD, ago);
          const normal = { productId: nextPid(), name: c.name, number: `${c.number}/200`, subs: sub(NOW_USD) };
          const sister = { productId: nextPid(), name: `${c.name}${suffix[kind]}`, number: `${c.number}/200`, subs: sub(usd) };
          feed.set(groupId, order === 'normal_first' ? [normal, sister] : [sister, normal]);
          await resolve(setId);
          const key = { cardId: c.id, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const };
          const linked = await h.prisma.cardProduct.findMany({ where: { cardId: c.id }, select: { kind: true } });
          const row = await h.prisma.priceReference.findFirst({ where: { cardId: c.id, cardProduct: { tcgplayerProductId: normal.productId } } });
          const robust = (await pricing.arbiterDetailForKeys([key])).get(variantKey(key))?.result.robustMarketMxnCents ?? null;
          const label = `${kind} ${mag} ${order}`;
          got[label] = `casos=${await casesOf(c.id)} enlazados=${linked.map((l) => l.kind).sort().join('+')} filaNormal=${row?.priceMxnCents ?? 'ninguna'} arbitro=${robust}`;
          want[label] = expect.stringMatching(/^casos=0 .*filaNormal=108000 arbitro=108000$/);
        }
      }
    }
    process.stdout.write(`RH11 ${JSON.stringify(got, null, 1)}\n`);
    expect(got).toEqual(want);
  });

  it('RH-19 reparación con las hermanas primero y tope `maxLinks`: los normales se enlazan primero y antes del tope', async () => {
    const suffix = { variant: ' (Master Ball Pattern)', promo: ' (Prerelease)', deck_exclusive: ' (Deck Exclusive)' } as const;
    const got: Record<string, string> = {};
    const want: Record<string, string> = {};
    for (const kind of ['variant', 'promo', 'deck_exclusive'] as const) {
      for (const maxLinks of [1, 2]) {
        const { setId, groupId } = await manualSet('release');
        const cards = [await card(setId, groupId, 1), await card(setId, groupId, 2)];
        const item = (c: (typeof cards)[number], tail: string) => ({ productId: nextPid(), name: `${c.name}${tail}`, number: `${c.number}/200`, subs: sub(NORMAL_USD) });
        const normals = cards.map((c) => item(c, ''));
        feed.set(groupId, [...cards.map((c) => item(c, suffix[kind])), ...normals]); // las hermanas primero
        await h.app.get(CardProductResolverService).resolveCardProductsForSet(setId, { onlyUnlinked: true, maxLinks });
        const linked = await Promise.all(cards.map((c) => h.prisma.cardProduct.findMany({ where: { cardId: c.id }, select: { kind: true, tcgplayerProductId: true } })));
        const shape = linked
          .map((rows, i) => rows.map((l) => (l.tcgplayerProductId === normals[i].productId ? 'normal' : l.kind)).sort().join('+') || 'nada')
          .sort();
        got[`${kind} maxLinks=${maxLinks}`] = shape.join(' | ');
        want[`${kind} maxLinks=${maxLinks}`] = maxLinks === 1 ? 'nada | normal' : 'normal | normal';
      }
    }
    process.stdout.write(`RH19 ${JSON.stringify(got)}\n`);
    expect(got).toEqual(want);
  });

  // ───────────────────────────── abasto y estimado PSA ─────────────────────────────

  it('RH-10 el «salto de mercado» del abasto ignora la hermana (y la cuenta en una carta sin producto normal)', async () => {
    const { setId, groupId } = await manualSet('release');
    const c = await card(setId, groupId, 1);
    const normal = await product(c.id, c.number, c.name, 'set_base');
    const sister = await product(c.id, c.number, c.name, 'stamped', ' [Staff]');
    const only = await card(setId, groupId, 2);
    const lone = await product(only.id, only.number, only.name, 'promo', ' (Prerelease)');
    await ref(c.id, normal.id, NORMAL_USD, 3);
    for (const [cardId, p] of [[c.id, sister], [only.id, lone]] as const) {
      await ref(cardId, p.id, 3.65, 2);
      await ref(cardId, p.id, HIGH_USD, 1);
    }
    const jumps = await (h.app.get(SupplySuggestService) as any).marketJumps([{ cardId: c.id, finish: 'holofoil' }, { cardId: only.id, finish: 'holofoil' }], new Date());
    expect([...jumps]).toEqual([`${only.id}|holofoil`]);
  });

  it('RH-10 la referencia raw vigente del estimado PSA ignora la hermana (y la cuenta sin producto normal)', async () => {
    const { setId, groupId } = await manualSet('release');
    const c = await card(setId, groupId, 1);
    await product(c.id, c.number, c.name, 'set_base');
    const only = await card(setId, groupId, 2);
    const withNormal = await card(setId, groupId, 3);
    const normal = await product(withNormal.id, withNormal.number, withNormal.name, 'set_base');
    for (const x of [c, only]) await ref(x.id, (await product(x.id, x.number, x.name, 'stamped', ' [Staff]')).id, HIGH_USD, 0);
    await ref(withNormal.id, normal.id, NORMAL_USD, 0);
    const keys: Set<string> = await (ingest as any).rawFinishKeysFor([c.id, only.id, withNormal.id], day(7));
    expect([...keys].sort()).toEqual([`${only.id}|holofoil`, `${withNormal.id}|holofoil`].sort());
  });
});
