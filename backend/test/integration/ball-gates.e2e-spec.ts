/**
 * ball-gates.e2e-spec.ts — §BALL tras los gates (docs/API_CONTRACT_BALL.md, CB-11..CB-24) contra Postgres REAL y la app por HTTP.
 * B1 (BALL-4/5/6) · B2 (BALL-25) · B3 (BALL-26, en `ball-costfloor`) · I1 (BALL-27) · I2 (BALL-28) · I3 (BALL-29: M2, M6, M7) · S1 (BALL-30) · menores (BALL-33)
 * · BALL-7 (100 cartas sin patrón). Propiedad: backend.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { FinishReconciler } from '../../src/modules/catalog/finish-reconciler.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { PatternReclassifyService } from '../../src/modules/pricing/pattern-reclassify.service';

jest.setTimeout(300_000);

type Prod = { name: string; kind: 'set_base' | 'variant'; pattern?: string; prices: Record<string, number> };

describe('E2E — §BALL tras los gates (CB-11..CB-24)', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let recon: FinishReconciler;
  let lp: ListingPriceService;
  let pricing: PricingService;
  const run = randomUUID().slice(0, 8);
  let setId = '';
  let shelf: string | null = null;
  let pid = 880_000_000 + Math.floor(Math.random() * 40_000_000);
  let seq = 0;
  const cardIds: string[] = [];
  const prevDial = new Map<string, unknown>();
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const err = (r: { body: unknown }) => (r.body as { error: { code: string; details?: Record<string, any> } }).error;
  const dial = async (key: string, value: unknown) => {
    if (!prevDial.has(key)) prevDial.set(key, (await h.prisma.configSetting.findUnique({ where: { key } }))?.valueJson);
    await h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });
  };

  async function card(n: string, finishes: string[], prods: Prod[]) {
    const c = await h.prisma.card.create({
      data: { externalId: `bg-${run}-${n}`, setId, name: `Klink BG ${run} ${n}`, number: n, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: finishes as never, tcgplayerId: String((pid += 10)) },
    });
    cardIds.push(c.id);
    const res: { id: string; tcg: number }[] = [];
    for (const p of prods) {
      const cp = await h.prisma.cardProduct.create({
        data: { cardId: c.id, tcgplayerProductId: (pid += 1), kind: p.kind, name: p.name, finishes: Object.keys(p.prices) as never, ...(p.pattern ? { pattern: p.pattern, patternLabel: p.name } : {}) },
      });
      for (const [f, v] of Object.entries(p.prices)) {
        await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: f as never, cardProductId: cp.id, source: 'tcgcsv_singles', priceMxnCents: v, priceUsdCents: null, capturedDate: today() } });
      }
      res.push({ id: cp.id, tcg: cp.tcgplayerProductId });
    }
    return { id: c.id, prods: res };
  }
  const piece = (cardId: string, finish: string, extra: Record<string, unknown> = {}) =>
    h.prisma.inventoryItem.create({
      data: { folio: `BG-${run}-${(seq += 1)}`, cardId, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 100, finish, status: 'in_stock', ownerType: 'platform', ...extra } as never,
    });
  const alta = (json: Record<string, unknown>, token = admin) =>
    h.api<any>('POST', '/admin/inventory/items', { token, json: { productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 1234, locationId: shelf ?? undefined, ...json } });
  const quote = (json: Record<string, unknown>) => h.api<any>('POST', '/buylist/quote', { json: { productType: 'raw', rawCondition: 'NM', ...json } });
  const versionsOf = async (cardId: string, token = admin) => h.api<any>('GET', `/admin/inventory/cards/${cardId}/versions`, { token });
  const setP = (id: string, json: Record<string, unknown>) => h.api<any>('POST', `/admin/inventory/items/${id}/pattern`, { token: admin, json });
  let setCode = '';
  const list = () => h.api<any>('GET', `/admin/inventory/pattern-review?setCode=${setCode}&limit=100`, { token: admin });

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    recon = h.app.get(FinishReconciler);
    lp = h.app.get(ListingPriceService);
    pricing = h.app.get(PricingService);
    shelf = (await h.prisma.vaultLocation.findFirst({ where: { zone: 'platform_stock', isActive: true } }))?.id ?? null;
    const s = await h.prisma.cardSet.create({ data: { externalId: `bg-${run}`, name: `Set BG ${run}`, ptcgoCode: `G${run.slice(0, 3).toUpperCase()}` } });
    setId = s.id;
    setCode = s.ptcgoCode as string;
  });

  afterAll(async () => {
    if (!h) return;
    await lp?.idle();
    const items = (await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true } })).map((i) => i.id);
    await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: items } } });
    await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: items } } });
    await h.prisma.auditLog.deleteMany({ where: { entityId: { in: items } } });
    await h.prisma.costFloorPiece.deleteMany({ where: { pieceId: { in: items } } });
    await h.prisma.inventoryItem.deleteMany({ where: { id: { in: items } } });
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
    await h.prisma.cardSet.deleteMany({ where: { id: setId } });
    for (const [k, v] of prevDial) {
      if (v === undefined) await h.prisma.configSetting.deleteMany({ where: { key: k } });
      else await h.prisma.configSetting.update({ where: { key: k }, data: { valueJson: v as never } });
    }
    await h.close();
  });

  const BASE = (n = 260, rev = 400): Prod[] => [{ name: 'Klink', kind: 'set_base', prices: { normal: n, reverse_holo: rev } }];

  // ───────────────────────────── B1 ─────────────────────────────
  it('B1 (CB-11, BALL-4/6): con una pieza «Holofoil disfrazado» VIVA el Holofoil NO se ofrece (availableFinishes, versions, alta, cotizador) y la pieza vieja conserva SU precio', async () => {
    const K = await card('b1', ['normal', 'reverse_holo'], [...BASE(), { name: 'Klink (Master Ball Pattern)', kind: 'variant', pattern: 'master_ball', prices: { holofoil: 7700 } }]);
    const live = await piece(K.id, 'holofoil');
    await recon.reconcile([K.id]);
    expect((await h.prisma.card.findUniqueOrThrow({ where: { id: K.id } })).availableFinishes).not.toContain('holofoil');
    const combos = (await versionsOf(K.id)).body.combos as any[];
    expect(combos.filter((c) => c.finish === 'holofoil')).toEqual([]);
    expect(combos.filter((c) => c.pattern?.code === 'master_ball').length).toBe(2); // la Ball sí es versión (en y es)
    const q = await quote({ cardId: K.id, finish: 'holofoil' });
    expect([q.status, err(q).code]).toEqual([422, 'FINISH_NOT_AVAILABLE']);
    const a = await alta({ cardId: K.id, finish: 'holofoil' });
    expect([a.status, err(a).code]).toEqual([422, 'FINISH_NOT_AVAILABLE']);
    // red de lectura = solo PRECIO de la pieza vieja: byte a byte 7700 antes y después
    const key = { cardId: K.id, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const };
    const ref = (await pricing.getReferencesBatch([key])).get(`${K.id}|raw|raw:NM|holofoil`);
    expect([ref?.status, ref?.referenceMxnCents]).toEqual(['priced', 7700]);
    expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: live.id } })).finish).toBe('holofoil');
    // la gemela SIN piezas vivas: ni precio ni oferta
    const K0 = await card('b1z', ['normal', 'reverse_holo'], [...BASE(), { name: 'Klink (Master Ball Pattern)', kind: 'variant', pattern: 'master_ball', prices: { holofoil: 7700 } }]);
    await recon.reconcile([K0.id]);
    expect((await h.prisma.card.findUniqueOrThrow({ where: { id: K0.id } })).availableFinishes).not.toContain('holofoil');
    expect((await versionsOf(K0.id)).body.combos.filter((c: any) => c.finish === 'holofoil')).toEqual([]);
  });

  // ───────────────────────────── B2 ─────────────────────────────
  it('B2 (CB-12, BALL-25): la ficha pública da UNA opción por patrón (`versions[].version.pattern`, `optionKey` propia, stock y precio propios; el stock NO suma) y la Ball se cotiza para comprar', async () => {
    const E = await card('b2', ['normal', 'reverse_holo'], [...BASE(300, 380), { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: 6000 } }]);
    const pokeTcg = E.prods[1].tcg;
    const pub = { status: 'listed', firstListedAt: new Date(), locationId: shelf };
    const base1 = await piece(E.id, 'reverse_holo', pub);
    const ball1 = await piece(E.id, 'reverse_holo', { ...pub, cardProductId: pokeTcg });
    const ball2 = await piece(E.id, 'reverse_holo', { ...pub, cardProductId: pokeTcg });
    await lp.run('manual_price', [base1.id, ball1.id, ball2.id]);
    const r = await h.api<any>('GET', `/catalog/cards/${E.id}`);
    expect(r.status).toBe(200);
    const opts = r.body.versions as any[];
    const base = opts.find((o) => o.optionKey === 'en');
    const ball = opts.find((o) => o.version.pattern?.code === 'poke_ball');
    expect(opts.length).toBe(2);
    expect(base).toMatchObject({ stockCount: 1, version: { key: 'en', pattern: null } });
    expect(ball).toMatchObject({ optionKey: 'en.poke_ball', stockCount: 2, finish: 'reverse_holo', version: { key: 'en.poke_ball', language: 'en', stamp: null, pattern: { code: 'poke_ball', label: 'Klink (Poke Ball Pattern)' } } });
    expect(ball.fromPriceCents).toBeGreaterThan(base.fromPriceCents); // precio propio (la Ball vale más), no el de la base
    const ballRow = await h.prisma.listingPrice.findUniqueOrThrow({ where: { inventoryItemId: ball.representativeInventoryItemId } });
    expect(ballRow.variantKey.endsWith('|pattern:poke_ball')).toBe(true);
    // se compra: el carrito manda la pieza representativa y el checkout cobra el precio visto
    const customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    const cq = await h.api<any>('POST', '/checkout/quote', { token: customer, json: { inventoryItemIds: [ball.representativeInventoryItemId] } });
    expect(cq.status).toBe(200);
    expect(cq.body.items[0].version.pattern).toEqual({ code: 'poke_ball', label: 'Klink (Poke Ball Pattern)' });
    expect(cq.body.items[0].unitPriceCents).toBe(ballRow.unitPriceCents);
  });

  // ───────────────────────────── I1 ─────────────────────────────
  it('I1 (CB-14, BALL-27): `{revert:true}` devuelve el acabado ORIGINAL (holofoil vuelve holofoil, `cardProductId` null); nunca `reverse_holo` donde la carta no lo tiene', async () => {
    const A = await card('i1', ['normal', 'holofoil'], [
      { name: 'Klink', kind: 'set_base', prices: { normal: 260, holofoil: 900 } },
      { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: 6000 } },
    ]);
    const pokeTcg = A.prods[1].tcg;
    const it = await piece(A.id, 'holofoil');
    const set = await setP(it.id, { pattern: 'poke_ball', expectedCardProductId: null });
    expect([set.status, set.body.to]).toEqual([200, { cardProductId: pokeTcg, finish: 'reverse_holo' }]);
    // `pattern:null` sobre una pieza que ya tiene producto ⇒ 422 USE_REVERT (no «es normal»)
    const useRev = await setP(it.id, { pattern: null, expectedCardProductId: pokeTcg, confirmNormal: true });
    expect([useRev.status, err(useRev).code]).toEqual([422, 'USE_REVERT']);
    const stale = await setP(it.id, { revert: true, expectedCardProductId: 1 });
    expect([stale.status, err(stale).code]).toEqual([409, 'STALE']);
    const back = await setP(it.id, { revert: true, expectedCardProductId: pokeTcg });
    expect([back.status, back.body.from, back.body.to]).toEqual([200, { cardProductId: pokeTcg, finish: 'reverse_holo' }, { cardProductId: null, finish: 'holofoil' }]);
    const row = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: it.id } });
    expect([row.finish, row.cardProductId]).toEqual(['holofoil', null]);
    expect(await h.prisma.auditLog.count({ where: { entityId: it.id, action: 'inventory.pattern_reverted' } })).toBe(1);
    // vuelve a la lista de revisión (el ÚLTIMO evento es la reversa)
    expect(((await list()).body.items as any[]).some((i) => i.itemId === it.id)).toBe(true);
    // un segundo «deshacer» no tiene qué deshacer
    const again = await setP(it.id, { revert: true, expectedCardProductId: null });
    expect([again.status, err(again).code]).toEqual([409, 'NOTHING_TO_REVERT']);
    // «Es Holofoil» (acabado intacto) se deshace: la pieza vuelve a la lista
    const holo = await setP(it.id, { pattern: null, expectedCardProductId: null, confirmNormal: true });
    expect(holo.status).toBe(200);
    expect(((await list()).body.items as any[]).some((i) => i.itemId === it.id)).toBe(false);
    const undoHolo = await setP(it.id, { revert: true, expectedCardProductId: null });
    expect([undoHolo.status, undoHolo.body.to]).toEqual([200, { cardProductId: null, finish: 'holofoil' }]);
    expect(((await list()).body.items as any[]).some((i) => i.itemId === it.id)).toBe(true);
    // pieza sin ningún evento ⇒ nada que deshacer; `revert` junto a `pattern` ⇒ 422
    const fresh = await piece(A.id, 'holofoil');
    const none = await setP(fresh.id, { revert: true, expectedCardProductId: null });
    expect([none.status, err(none).code]).toEqual([409, 'NOTHING_TO_REVERT']);
    expect((await setP(fresh.id, { revert: true, pattern: 'poke_ball', expectedCardProductId: null })).status).toBe(422);
    expect((await h.api('POST', `/admin/inventory/items/${fresh.id}/pattern`, { token: admin, json: { revert: false, expectedCardProductId: null } })).status).toBeGreaterThanOrEqual(400);
  });

  // ───────────────────────────── I2 ─────────────────────────────
  it('I2 (CB-15, BALL-28): `options[].salePriceCents` = precio de VENTA (español y dial ≠ 100 %) = el `unitPriceCents` que deja el POST; ≠ mercado', async () => {
    await dial('spanish_market_pct', 60);
    const C = await card('i2', ['normal', 'reverse_holo'], [...BASE(), { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: 20_000 } }]);
    const en = await piece(C.id, 'reverse_holo');
    const es = await piece(C.id, 'reverse_holo', { language: 'es' });
    const rows = ((await list()).body.items as any[]).filter((i) => [en.id, es.id].includes(i.itemId));
    expect(rows.length).toBe(2);
    const seen: Record<string, number> = {};
    for (const row of rows) {
      expect(Object.keys(row.options[0]).sort()).toEqual(['cardProductId', 'pattern', 'salePriceCents']);
      expect(row.options[0].salePriceCents).not.toBe(20_000); // no es el mercado
      expect(row.reverseNormal).toBe(true);
      seen[row.itemId] = row.options[0].salePriceCents;
    }
    expect(seen[es.id]).toBeLessThan(seen[en.id]); // español = inglés × dial
    for (const it of [en, es]) {
      const r = await setP(it.id, { pattern: 'poke_ball', expectedCardProductId: null });
      expect(r.status).toBe(200);
      expect(r.body.priceRefreshQueued).toBe(false);
      expect(r.body.unitPriceCents).toBe(seen[it.id]); // el valor de la lista = el valor tras reclasificar
    }
  });

  // ───────────────────────────── I3 / S2 ─────────────────────────────
  it('I3 M2 + S2 (CB-16/17, BALL-29): con 2 productos del mismo patrón gana el de MENOR precio en versions, cotizador público, alta y foto; el id del más caro se sustituye', async () => {
    const D = await card('m2', ['normal', 'reverse_holo'], [
      ...BASE(),
      { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: 4500 } }, // el más caro
      { name: 'Klink (Pokeball)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: 800 } }, // el ganador
    ]);
    const [dear, cheap] = [D.prods[1].tcg, D.prods[2].tcg];
    const combos = ((await versionsOf(D.id)).body.combos as any[]).filter((c) => c.pattern?.code === 'poke_ball');
    expect(combos.length).toBe(2); // en y es: UN solo patrón
    expect(combos.find((c) => c.language === 'en').baseReferenceMxnCents).toBe(800);
    const qCheap = await quote({ cardId: D.id, finish: 'reverse_holo', productId: cheap });
    const qDear = await quote({ cardId: D.id, finish: 'reverse_holo', productId: dear });
    expect([qCheap.status, qDear.status]).toEqual([200, 200]);
    expect(qDear.body.quote.quotedPriceCents).toBe(qCheap.body.quote.quotedPriceCents); // el id caro se sustituye: oferta del ganador (no la de 4500)
    expect(qCheap.body.versions.find((v: any) => v.pattern)?.pattern?.productId ?? cheap).toBe(cheap);
    const a = await alta({ cardId: D.id, finish: 'reverse_holo', cardProductId: dear });
    expect(a.status).toBe(201);
    expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: a.body.id } })).cardProductId).toBe(cheap);
    const b = await alta({ cardId: D.id, finish: 'reverse_holo', pattern: 'poke_ball' });
    expect((await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: b.body.id } })).cardProductId).toBe(cheap);
    // reclasificar usa también el ganador
    const it = await piece(D.id, 'reverse_holo');
    const r = await setP(it.id, { pattern: 'poke_ball', expectedCardProductId: null });
    expect(r.body.to.cardProductId).toBe(cheap);
  });

  it('I3 M6 (CB-16, BALL-29): la Ball en español = inglés × el dial 75 % (no el mismo precio)', async () => {
    await dial('spanish_market_pct', 75);
    const S = await card('m6', ['normal', 'reverse_holo'], [...BASE(), { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: 20_000 } }]);
    const combos = ((await versionsOf(S.id)).body.combos as any[]).filter((c) => c.pattern?.code === 'poke_ball');
    const [en, es] = [combos.find((c) => c.language === 'en'), combos.find((c) => c.language === 'es')];
    expect(en.baseReferenceMxnCents).toBe(20_000);
    expect(es.baseReferenceMxnCents).toBe(20_000); // el desglose muestra la base SIN ×75 %…
    expect(es.appliedMarketPct).toBe(75);
    expect(es.previewPriceCents / en.previewPriceCents).toBeGreaterThan(0.74); // …y el precio sí lo aplica
    expect(es.previewPriceCents / en.previewPriceCents).toBeLessThan(0.76);
  });

  it('I3 M7 (CB-16, BALL-29): patrón sin precio vigente ⇒ 409 `NO_TARGET_PRICE`, nada cambia y 0 auditorías', async () => {
    const N = await card('m7', ['normal', 'reverse_holo'], [...BASE(), { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: {} }]);
    const it = await piece(N.id, 'reverse_holo');
    const r = await setP(it.id, { pattern: 'poke_ball', expectedCardProductId: null });
    expect([r.status, err(r).code]).toEqual([409, 'NO_TARGET_PRICE']);
    const row = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: it.id } });
    expect([row.cardProductId, row.finish]).toEqual([null, 'reverse_holo']);
    expect(await h.prisma.auditLog.count({ where: { entityId: it.id } })).toBe(0);
  });

  // ───────────────────────────── S1 ─────────────────────────────
  it('S1 (CB-18, BALL-30): `GET …/versions` con `vault_operator` NO trae `previewPriceCents`/`baseReferenceMxnCents`/`buySuggestedCents` (claves ausentes) en base y patrón; `super_admin` sí', async () => {
    const P = await card('s1', ['normal', 'reverse_holo'], [...BASE(), { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: 6000 } }]);
    const op = (await versionsOf(P.id, operator)).body;
    expect(op.combos.length).toBeGreaterThan(0);
    for (const c of op.combos) for (const k of ['previewPriceCents', 'baseReferenceMxnCents', 'buySuggestedCents']) expect(Object.prototype.hasOwnProperty.call(c, k)).toBe(false);
    expect(op.combos.some((c: any) => c.pattern?.code === 'poke_ball')).toBe(true);
    const sa = (await versionsOf(P.id, admin)).body;
    for (const c of sa.combos) for (const k of ['previewPriceCents', 'baseReferenceMxnCents', 'buySuggestedCents']) expect(Object.prototype.hasOwnProperty.call(c, k)).toBe(true);
  });

  // ───────────────────────────── Menores ─────────────────────────────
  it('CB-21 (BALL-8/33): pieza `normal` ⇒ 422 PATTERN_FINISH_MISMATCH (a patrón y «es normal»); graduada con `pattern` ⇒ 422; ASC: `reverseNormal=false` en la lista', async () => {
    const M = await card('mn', ['normal', 'holofoil'], [
      { name: 'Klink', kind: 'set_base', prices: { normal: 260, holofoil: 900 } },
      { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: 6000 } },
    ]);
    const normal = await piece(M.id, 'normal');
    for (const body of [{ pattern: 'poke_ball', expectedCardProductId: null }, { pattern: null, expectedCardProductId: null, confirmNormal: true }]) {
      const r = await setP(normal.id, body);
      expect([r.status, err(r).code]).toEqual([422, 'PATTERN_FINISH_MISMATCH']);
    }
    expect(await h.prisma.auditLog.count({ where: { entityId: normal.id } })).toBe(0);
    const g = await alta({ cardId: M.id, productType: 'graded', rawCondition: undefined, gradingCompany: 'PSA', gradeValue: '10', certNumber: `${Date.now()}`.slice(0, 9), pattern: 'poke_ball' });
    expect([g.status, err(g).code]).toEqual([422, 'PATTERN_FINISH_MISMATCH']);
    const holo = await piece(M.id, 'holofoil');
    const row = ((await list()).body.items as any[]).find((i) => i.itemId === holo.id);
    expect(row.reverseNormal).toBe(false); // la carta no tiene reverse_holo
    expect(row.reason).toBe('disguised_holofoil');
  });

  it('CB-22 (BALL-33): una pieza con producto de patrón NO cuenta como «inglés sin liga» (binder / master set)', async () => {
    const W = await card('bm', ['normal', 'reverse_holo'], [...BASE(), { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: 6000 } }]);
    const ball = await piece(W.id, 'reverse_holo', { cardProductId: W.prods[1].tcg });
    const plain = await piece(W.id, 'reverse_holo');
    const where = await pricing.defaultVersionWhere();
    const ids = (await h.prisma.inventoryItem.findMany({ where: { AND: [{ cardId: W.id }, where] }, select: { id: true } })).map((i) => i.id);
    expect(ids).toEqual([plain.id]);
    expect(ids).not.toContain(ball.id);
  });

  it('CB-23 (BALL-33): `fillPatterns` corre con el job de §PRICE-PATTERN PAUSADO (disparo propio)', async () => {
    const F = await card('fp', ['normal', 'reverse_holo'], [...BASE()]);
    const cp = await h.prisma.cardProduct.create({ data: { cardId: F.id, tcgplayerProductId: (pid += 1), kind: 'variant', name: 'Klink (Quick Ball Pattern)', finishes: ['holofoil'] } });
    const pause = await h.prisma.auditLog.create({ data: { action: 'pricing.pattern_reclassify_paused', entityType: 'PatternReclassify', entityId: `bg-${run}`, after: {} } });
    try {
      const res = await h.app.get(PatternReclassifyService).run();
      expect(res.paused).toBe(true);
      const after = await h.prisma.cardProduct.findUniqueOrThrow({ where: { id: cp.id } });
      expect([after.kind, after.pattern]).toEqual(['variant', 'quick_ball']);
    } finally {
      await h.prisma.auditLog.delete({ where: { id: pause.id } });
    }
  });

  it('BALL-7 / CB-24: 100 cartas SIN patrón responden idéntico (`versions`) antes y después de que exista un patrón en otra carta; todas con `pattern:null` y `own_market`', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 100; i++) {
      const c = await h.prisma.card.create({ data: { externalId: `bg-${run}-snap${i}`, setId, name: `Snap BG ${run} ${i}`, number: `s${i}`, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: i % 2 ? ['normal', 'reverse_holo'] : ['normal'], tcgplayerId: String((pid += 10)) } });
      cardIds.push(c.id);
      ids.push(c.id);
      const cp = await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: (pid += 1), kind: 'set_base', name: `Snap ${i}`, finishes: i % 2 ? ['normal', 'reverse_holo'] : ['normal'] } });
      for (const f of i % 2 ? ['normal', 'reverse_holo'] : ['normal']) {
        await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: f as never, cardProductId: cp.id, source: 'tcgcsv_singles', priceMxnCents: 300 + i * 7, priceUsdCents: null, capturedDate: today() } });
      }
    }
    const snap = async () => {
      const out: unknown[] = [];
      for (const id of ids) out.push((await versionsOf(id)).body);
      return out;
    };
    const before = await snap();
    for (const body of before as any[]) {
      expect(body.combos.length).toBeGreaterThan(0);
      for (const c of body.combos) expect([c.pattern, c.stamp, c.priceSource]).toEqual([null, null, 'own_market']);
    }
    await card('snapx', ['normal', 'reverse_holo'], [...BASE(), { name: 'Klink (Master Ball Pattern)', kind: 'variant', pattern: 'master_ball', prices: { holofoil: 7000 } }]);
    expect(await snap()).toEqual(before);
  });
});
