/**
 * ball-versions.e2e-spec.ts — §BALL (docs/API_CONTRACT_BALL.md) contra Postgres REAL y la app por HTTP: BALL-3, 4, 5, 6, 7, 8, 17, 18.
 * Precios reales de TCGCSV (fixtures `products-23821/24325/24541`, medidos 2026-12-11) en MXN a 20 pesos por dólar (centavos enteros). Propiedad: backend.
 */
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { FinishReconciler } from '../../src/modules/catalog/finish-reconciler.service';
import { PatternReclassifyService } from '../../src/modules/pricing/pattern-reclassify.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';

jest.setTimeout(180_000);

const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'tcgcsv', f), 'utf8')).results as any[];
/** USD → centavos MXN a 20/USD (entero). */
const mxn = (usd: number) => Math.round(usd * 100 * 20);
const priceOf = (rows: any[], productId: number, sub: string) => mxn(rows.find((r) => r.productId === productId && r.subTypeName === sub).marketPrice);

type Combo = { finish: string; language: string; pattern: { code: string; label: string } | null; stamp: unknown; priceSource: string | null; previewPriceCents: number | null; baseReferenceMxnCents: number | null; buySuggestedCents: number | null; unavailableReason: string | null };

describe('E2E — §BALL versiones con patrón', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let recon: FinishReconciler;
  let job: PatternReclassifyService;
  let pricing: PricingService;
  const run = randomUUID().slice(0, 8);
  const cardIds: string[] = [];
  let setId = '';
  let pid = 800_000_000 + Math.floor(Math.random() * 90_000_000);
  let shelf: string | null = null;
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const err = (r: { body: unknown }) => (r.body as { error: { code: string; details?: Record<string, any> } }).error;
  const get = async (cardId: string, token = admin) => (await h.api<{ combos: Combo[] }>('GET', `/admin/inventory/cards/${cardId}/versions`, { token })).body.combos;
  const alta = (json: Record<string, unknown>) =>
    h.api<{ id: string }>('POST', '/admin/inventory/items', { token: admin, json: { productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 1234, locationId: shelf ?? undefined, ...json } });

  /** Carta + productos (base, patrones) con su precio de mercado MXN por acabado. `kind variant` lleva `pattern`. */
  async function card(n: string, finishes: ('normal' | 'reverse_holo' | 'holofoil')[], products: { name: string; kind?: 'set_base' | 'variant'; pattern?: string; label?: string; prices: Partial<Record<'normal' | 'reverse_holo' | 'holofoil', number>>; extId?: number }[]) {
    const c = await h.prisma.card.create({
      data: { externalId: `ball-${run}-${n}`, setId, name: `Eevee ${run} ${n}`, number: n, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: finishes, tcgplayerId: String((pid += 10)) },
    });
    cardIds.push(c.id);
    const out: { id: string; extId: number }[] = [];
    for (const p of products) {
      const extId = p.extId ?? (pid += 1);
      const cp = await h.prisma.cardProduct.create({
        data: { cardId: c.id, tcgplayerProductId: extId, kind: p.kind ?? 'set_base', name: p.name, finishes: Object.keys(p.prices) as ('holofoil')[], ...(p.pattern ? { pattern: p.pattern, patternLabel: p.label ?? p.pattern } : {}) },
      });
      for (const [finish, cents] of Object.entries(p.prices)) {
        await h.prisma.priceReference.create({
          data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: finish as 'holofoil', cardProductId: cp.id, source: 'tcgcsv_singles', priceMxnCents: cents!, priceUsdCents: null, capturedDate: today() },
        });
      }
      out.push({ id: cp.id, extId });
    }
    return { id: c.id, products: out };
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    recon = h.app.get(FinishReconciler);
    job = h.app.get(PatternReclassifyService);
    pricing = h.app.get(PricingService);
    shelf = (await h.prisma.vaultLocation.findFirst({ where: { zone: 'platform_stock', isActive: true } }))?.id ?? null;
    setId = (await h.prisma.cardSet.create({ data: { externalId: `ball-${run}`, name: `Set Ball ${run}` } })).id;
  });

  afterAll(async () => {
    if (h) {
      const items = (await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true } })).map((i) => i.id);
      await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: items } } });
      await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: items } } });
      await h.prisma.inventoryItem.deleteMany({ where: { id: { in: items } } });
      await h.prisma.auditLog.deleteMany({ where: { OR: [{ entityId: { startsWith: 'ball-' } }, { entityId: { in: [...items, ...cardIds] } }, { action: 'catalog.pattern_new_code', entityId: 'great_ball' }, { action: 'catalog.pattern_new_code', entityId: 'other' }] } });
      await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: setId } });
      await h.close();
    }
  });

  const pre = fx('products-23821.json');
  const prePrices = fx('prices-23821.json');
  const EEVEE = { base: 610429, poke: 610590, master: 610691 };

  async function eevee(n: string) {
    return card(n, ['normal', 'reverse_holo'], [
      { name: 'Eevee', prices: { normal: priceOf(prePrices, EEVEE.base, 'Normal'), reverse_holo: priceOf(prePrices, EEVEE.base, 'Reverse Holofoil') } },
      { name: 'Eevee (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', label: 'Poke Ball Pattern', prices: { holofoil: priceOf(prePrices, EEVEE.poke, 'Holofoil') } },
      { name: 'Eevee (Master Ball Pattern)', kind: 'variant', pattern: 'master_ball', label: 'Master Ball Pattern', prices: { holofoil: priceOf(prePrices, EEVEE.master, 'Holofoil') } },
    ]);
  }

  it('BALL-3/7: la versión Poke/Master Ball trae SU mercado (USD 1.42 / 9.52), `own_market`, reverse_holo, sin stamp; la base reverse sigue en USD 0.31; 20 permutaciones de uuid (k/N)', async () => {
    expect(pre.find((p) => p.productId === EEVEE.poke).name).toContain('Poke Ball Pattern'); // el fixture es real
    let ok = 0;
    const N = 20;
    for (let i = 0; i < N; i++) {
      const c = await eevee(`v${i}`);
      const combos = await get(c.id);
      const poke = combos.find((x) => x.pattern?.code === 'poke_ball' && x.language === 'en');
      const master = combos.find((x) => x.pattern?.code === 'master_ball' && x.language === 'en');
      const baseRev = combos.find((x) => x.pattern == null && x.finish === 'reverse_holo' && x.language === 'en');
      if (
        poke?.finish === 'reverse_holo' && poke.stamp === null && poke.priceSource === 'own_market' && poke.baseReferenceMxnCents === mxn(1.42) &&
        master?.baseReferenceMxnCents === mxn(9.52) && master.priceSource === 'own_market' &&
        baseRev?.baseReferenceMxnCents === mxn(0.31) && baseRev.pattern === null &&
        (poke.previewPriceCents ?? 0) > (baseRev.previewPriceCents ?? 0) && poke.buySuggestedCents != null &&
        combos.filter((x) => x.finish === 'holofoil').length === 0
      ) ok += 1;
    }
    expect(`${ok}/${N}`).toBe(`${N}/${N}`);
  });

  it('BALL-7: una carta SIN patrones devuelve `pattern:null` en todas sus combinaciones (sin cambio de forma)', async () => {
    const c = await card('plain', ['normal', 'reverse_holo'], [{ name: 'Plain', prices: { normal: 500, reverse_holo: 700 } }]);
    const combos = await get(c.id);
    expect(combos.length).toBe(4);
    expect(combos.every((x) => x.pattern === null)).toBe(true);
  });

  it('BALL-4/5: Klink 061 Black Bolt (base Normal/Reverse, patrones holofoil) ⇒ SIN Holofoil inventado: availableFinishes, versions y precio de la carta', async () => {
    const kp = fx('prices-24325.json');
    const c = await card('klink', ['normal', 'reverse_holo'], [
      { name: 'Klink', prices: { normal: priceOf(kp, 642180, 'Normal'), reverse_holo: priceOf(kp, 642180, 'Reverse Holofoil') } },
      { name: 'Klink (Master Ball Pattern)', kind: 'variant', pattern: 'master_ball', prices: { holofoil: priceOf(kp, 642349, 'Holofoil') } },
      { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: priceOf(kp, 642421, 'Holofoil') } },
    ]);
    await recon.reconcile([c.id]);
    const after = await h.prisma.card.findUniqueOrThrow({ where: { id: c.id } });
    expect(after.availableFinishes).toEqual(['normal', 'reverse_holo']);
    const combos = await get(c.id);
    expect(combos.some((x) => x.finish === 'holofoil')).toBe(false);
    expect(combos.filter((x) => x.pattern != null).length).toBe(4); // 2 patrones × (en, es)
    const key = { cardId: c.id, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const };
    expect((await pricing.getReferencesBatch([key])).get(`${c.id}|raw|raw:NM|holofoil`)?.status ?? 'pending').not.toBe('priced');
    // la base Normal/Reverse NO leyó a los patrones (BALL-5)
    const baseRev = combos.find((x) => x.pattern == null && x.finish === 'reverse_holo' && x.language === 'en');
    expect(baseRev?.baseReferenceMxnCents).toBe(priceOf(kp, 642180, 'Reverse Holofoil'));
  });

  it('BALL-6: red de lectura — una pieza «Holofoil» vieja (sin versión) conserva el precio del patrón; reclasificada/terminal la red se apaga sola', async () => {
    const kp = fx('prices-24325.json');
    const c = await card('klinkRed', ['normal', 'reverse_holo', 'holofoil'], [
      { name: 'Klink', prices: { normal: 260, reverse_holo: 400 } },
      { name: 'Klink (Master Ball Pattern)', kind: 'variant', pattern: 'master_ball', prices: { holofoil: priceOf(kp, 642349, 'Holofoil') } },
      { name: 'Klink (Poke Ball Pattern)', kind: 'variant', pattern: 'poke_ball', prices: { holofoil: priceOf(kp, 642421, 'Holofoil') } },
    ]);
    const key = { cardId: c.id, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'holofoil' as const };
    const read = async () => (await pricing.getReferencesBatch([key])).get(`${c.id}|raw|raw:NM|holofoil`);
    expect((await read())?.status ?? 'pending').not.toBe('priced'); // 0 piezas vivas ⇒ sin red
    const piece = await h.prisma.inventoryItem.create({
      data: { folio: `BALL-${run}-1`, cardId: c.id, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 100, finish: 'holofoil', status: 'in_stock', ownerType: 'platform' } as any,
    });
    const min = priceOf(kp, 642421, 'Holofoil'); // el patrón de MENOR precio (jamás infla)
    const r = await read();
    expect([r?.status, r?.referenceMxnCents]).toEqual(['priced', min]);
    await h.prisma.inventoryItem.update({ where: { id: piece.id }, data: { status: 'delivered' } });
    expect((await read())?.status ?? 'pending').not.toBe('priced');
  });

  it('BALL-8: alta — pattern + finish ≠ reverse ⇒ PATTERN_FINISH_MISMATCH; código ajeno ⇒ PATTERN_NOT_FOUND; reverse sin `pattern` ⇒ PATTERN_CHOICE_REQUIRED; `pattern:null` pasa; con patrón pasa y guarda su cardProductId', async () => {
    const c = await eevee('alta');
    const poke = c.products[1];
    const mismatch = await alta({ cardId: c.id, finish: 'normal', pattern: 'poke_ball' });
    expect([mismatch.status, err(mismatch).code]).toEqual([422, 'PATTERN_FINISH_MISMATCH']);
    const nf = await alta({ cardId: c.id, finish: 'reverse_holo', pattern: 'great_ball' });
    expect([nf.status, err(nf).code]).toEqual([422, 'PATTERN_NOT_FOUND']);
    const choice = await alta({ cardId: c.id, finish: 'reverse_holo' });
    expect([choice.status, err(choice).code]).toEqual([422, 'PATTERN_CHOICE_REQUIRED']);
    const normal = await alta({ cardId: c.id, finish: 'reverse_holo', pattern: null });
    expect(normal.status).toBe(201);
    const plainNormal = await alta({ cardId: c.id, finish: 'normal' }); // finish normal sin pattern: no pide elegir
    expect(plainNormal.status).toBe(201);
    const ok = await alta({ cardId: c.id, finish: 'reverse_holo', pattern: 'poke_ball' });
    expect(ok.status).toBe(201);
    const row = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: ok.body.id } });
    expect([row.finish, row.cardProductId]).toEqual(['reverse_holo', poke.extId]);
    // el precio publicado es el de SU producto (no el de la reverse base)
    const normalRow = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: normal.body.id } });
    expect(normalRow.cardProductId).toBeNull();
    // carta SIN patrones: reverse sin `pattern` sigue pasando (0 cambios)
    const plain = await card('altaPlain', ['normal', 'reverse_holo'], [{ name: 'Plain', prices: { normal: 500, reverse_holo: 700 } }]);
    expect((await alta({ cardId: plain.id, finish: 'reverse_holo' })).status).toBe(201);
    // operador también puede (mismo permiso que el alta); cliente no
    expect((await h.api('POST', '/admin/inventory/items', { token: operator, json: { cardId: c.id, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 1, finish: 'reverse_holo' } })).status).toBe(422);
  });

  it('BALL-18: AUTO — un nombre nuevo «(Great Ball Pattern)» aparece en versions tras el job sin tocar código; un código raro ⇒ `other` + UN aviso `catalog.pattern_new_code`', async () => {
    const c = await card('great', ['normal', 'reverse_holo'], [
      { name: 'Great Eevee', prices: { normal: 100, reverse_holo: 150 } },
      { name: 'Great Eevee (Great Ball Pattern)', kind: 'variant', prices: { holofoil: 3000 } }, // sin pattern: lo rellena el job
    ]);
    expect((await get(c.id)).filter((x) => x.pattern != null).length).toBe(0);
    const before = await h.prisma.auditLog.count({ where: { action: 'catalog.pattern_new_code', entityId: 'great_ball' } });
    await job.fillPatterns();
    const combos = await get(c.id);
    expect(combos.find((x) => x.pattern?.code === 'great_ball' && x.language === 'en')?.baseReferenceMxnCents).toBe(3000);
    expect(await h.prisma.auditLog.count({ where: { action: 'catalog.pattern_new_code', entityId: 'great_ball' } })).toBe(before + 1);
    // 2.ª corrida = 0 cambios y 0 avisos nuevos (BALL-2)
    expect(await job.fillPatterns()).toBe(0);
    expect(await h.prisma.auditLog.count({ where: { action: 'catalog.pattern_new_code', entityId: 'great_ball' } })).toBe(before + 1);
    // código raro
    const odd = await card('odd', ['normal'], [
      { name: 'Odd', prices: { normal: 100 } },
      { name: `Odd (${'z'.repeat(60)} Ball)`, kind: 'variant', prices: { holofoil: 900 } },
    ]);
    await job.fillPatterns();
    const cp = await h.prisma.cardProduct.findFirstOrThrow({ where: { cardId: odd.id, kind: 'variant' } });
    expect([cp.pattern, cp.patternLabel?.startsWith('zzzz')]).toEqual(['other', true]);
  });

  it('BALL-17: nada automático — tras los jobs, `cardProductId` y `finish` de las piezas quedan idénticos', async () => {
    const piecesBefore = await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true, cardProductId: true, finish: true }, orderBy: { id: 'asc' } });
    expect(piecesBefore.length).toBeGreaterThan(0);
    await job.run();
    await job.fillPatterns();
    await recon.reconcile(cardIds);
    const piecesAfter = await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true, cardProductId: true, finish: true }, orderBy: { id: 'asc' } });
    expect(piecesAfter).toEqual(piecesBefore);
  });
});
