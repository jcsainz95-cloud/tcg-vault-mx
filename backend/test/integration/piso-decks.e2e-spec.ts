/**
 * piso-decks.e2e-spec.ts — §PISO-DECKS (API_CONTRACT_PISO_DECKS §7, PD-1…PD-9) contra la app REAL y Postgres real.
 * Mundo propio (set, cartas, piezas y decks de la corrida). La curva se baja (piso general ≈ MX$6 visibles) para que el piso de decks
 * (MX$20) sea el que manda; se restaura al terminar junto con el dial, la pertenencia y los decks.
 */
import { Prisma } from '@prisma/client';
import { createWshWorld, WshPerson, WshWorld } from './helpers/wishlist-db';
import { computeCartBreakdown, computeDirectShipBreakdown } from '../../src/common/money';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { DecksFloorService } from '../../src/modules/pricing/decks-floor.service';
import { DecksFloorSyncService } from '../../src/modules/decks-meta/decks-floor-sync.service';
import { DecksMetaService } from '../../src/modules/decks-meta/decks-meta.service';
import { DecksMetaRefreshService } from '../../src/modules/decks-meta/decks-meta-refresh.service';
import { SchedulerService } from '../../src/jobs/scheduler.service';

let w: WshWorld;
let lp: ListingPriceService;
let floor: DecksFloorService;
let sync: DecksFloorSyncService;
let buyer: WshPerson;

/** El valor DE FÁBRICA (dueño 2026-12-28): `beforeAll` borra la clave, así que la suite arranca con él. */
const F = 2000;
const MARKET = 200;
const DIALS = { iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300, cost_floor_mode: 'shadow' };
const SHIPPING_ADDRESS = {
  line1: 'Av. Reforma 100',
  neighborhood: 'Juárez',
  city: 'Ciudad de México',
  state: 'CDMX',
  postalCode: '06600',
  country: 'MX',
  phone: '5512345678',
  recipientFirstName: 'Juan',
  recipientLastName: 'Pérez López',
};

type CardKey = 'poke' | 'otherPrint' | 'trainer' | 'trainerAlt' | 'basicEnergy' | 'special' | 'specialAlt' | 'draft' | 'paused' | 'outside' | 'rich';
const card = {} as Record<CardKey, { id: string; name: string }>;
const piece = {} as Record<CardKey, string>;
const deckIds: string[] = [];
let deckSlug: string;
let deckId: string;
let cardNo = 0;
const before = new Map<string, Prisma.JsonValue | undefined>();
const unpublishedForTest: string[] = [];

async function mkCard(name: string, supertype: string, subtypes: string[], market = MARKET) {
  const c = await w.card({ finishes: ['normal'] });
  cardNo += 1;
  await w.h.prisma.card.update({ where: { id: c.id }, data: { name, supertype, subtypes, number: `${cardNo}` } });
  await w.market(c.id, 'normal', market);
  return { id: c.id, name };
}

async function mkDeck(slug: string, cardIds: string[], data: { published?: boolean; pausedByOperator?: boolean } = {}) {
  const deck = await w.h.prisma.metaDeck.create({ data: { slug, name: slug, published: true, rank: 1, ...data } });
  const list = await w.h.prisma.metaDeckList.create({
    data: {
      deckId: deck.id,
      formatLabel: 'Standard',
      activeMarksSnapshot: [],
      cards: { create: cardIds.map((id, i) => ({ rawName: `l${i}`, rawSetCode: 'PDK', rawNumber: `${i}`, quantity: 1, group: 'trainer', matchStatus: 'matched', matchedCardId: id })) },
    },
  });
  await w.h.prisma.metaDeck.update({ where: { id: deck.id }, data: { currentListId: list.id } });
  deckIds.push(deck.id);
  return deck.id;
}

const membership = async () =>
  (await w.h.prisma.configSetting.findUnique({ where: { key: 'decks_floor_membership' } }))?.valueJson as { cardIds: string[]; deckCount: number; lastGoodAt: string } | undefined;
const row = (id: string) => w.h.prisma.listingPrice.findUnique({ where: { inventoryItemId: id } });
const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, json?: unknown) => w.h.api(method, url, { ...(token ? { token } : {}), ...(json !== undefined ? { json } : {}) });
const putFloor = (floorCents: unknown, token = w.adminToken) => api('PUT', '/admin/pricing/decks-floor', token, { floorCents });
/** Escritura directa del dial (sin recálculo): deja las filas como estaban (la «fila vieja» de §8). */
async function rawDial(v: number) {
  await w.setDial('decks_floor_cents', v);
  floor.invalidate();
}
const ids = (...k: CardKey[]) => k.map((x) => piece[x]);
const all = () => Object.values(piece);
/** El dial de nombre por SU puerta (súper-admin): cambiarlo acepta lo retenido (§4 «Desplome»). */
async function setEquiv(v: boolean) {
  expect((await api('PUT', '/admin/settings', w.adminToken, { decksNameEquivEnabled: v })).status).toBe(200);
}
async function settle() {
  await lp.idle();
}
async function recompute() {
  await settle();
  await lp.run('dial_change', all());
}
async function noRows() {
  await settle();
  await w.h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: all() } } });
}
const shownListing = async (id: string) => (await api('GET', `/catalog/listings/${id}`)).body.displayPriceCents as number | undefined;

beforeAll(async () => {
  w = await createWshWorld();
  lp = w.h.app.get(ListingPriceService);
  floor = w.h.app.get(DecksFloorService);
  sync = w.h.app.get(DecksFloorSyncService);
  for (const key of ['pricing_curve', 'decks_floor_cents', 'decks_floor_membership', 'decks_name_equiv_enabled', 'decks_meta_autofetch', 'price_evidence_mode', ...Object.keys(DIALS)]) {
    before.set(key, (await w.h.prisma.configSetting.findUnique({ where: { key } }))?.valueJson);
  }
  for (const [k, v] of Object.entries(DIALS)) await w.setDial(k, v);
  await w.h.prisma.configSetting.deleteMany({ where: { key: { in: ['decks_floor_cents', 'decks_floor_membership', 'decks_name_equiv_enabled'] } } });
  const curve = (await api('GET', '/admin/pricing/curve', w.adminToken)).body;
  curve.sale.floorCents = 500;
  curve.buy.binCents = 100;
  await w.setDial('pricing_curve', curve);
  // Los decks de otras suites o del seed no cuentan aquí (se restauran al final).
  const others = await w.h.prisma.metaDeck.findMany({ where: { published: true }, select: { id: true } });
  unpublishedForTest.push(...others.map((d) => d.id));
  await w.h.prisma.metaDeck.updateMany({ where: { id: { in: unpublishedForTest } }, data: { published: false } });

  const n = w.run;
  card.poke = await mkCard(`Pikachu PD ${n}`, 'Pokémon', ['Basic']);
  card.otherPrint = await mkCard(`Pikachu PD ${n}`, 'Pokémon', ['Basic']);
  card.trainer = await mkCard(`Orden del Jefe PD ${n}`, 'Trainer', ['Supporter']);
  card.trainerAlt = await mkCard(`Orden del Jefe PD ${n}`, 'Trainer', ['Supporter']);
  card.basicEnergy = await mkCard(`Fire Energy PD ${n}`, 'Energy', ['Basic']);
  card.special = await mkCard(`Jet Energy PD ${n}`, 'Energy', ['Special']);
  card.specialAlt = await mkCard(`Jet Energy PD ${n}`, 'Energy', ['Special']);
  card.draft = await mkCard(`Borrador PD ${n}`, 'Pokémon', ['Basic']);
  card.paused = await mkCard(`Pausado PD ${n}`, 'Pokémon', ['Basic']);
  card.outside = await mkCard(`Fuera PD ${n}`, 'Pokémon', ['Basic']);
  card.rich = await mkCard(`Cara PD ${n}`, 'Pokémon', ['Basic'], 100_000);
  for (const k of Object.keys(card) as CardKey[]) piece[k] = await w.piece(card[k].id, { listCents: null });

  deckSlug = `pd-${n}`;
  deckId = await mkDeck(deckSlug, [card.poke.id, card.trainer.id, card.basicEnergy.id, card.special.id, card.rich.id]);
  await mkDeck(`pd-draft-${n}`, [card.draft.id], { published: false });
  await mkDeck(`pd-paused-${n}`, [card.paused.id], { pausedByOperator: true });
  buyer = await w.customer();
  floor.invalidate();
  await lp.formulaTick();
  lp.resetFormulaStaleCache();
  await settle();
});

afterAll(async () => {
  if (!w) return;
  await settle();
  await w.h.prisma.metaDeckCard.deleteMany({ where: { list: { deckId: { in: deckIds } } } });
  await w.h.prisma.metaDeck.updateMany({ where: { id: { in: deckIds } }, data: { currentListId: null, published: false } });
  await w.h.prisma.metaDeckList.updateMany({ where: { deckId: { in: deckIds } }, data: { supersededById: null } });
  await w.h.prisma.metaDeckList.deleteMany({ where: { deckId: { in: deckIds } } });
  await w.h.prisma.metaDeck.deleteMany({ where: { id: { in: deckIds } } });
  await w.h.prisma.metaDeck.updateMany({ where: { id: { in: unpublishedForTest } }, data: { published: true } });
  for (const [key, v] of before) {
    if (v === undefined) await w.h.prisma.configSetting.deleteMany({ where: { key } });
    else await w.setDial(key, v);
  }
  floor.invalidate();
  await w.close();
});

describe('§PISO-DECKS', () => {
  it('control: sin pertenencia, las cartas baratas se venden al piso general (bajo MX$20)', async () => {
    expect(lp).toBeDefined();
    await recompute();
    expect((await row(piece.poke))!.unitPriceCents).toBeLessThan(F);
    expect(await lp.isFormulaStale()).toBe(false);
  });

  it('PD-4: pertenencia — publicado y no pausado; equivalentes de entrenador y energía especial; ni otra impresión ni energía básica', async () => {
    await sync.sync();
    const m = (await membership())!;
    const has = (k: CardKey) => m.cardIds.includes(card[k].id);
    expect((['poke', 'trainer', 'trainerAlt', 'special', 'specialAlt', 'rich'] as CardKey[]).filter((k) => !has(k))).toEqual([]);
    expect((['otherPrint', 'basicEnergy', 'draft', 'paused', 'outside'] as CardKey[]).filter(has)).toEqual([]);
    expect(m.deckCount).toBe(1);
    expect(m.cardIds).toEqual([...m.cardIds].sort());
  });

  it('PD-4: con `decks_name_equiv_enabled` apagado no entran los equivalentes', async () => {
    await setEquiv(false);
    await sync.sync();
    const m = (await membership())!;
    expect(m.cardIds).toContain(card.trainer.id);
    expect(m.cardIds).not.toContain(card.trainerAlt.id);
    expect(m.cardIds).not.toContain(card.specialAlt.id);
    await setEquiv(true);
    await sync.sync();
    expect((await membership())!.cardIds).toContain(card.trainerAlt.id);
    await recompute();
  });

  it('PD-1: ficha, búsqueda, carta, página y listado de decks dan 2000, con fila y sin fila', async () => {
    for (const withRow of [true, false]) {
      if (withRow) await recompute();
      else await noRows();
      expect(await shownListing(piece.poke)).toBe(F);
      if (!withRow) await noRows();
      const search = await api('GET', `/catalog/cards?q=${encodeURIComponent(card.trainer.name)}&pageSize=20`);
      const groups = (search.body.data as { card: { id: string }; displayPriceCents: number }[]).filter((g) => [card.trainer.id, card.trainerAlt.id].includes(g.card.id));
      expect(groups.map((g) => g.displayPriceCents)).toEqual([F, F]);
      // El filtro por precio va sobre el `P` exhibido: ya con piso.
      if (!withRow) await noRows();
      const ranged = await api('GET', `/catalog/cards?q=${encodeURIComponent(card.trainer.name)}&minPriceCents=${F}&maxPriceCents=${F}`);
      expect(ranged.body.total).toBe(2);
      if (!withRow) await noRows();
      const detail = await api('GET', `/catalog/cards/${card.poke.id}`);
      expect((detail.body.listings as { displayPriceCents: number }[]).map((l) => l.displayPriceCents)).toEqual([F]);
      if (!withRow) await noRows();
      const page = await api('GET', `/decks-meta/${deckSlug}`);
      const lines = Object.values(page.body.groups as Record<string, { card: { cardId: string } | null; unitPriceMxnCents: number | null }[]>).flat();
      expect(lines.find((l) => l.card?.cardId === card.poke.id)!.unitPriceMxnCents).toBe(F);
      const rich = lines.find((l) => l.card?.cardId === card.rich.id)!.unitPriceMxnCents!;
      if (!withRow) await noRows();
      const list = await api('GET', '/decks-meta');
      const decks = (list.body.data ?? list.body.decks ?? list.body) as { slug: string; fromPriceMxnCents?: number }[];
      // Deck: poke + entrenador + energía especial al piso + la carta cara; la energía básica no suma al piso (cuesta menos).
      const basic = lines.find((l) => l.card?.cardId === card.basicEnergy.id)!.unitPriceMxnCents ?? 0;
      expect(basic).toBeLessThan(F);
      expect(decks.find((d) => d.slug === deckSlug)!.fromPriceMxnCents).toBe(3 * F + rich + basic);
    }
  });

  it('PD-1: cotización y sesión, con cuenta e invitado, cobran 2000 (con fila y sin fila)', async () => {
    for (const withRow of [true, false]) {
      if (withRow) await recompute();
      else await noRows();
      const cart = ids('poke', 'trainer');
      const q = await api('POST', '/checkout/quote', buyer.token, { inventoryItemIds: cart });
      expect([q.status, (q.body.items as { unitPriceCents: number }[]).map((i) => i.unitPriceCents)]).toEqual([200, [F, F]]);
      if (!withRow) await noRows();
      const gq = await api('POST', '/checkout/guest/quote', undefined, { inventoryItemIds: cart });
      expect([gq.status, (gq.body.items as { unitPriceCents: number }[]).map((i) => i.unitPriceCents)]).toEqual([200, [F, F]]);
    }
    await noRows();
    // Las sesiones APARTAN la pieza: se usan piezas propias de esta prueba.
    const forAccount = await w.piece(card.poke.id, { listCents: null });
    const forGuest = await w.piece(card.trainer.id, { listCents: null });
    const s = await api('POST', '/checkout/session', buyer.token, { inventoryItemIds: [forAccount] });
    expect([s.status, s.body.breakdown.subtotalCents]).toEqual([201, F]);
    await recompute();
    const gs = await api('POST', '/checkout/guest/session', undefined, {
      inventoryItemIds: [forGuest],
      email: `pd-${w.run}@example.com`,
      shippingAddress: SHIPPING_ADDRESS,
      acceptedTerms: true,
    });
    expect([gs.status, gs.body.breakdown.subtotalCents]).toEqual([201, F]);
    const items = await w.h.prisma.orderItem.findMany({ where: { inventoryItemId: { in: [forAccount, forGuest] } } });
    expect(items.map((i) => [i.unitPriceCents, i.priceBasis])).toEqual([
      [F, 'floor'],
      [F, 'floor'],
    ]);
  });

  it('PD-1/§8: una fila VIEJA (calculada sin piso) se exhibe y se cobra a 2000 sin esperar la corrida', async () => {
    await rawDial(0);
    await recompute();
    const stale = (await row(piece.special))!.unitPriceCents!;
    expect(stale).toBeLessThan(F);
    await rawDial(F);
    expect(await shownListing(piece.special)).toBe(F);
    const q = await api('POST', '/checkout/quote', buyer.token, { inventoryItemIds: ids('special') });
    expect(q.body.items[0].unitPriceCents).toBe(F);
    const sold = await w.piece(card.special.id, { listCents: null });
    await rawDial(0);
    await lp.run('dial_change', [sold]);
    await rawDial(F);
    const gs = await api('POST', '/checkout/guest/session', undefined, {
      inventoryItemIds: [sold],
      email: `pd2-${w.run}@example.com`,
      shippingAddress: SHIPPING_ADDRESS,
      acceptedTerms: true,
    });
    expect([gs.status, gs.body.breakdown.subtotalCents]).toEqual([201, F]);
    expect((await row(piece.special))!.unitPriceCents).toBe(stale); // nadie reescribió la fila: manda la lectura
    await recompute();
  });

  it('PD-2: con P ≥ 2000 no cambia monto, base ni mercado; fuera de decks, igual que antes', async () => {
    const read = async () => {
      await recompute();
      return Promise.all(
        ids('rich', 'outside', 'otherPrint').map(async (id) => {
          const r = (await row(id))!;
          return [r.unitPriceCents, r.listPriceCents, r.fixedDisplayCents, r.priceBasis, r.marketMxnCents, r.referenceMxnCents];
        }),
      );
    };
    await rawDial(0);
    const off = await read();
    await rawDial(F);
    const on = await read();
    expect(on).toEqual(off);
    expect(on[0][0]).toBeGreaterThan(F);
    expect(on[1][0]).toBeLessThan(F);
  });

  it.each([
    ['iva_pct', 8],
    ['iva_transfer_pct', 50],
    ['stripe_fee_pct', 0.08],
  ])('PD-3: al cambiar %s sigue 2000 y subtotal, IVA y total cuadran al centavo', async (dial, value) => {
    const original = DIALS[dial as keyof typeof DIALS];
    await w.setDial(dial as string, value);
    try {
      await recompute();
      lp.resetFormulaStaleCache();
      const ivaPct = dial === 'iva_pct' ? (value as number) : 16;
      const cart = ids('poke', 'trainer', 'specialAlt');
      expect(await shownListing(piece.poke)).toBe(F);
      const gq = await api('POST', '/checkout/guest/quote', undefined, { inventoryItemIds: cart });
      const b = gq.body.breakdown;
      expect(b.subtotalCents).toBe(3 * F);
      expect(b).toEqual(computeDirectShipBreakdown(3 * F, b.shippingFeeCents, ivaPct));
      expect(b.totalCents).toBe(b.subtotalCents + b.shippingFeeCents);
      expect(b.ivaCents).toBe(b.totalCents - Math.round((b.totalCents * 100) / (100 + ivaPct)));
      const buyer2 = await w.customer();
      const free = await w.piece(card.poke.id, { listCents: null });
      const s = await api('POST', '/checkout/session', buyer2.token, { inventoryItemIds: [free] });
      expect(s.status).toBe(201);
      expect(s.body.breakdown).toEqual(computeCartBreakdown(F, ivaPct));
      const order = await w.h.prisma.order.findUniqueOrThrow({ where: { id: s.body.orderId }, include: { items: true } });
      expect([order.subtotalCents, order.totalCents, order.ivaCents, order.items[0].unitPriceCents]).toEqual([F, F, computeCartBreakdown(F, ivaPct).ivaCents, F]);
    } finally {
      await w.setDial(dial as string, original);
      lp.resetFormulaStaleCache();
    }
  });

  it('PD-7: precio a mano y override de variante bajo 2000 se respetan; gradeada y sellado igual; buylist idéntica', async () => {
    const manual = await w.piece(card.poke.id, { listCents: 500 });
    const graded = await w.piece(card.poke.id, { listCents: null, productType: 'graded', rawCondition: null, gradingCompany: 'PSA', gradeValue: '9', certNumber: `PD-${w.run}` });
    const sealed = await w.piece(card.poke.id, { listCents: 900, productType: 'sealed', rawCondition: null, sealedCondition: 'mint' });
    await w.h.prisma.priceReference.create({
      data: { cardId: card.poke.id, productType: 'graded', gradeKey: 'graded:PSA:9', finish: 'normal', source: 'manual', isManualOverride: true, priceMxnCents: 300, capturedDate: new Date(new Date().toISOString().slice(0, 10)) },
    });
    await w.h.prisma.variantPriceOverride.create({ data: { cardId: card.trainer.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', sellOverrideCents: 700 } });
    const buyQuote = () => api('POST', '/buylist/quote', undefined, { cardId: card.poke.id, productType: 'raw', finish: 'normal' });
    const read = async () => {
      await lp.run('dial_change', [manual, graded, sealed, piece.trainer]);
      const out: (number | null | undefined)[] = [];
      for (const id of [manual, graded, sealed, piece.trainer]) out.push((await row(id))!.unitPriceCents);
      const q = await buyQuote();
      return { out, buy: [q.status, q.body] };
    };
    try {
      await rawDial(0);
      const off = await read();
      await rawDial(F);
      const on = await read();
      expect(on).toEqual(off);
      expect(on.out.every((p) => p != null && p < F)).toBe(true);
      expect(on.buy[0]).toBe(200);
    } finally {
      await w.h.prisma.variantPriceOverride.deleteMany({ where: { cardId: card.trainer.id } });
      await w.h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: [manual, graded, sealed] } } });
      await w.h.prisma.inventoryItem.updateMany({ where: { id: { in: [manual, graded, sealed] } }, data: { status: 'withdrawn' } });
    }
  });

  it('PD-8: freno de costo — mínimo mayor que F gana, menor da F, frenada sigue oculta', async () => {
    const mk = async () => {
      const c = await mkCard(`Costo PD ${w.run} ${cardNo}`, 'Pokémon', ['Basic']);
      const p = await w.piece(c.id, { listCents: null, acquisitionCostCents: 15_000 });
      return { c, p, key: encodeURIComponent(costSkuKeyOf({ cardId: c.id, finish: 'normal', language: 'en', cardProductId: null })) };
    };
    const hi = await mk();
    const lo = await mk();
    const stuck = await mk();
    await mkDeck(`pd-costo-${w.run}`, [hi.c.id, lo.c.id, stuck.c.id]);
    await sync.sync();
    // El mínimo que se puede liberar es MX$25 (> MX$20): «mínimo menor que F» se mide con el dial en MX$50.
    const G = 5000;
    await rawDial(G);
    await w.setDial('cost_floor_mode', 'on');
    try {
      await settle();
      await lp.run('cost_change', [hi.p, lo.p, stuck.p]);
      for (const x of [hi, lo, stuck]) expect((await api('GET', `/catalog/listings/${x.p}`)).status).not.toBe(200);
      const release = (key: string, priceCents: number) =>
        api('POST', `/admin/cost-floor/skus/${key}/release`, w.adminToken, { priceCents, confirmLoss: true, idempotencyKey: `pd-${w.run}-${priceCents}` });
      expect((await release(hi.key, 9000)).status).toBe(200);
      expect((await release(lo.key, 2500)).status).toBe(200);
      for (const withRow of [true, false]) {
        await settle();
        if (withRow) await lp.run('cost_change', [hi.p, lo.p, stuck.p]);
        else await w.h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: [hi.p, lo.p, stuck.p] } } });
        expect(await shownListing(hi.p)).toBe(9000);
        expect(await shownListing(lo.p)).toBe(G);
        expect((await api('GET', `/catalog/listings/${stuck.p}`)).status).not.toBe(200);
      }
    } finally {
      await w.setDial('cost_floor_mode', 'shadow');
      await rawDial(F);
      await settle();
    }
  });

  it('PD-5: entra por cambio de lista ⇒ sube solo; sale ⇒ vuelve al general; el segundo sync no escribe ni encola', async () => {
    await sync.sync();
    await recompute();
    const general = (await row(piece.outside))!.unitPriceCents!;
    expect(general).toBeLessThan(F);
    const enqueue = jest.spyOn(lp, 'enqueue');
    const swap = async (from: string, to: string) => {
      const d = await w.h.prisma.metaDeck.findUniqueOrThrow({ where: { id: deckId } });
      await w.h.prisma.metaDeckCard.updateMany({ where: { listId: d.currentListId!, matchedCardId: from }, data: { matchedCardId: to } });
    };
    try {
      await swap(card.poke.id, card.outside.id);
      enqueue.mockClear();
      const r = await sync.sync();
      expect(r.changedCardIds.sort()).toEqual([card.outside.id, card.poke.id].sort());
      const scoped = enqueue.mock.calls.filter((c) => c[0] === 'dial_change').map((c) => c[1]!);
      expect(scoped).toHaveLength(1);
      expect(scoped[0]).toEqual(expect.arrayContaining([piece.outside, piece.poke]));
      expect(scoped[0]).not.toContain(piece.trainer);
      await settle();
      expect((await row(piece.outside))!.unitPriceCents).toBe(F);
      expect((await row(piece.poke))!.unitPriceCents).toBe(general); // salió: precio general en esa corrida
      const stamp = (await w.h.prisma.configSetting.findUniqueOrThrow({ where: { key: 'decks_floor_membership' } })).updatedAt;
      enqueue.mockClear();
      const second = await sync.sync();
      expect(second).toEqual({ status: 'unchanged', changedCardIds: [] });
      expect(enqueue).not.toHaveBeenCalled();
      expect((await w.h.prisma.configSetting.findUniqueOrThrow({ where: { key: 'decks_floor_membership' } })).updatedAt).toEqual(stamp);
    } finally {
      enqueue.mockRestore();
      await swap(card.outside.id, card.poke.id);
      await sync.sync();
      await settle();
    }
  });

  it('PD-5: disparos — edición en admin (auditada), refresco aplicado, dial de nombre y el job del planificador', async () => {
    // Un deck de UNA carta: pausarlo saca esa carta. Pausar el grande sería un desplome y se retiene (PD-13).
    const small = await mkDeck(`pd-small-${w.run}`, [card.outside.id]);
    await sync.sync();
    expect((await membership())!.cardIds).toContain(card.outside.id);
    const off = await api('PUT', `/admin/decks-meta/${small}`, w.operatorToken, { pausedByOperator: true });
    expect(off.status).toBe(200);
    expect((await w.h.prisma.auditLog.count({ where: { action: 'decks_meta.deck.update', entityId: small } }))).toBeGreaterThan(0);
    await sync.sync();
    await settle();
    expect((await membership())!.cardIds).not.toContain(card.outside.id);
    await api('PUT', `/admin/decks-meta/${small}`, w.operatorToken, { pausedByOperator: false });
    await sync.sync();
    expect((await membership())!.cardIds).toContain(card.outside.id);
    await api('PUT', `/admin/decks-meta/${small}`, w.operatorToken, { pausedByOperator: true });
    await sync.sync();
    await settle();

    const spy = jest.spyOn(sync, 'sync');
    const refresh = w.h.app.get(DecksMetaRefreshService);
    const pipeline = jest.spyOn(refresh as unknown as { pipeline: () => Promise<unknown> }, 'pipeline').mockResolvedValue({ applied: true });
    try {
      await w.setDial('decks_meta_autofetch', 'on');
      await refresh.run({});
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockClear();
      await (w.h.app.get(SchedulerService) as SchedulerService).process({ name: 'decks-floor-sync' });
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockClear();
      const res = await api('PUT', '/admin/settings', w.adminToken, { decksNameEquivEnabled: false });
      expect(res.status).toBe(200);
      expect(spy).toHaveBeenCalled();
      await api('PUT', '/admin/settings', w.adminToken, { decksNameEquivEnabled: true });
    } finally {
      pipeline.mockRestore();
      spy.mockRestore();
      await w.h.prisma.configSetting.deleteMany({ where: { key: 'decks_meta_autofetch' } });
      await sync.sync();
      await settle();
    }
  });

  it('PD-5: editar un deck dispara el sync por sí solo (sin `sync()` a mano)', async () => {
    const edited = await mkDeck(`pd-edit-${w.run}`, [card.outside.id]);
    await sync.sync();
    expect((await membership())!.cardIds).toContain(card.outside.id);
    try {
      expect((await api('PUT', `/admin/decks-meta/${edited}`, w.operatorToken, { pausedByOperator: true })).status).toBe(200);
      expect((await membership())!.cardIds).not.toContain(card.outside.id);
    } finally {
      await w.h.prisma.metaDeck.update({ where: { id: edited }, data: { pausedByOperator: true } });
      await sync.sync();
      await settle();
    }
  });

  it('PD-5: dar de alta un deck (`POST`) dispara el sync por sí solo', async () => {
    // La lista pegada identifica por código de set de 2–4 LETRAS: set propio.
    const set = await w.h.prisma.cardSet.create({ data: { externalId: `pd-new-${w.run}`, name: `Set alta ${w.run}`, ptcgoCode: 'PDQZ' } });
    const fresh = await w.h.prisma.card.create({
      data: { externalId: `pd-new-${w.run}-1`, setId: set.id, name: `Alta PD ${w.run}`, number: '001', rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] },
    });
    await sync.sync();
    expect((await membership())!.cardIds).not.toContain(fresh.id);
    let created: string | undefined;
    try {
      const res = await api('POST', '/admin/decks-meta', w.operatorToken, {
        slug: `pd-new-${w.run}`,
        name: `pd-new-${w.run}`,
        listText: '1 Alta PDQZ 001',
        published: true,
      });
      expect(res.status).toBe(201);
      created = res.body.id;
      expect((await membership())!.cardIds).toContain(fresh.id);
    } finally {
      if (created) {
        deckIds.push(created);
        await w.h.prisma.metaDeck.update({ where: { id: created }, data: { published: false } });
        await w.h.prisma.metaDeckCard.deleteMany({ where: { list: { deckId: created } } });
      }
      await w.h.prisma.card.delete({ where: { id: fresh.id } });
      await w.h.prisma.cardSet.delete({ where: { id: set.id } });
      await sync.sync();
      await settle();
    }
  });

  it('PD-6: fusible — una excepción conserva la pertenencia y a los 28 días y un instante se vacía; 0 decks retiene sin caducar', async () => {
    await sync.sync();
    const good = (await membership())!;
    const at = (ms: number) => new Date(Date.parse(good.lastGoodAt) + ms);
    const DAYS28 = 28 * 24 * 3_600_000;
    const published = await w.h.prisma.metaDeck.findMany({ where: { id: { in: deckIds }, published: true }, select: { id: true } });
    const boom = jest.spyOn(w.h.app.get(DecksMetaService), 'equivalentsOf').mockRejectedValue(new Error('catálogo caído'));
    try {
      expect(await sync.sync(at(1000))).toEqual({ status: 'failed', changedCardIds: [] });
      expect((await sync.sync(at(DAYS28))).status).toBe('failed');
      expect(await membership()).toEqual(good);
      const gone = await sync.sync(at(DAYS28 + 1));
      expect(gone.status).toBe('expired');
      expect(gone.changedCardIds).toEqual(good.cardIds);
      expect(await membership()).toEqual({ cardIds: [], deckCount: 0, lastGoodAt: good.lastGoodAt });
      await settle();
      expect((await row(piece.poke))!.unitPriceCents).toBeLessThan(F);
      expect(await sync.sync(at(DAYS28 + 2))).toEqual({ status: 'failed', changedCardIds: [] }); // ya vacía: no vuelve a escribir

      // 0 decks ya no es fusible: es desplome (se retiene sin caducar).
      boom.mockRestore();
      await sync.sync(at(DAYS28 + 3));
      expect((await membership())!.cardIds).toEqual(good.cardIds);
      await w.h.prisma.metaDeck.updateMany({ where: { id: { in: published.map((d) => d.id) } }, data: { published: false } });
      await sync.sync(at(2 * DAYS28));
      expect((await membership())!.cardIds).toEqual(good.cardIds);
      floor.invalidate();
      expect(await shownListing(piece.poke)).toBe(F);
    } finally {
      boom.mockRestore();
      await w.h.prisma.metaDeck.updateMany({ where: { id: { in: published.map((d) => d.id) } }, data: { published: true } });
      await sync.sync();
      await settle();
    }
  });

  it('PD-9: GET — forma exacta y montos del servidor', async () => {
    const r = await api('GET', '/admin/pricing/decks-floor', w.adminToken);
    const m = (await membership())!;
    // Piso general guardado = 500 de lista ⇒ P con IVA y comisión, en servidor.
    await rawDial(0);
    await recompute();
    const general = (await row(piece.outside))!.unitPriceCents;
    await rawDial(F);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ floorCents: F, generalFloorShownCents: general, cardCount: m.cardIds.length, deckCount: m.deckCount, lastGoodAt: m.lastGoodAt });
  });

  it('PD-9: 0 apaga y las filas bajan solas; bitácora con antes y después; mismo valor no escribe', async () => {
    await recompute();
    expect((await row(piece.poke))!.unitPriceCents).toBe(F);
    const count = () => w.h.prisma.auditLog.count({ where: { action: 'pricing.decks_floor.update' } });
    const n0 = await count();
    try {
      const off = await putFloor(0);
      expect([off.status, off.body.floorCents]).toEqual([200, 0]);
      await settle();
      expect((await row(piece.poke))!.unitPriceCents).toBeLessThan(F);
      expect(await count()).toBe(n0 + 1);
      const audit = (await w.h.prisma.auditLog.findFirst({ where: { action: 'pricing.decks_floor.update' }, orderBy: { createdAt: 'desc' } }))!;
      expect([audit.before, audit.after]).toEqual([{ floorCents: F }, { floorCents: 0 }]);
      const stamp = (await w.h.prisma.configSetting.findUniqueOrThrow({ where: { key: 'decks_floor_cents' } })).updatedAt;
      expect((await putFloor(0)).status).toBe(200);
      expect((await w.h.prisma.configSetting.findUniqueOrThrow({ where: { key: 'decks_floor_cents' } })).updatedAt).toEqual(stamp);
      expect(await count()).toBe(n0 + 1);
      expect((await putFloor(5000)).body.floorCents).toBe(5000);
      await settle();
      expect((await row(piece.poke))!.unitPriceCents).toBe(5000);
      for (const v of [100, 20000]) expect((await putFloor(v)).status).toBe(200);
    } finally {
      await putFloor(F);
      await settle();
    }
  });

  it('PD-9: nace en 2000 sin clave guardada y el dueño lo mueve: lo exhibido y lo cobrado siguen al dial (2500, luego 1800)', async () => {
    await w.h.prisma.configSetting.deleteMany({ where: { key: 'decks_floor_cents' } });
    floor.invalidate();
    const seen = async (expected: number) => {
      await settle();
      expect((await api('GET', '/admin/pricing/decks-floor', w.adminToken)).body.floorCents).toBe(expected);
      expect(await shownListing(piece.poke)).toBe(expected);
      const client = await w.customer();
      const free = await w.piece(card.poke.id, { listCents: null });
      const q = await api('POST', '/checkout/quote', client.token, { inventoryItemIds: [free] });
      expect([q.status, q.body.items[0].unitPriceCents]).toEqual([200, expected]);
      const s = await api('POST', '/checkout/session', client.token, { inventoryItemIds: [free] });
      expect([s.status, s.body.breakdown.subtotalCents]).toEqual([201, expected]);
      expect((await w.h.prisma.orderItem.findFirstOrThrow({ where: { inventoryItemId: free } })).unitPriceCents).toBe(expected);
    };
    try {
      await recompute();
      await seen(2000);
      for (const v of [2500, 1800]) {
        expect((await putFloor(v)).status).toBe(200);
        await seen(v);
      }
    } finally {
      await putFloor(F);
      await settle();
    }
  });

  it('PD-9: valores inválidos 422; solo super_admin; `PUT /admin/settings` no puede tocarlo', async () => {
    const stored = async () => [(await w.h.prisma.configSetting.findUnique({ where: { key: 'decks_floor_cents' } }))?.valueJson, await membership()];
    const was = await stored();
    for (const v of [-100, 99, 150, 2350, 20100, 2300.5, '2300', null, 1e15, true, [2300]]) {
      const r = await putFloor(v);
      expect([v, r.status, r.body.error?.code, r.body.error?.details?.field]).toEqual([v, 422, 'VALIDATION_ERROR', 'floorCents']);
    }
    const empty = await api('PUT', '/admin/pricing/decks-floor', w.adminToken, {});
    expect([empty.status, empty.body.error.details.field]).toEqual([422, 'floorCents']);
    for (const token of [w.operatorToken, buyer.token]) {
      expect((await putFloor(100, token)).status).toBe(403);
      expect((await api('GET', '/admin/pricing/decks-floor', token)).status).toBe(403);
    }
    expect((await api('GET', '/admin/pricing/decks-floor')).status).toBe(401);
    for (const body of [{ decks_floor_cents: 100 }, { decksFloorCents: 100 }, { decks_floor_membership: { cardIds: [] } }]) {
      expect((await api('PUT', '/admin/settings', w.adminToken, body)).status).toBe(422);
    }
    expect(await stored()).toEqual(was);
  });

  it('PD-12: fila congelada escrita con piso — con dial 0 sigue en F (exhibido = cobrado); descongelada, baja en la siguiente corrida', async () => {
    const evidence = w.h.app.get(PriceEvidenceService);
    await rawDial(F);
    await sync.sync();
    await settle();
    // `kept` se queda a la venta; las dos `sold*` se apartan al cobrar; `control` es de otra carta, sin evidencia.
    const kept = await w.piece(card.special.id, { listCents: null });
    const soldAccount = await w.piece(card.special.id, { listCents: null });
    const soldGuest = await w.piece(card.special.id, { listCents: null });
    const control = await w.piece(card.trainer.id, { listCents: null });
    const frozenPieces = [kept, soldAccount, soldGuest];
    const mine = [...frozenPieces, control];
    const written = async (id: string) => {
      const r = (await row(id))!;
      return [r.unitPriceCents, r.priceBasis, r.listPriceCents, r.fixedDisplayCents] as const;
    };

    // (a) fila del día escrita CON piso (la curva da menos de F).
    await lp.run('dial_change', mine);
    const before0 = await Promise.all(frozenPieces.map(written));
    expect(before0.map(([p, basis]) => [p, basis])).toEqual(frozenPieces.map(() => [F, 'floor']));
    expect((await row(control))!.unitPriceCents).toBe(F);

    const product = await w.h.prisma.cardProduct.create({
      data: { cardId: card.special.id, tcgplayerProductId: 1_000_000_000 + Math.floor(Math.random() * 900_000_000), name: `PD12 ${w.run}`, finishes: ['normal'] },
    });
    try {
      // (b) §PRECIO-EVIDENCIA: acabado `sin_verificar` en modo `on` ⇒ la fila queda congelada.
      await w.h.prisma.priceEvidence.create({
        data: { cardProductId: product.id, finish: 'normal', marketUsdCents: 10, midUsdCents: 10, buyAnchorUsdCents: 10, sellOwnAnchorUsdCents: 10, verdict: 'sin_verificar', verdictSince: new Date(), capturedDate: new Date() },
      });
      await w.setDial('price_evidence_mode', 'on');
      evidence.resetCache();
      expect([...(await evidence.frozenOwnKeys([{ cardId: card.special.id, finish: 'normal' }]))]).toEqual([`${card.special.id}|normal`]);

      // (c) dial a 0 por la ruta del panel + corrida: las congeladas CONSERVAN su precio base (§EVIDENCIA-L3 R2: se
      // recalculan, no se saltan); la de control sí baja.
      expect((await putFloor(0)).status).toBe(200);
      await settle();
      const run = await lp.run('dial_change', mine);
      // Mismo monto, base y precio base: ni la corrida del panel ni ésta las bajaron.
      expect(await Promise.all(frozenPieces.map(written))).toEqual(before0);
      expect([run.status, run.pricedCount, run.skippedCount]).toEqual(['ok', mine.length, 0]);
      const general = (await row(control))!.unitPriceCents!;
      expect(general).toBeLessThan(F);
      expect(await shownListing(control)).toBe(general);

      // (d) lo EXHIBIDO (ficha de la pieza, ficha de la carta, cotización) es lo que COBRA la sesión.
      const units = (await api('GET', `/catalog/cards/${card.special.id}`)).body.units as { inventoryItemId: string; displayPriceCents: number }[];
      const inCard = (id: string) => units.find((u) => u.inventoryItemId === id)?.displayPriceCents;
      const client = await w.customer();
      const quoted = async (url: string, id: string, token?: string) => {
        const q = await api('POST', url, token, { inventoryItemIds: [id] });
        expect(q.status).toBe(200);
        return q.body.items[0].unitPriceCents as number;
      };
      const charged = async (id: string) => (await w.h.prisma.orderItem.findFirstOrThrow({ where: { inventoryItemId: id } })).unitPriceCents;

      const seenAccount = [await shownListing(soldAccount), inCard(soldAccount), await quoted('/checkout/quote', soldAccount, client.token)];
      expect(seenAccount).toEqual([F, F, F]);
      const s = await api('POST', '/checkout/session', client.token, { inventoryItemIds: [soldAccount] });
      expect([s.status, s.body.breakdown.subtotalCents, await charged(soldAccount)]).toEqual([201, seenAccount[2], seenAccount[2]]);

      const seenGuest = [await shownListing(soldGuest), inCard(soldGuest), await quoted('/checkout/guest/quote', soldGuest)];
      expect(seenGuest).toEqual([F, F, F]);
      const gs = await api('POST', '/checkout/guest/session', undefined, {
        inventoryItemIds: [soldGuest],
        email: `pd12-${w.run}@example.com`,
        shippingAddress: SHIPPING_ADDRESS,
        acceptedTerms: true,
      });
      expect([gs.status, gs.body.breakdown.subtotalCents, await charged(soldGuest)]).toEqual([201, seenGuest[2], seenGuest[2]]);

      // (e) descongelada ⇒ la SIGUIENTE corrida la baja al precio general; antes de ella se sigue viendo F.
      await w.h.prisma.priceEvidence.updateMany({ where: { cardProductId: product.id }, data: { verdict: 'coherente' } });
      evidence.resetCache();
      expect(await shownListing(kept)).toBe(F);
      await lp.run('dial_change', [kept]);
      expect((await row(kept))!.unitPriceCents).toBe(general);
      expect([await shownListing(kept), await quoted('/checkout/quote', kept, client.token)]).toEqual([general, general]);
    } finally {
      await w.h.prisma.cardProduct.delete({ where: { id: product.id } });
      await w.setDial('price_evidence_mode', 'off');
      evidence.resetCache();
      await rawDial(F);
      await settle();
    }
  });
});
