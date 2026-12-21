/**
 * binder-burbujas.e2e-spec.ts — §BURBUJAS (docs/API_CONTRACT_BINDER_BURBUJAS.md, BURB-1..10, lado servidor) contra la app REAL y Postgres real.
 * `versionsByFinish` = total + desglose por versión; `countsByFinish`/`totalCount`/cobertura/precio NO cambian.
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';

jest.setTimeout(240_000);

let w: WshWorld;
let seq = 0;
const admin = (url: string) => w.h.api('GET', url, { token: w.adminToken });
const platformBinder = () => admin(`/admin/inventory/master-sets/${w.setId}`);
type Cell = { cardId: string; countsByFinish: { finish: string; count: number }[]; totalCount: number; coveredVariantCount: number; variants: { finish: string; covered: boolean; marketReferenceMxnCents: number | null }[]; versionsByFinish?: Record<string, { total: number; league: number; pattern: number; byLanguage: Record<string, number> }> };
const cellOf = (body: any, id: string) => (body.cells as Cell[]).find((c) => c.cardId === id)!;
const mkProduct = async (cardId: string, kind: 'stamped' | 'variant') => {
  seq += 1;
  const id = 760_000_000 + Math.floor(Math.random() * 9_000_000) + seq;
  await w.h.prisma.cardProduct.create({
    data: kind === 'stamped'
      ? { cardId, tcgplayerProductId: id, kind, name: `Liga ${id}`, finishes: ['normal', 'holofoil'], stampType: 'league', sourceGroupId: 1539 }
      : { cardId, tcgplayerProductId: id, kind, name: `Patron ${id}`, finishes: ['reverse_holo'], pattern: 'poke_ball', patternLabel: 'Poke Ball' },
  });
  return id;
};
const put = (cardId: string, o: Record<string, unknown> = {}) => w.piece(cardId, { status: 'in_stock', listCents: null, ...o });

beforeAll(async () => { w = await createWshWorld(); });
afterAll(async () => { await w?.close(); });

describe('BURB-1/3/4/5/6/7 — datos por celda (scope plataforma)', () => {
  it('BURB-1 + BURB-7: 1 inglesa sin liga + 1 de liga (holofoil) ⇒ total 2 solo en ese acabado; countsByFinish intacto', async () => {
    const card = await w.card({ finishes: ['normal', 'holofoil'] });
    const lg = await mkProduct(card.id, 'stamped');
    await put(card.id, { finish: 'holofoil' });
    await put(card.id, { finish: 'holofoil', cardProductId: lg });
    const c = cellOf((await platformBinder()).body, card.id);
    expect(c.countsByFinish).toEqual([{ finish: 'holofoil', count: 1 }]);
    expect(c.totalCount).toBe(1);
    expect(c.versionsByFinish).toEqual({ holofoil: { total: 2, league: 1, pattern: 0, byLanguage: {} } });
  });

  it('BURB-3: solo inglesas sin liga ⇒ el campo no viaja (ni {} ni ceros)', async () => {
    const card = await w.card({ finishes: ['normal'] });
    await put(card.id); await put(card.id);
    const c = cellOf((await platformBinder()).body, card.id);
    expect(c.totalCount).toBe(2);
    expect('versionsByFinish' in c).toBe(false);
  });

  it('BURB-4 (dato): 0 inglesas sin liga y 1 de liga ⇒ total 1; totalCount 0 y no cubierta como antes', async () => {
    const card = await w.card({ finishes: ['normal'] });
    const lg = await mkProduct(card.id, 'stamped');
    await put(card.id, { cardProductId: lg });
    const c = cellOf((await platformBinder()).body, card.id);
    expect(c.countsByFinish).toEqual([]);
    expect(c.totalCount).toBe(0);
    expect(c.coveredVariantCount).toBe(0);
    expect(c.variants[0].covered).toBe(false);
    expect(c.versionsByFinish).toEqual({ normal: { total: 1, league: 1, pattern: 0, byLanguage: {} } });
  });

  it('BURB-5: española sin liga ⇒ byLanguage.es; española con liga cuenta en league, no en byLanguage', async () => {
    const card = await w.card({ finishes: ['normal'] });
    const lg = await mkProduct(card.id, 'stamped');
    await put(card.id, { language: 'es' });
    await put(card.id, { language: 'es', cardProductId: lg });
    const c = cellOf((await platformBinder()).body, card.id);
    expect(c.versionsByFinish).toEqual({ normal: { total: 2, league: 1, pattern: 0, byLanguage: { es: 1 } } });
  });

  it('BURB-6: pieza de patrón (cualquier idioma) ⇒ pattern; no suma en league ni byLanguage', async () => {
    const card = await w.card({ finishes: ['reverse_holo'] });
    const pt = await mkProduct(card.id, 'variant');
    await put(card.id, { finish: 'reverse_holo', cardProductId: pt });
    await put(card.id, { finish: 'reverse_holo', cardProductId: pt, language: 'es' });
    const c = cellOf((await platformBinder()).body, card.id);
    expect(c.totalCount).toBe(0);
    expect(c.versionsByFinish).toEqual({ reverse_holo: { total: 2, league: 0, pattern: 2, byLanguage: {} } });
  });
});

describe('BURB-2 / BURB-9 — invariante Σ y paridad sobre ≥10 celdas mezcladas', () => {
  it('Σ = total en cada acabado con campo; countsByFinish/totalCount/cobertura/precio iguales al oráculo inglés-sin-liga', async () => {
    const made: { id: string; en: number; price: number }[] = [];
    for (let i = 0; i < 12; i++) {
      const card = await w.card({ finishes: ['normal', 'reverse_holo'] });
      const price = 5000 + i * 100;
      await w.market(card.id, 'normal', price);
      const lg = await mkProduct(card.id, 'stamped');
      const pt = await mkProduct(card.id, 'variant');
      const en = i % 4; // 0..3 inglesas sin liga
      for (let k = 0; k < en; k++) await put(card.id);
      if (i % 2 === 0) await put(card.id, { cardProductId: lg });
      if (i % 3 === 0) await put(card.id, { language: 'es' });
      if (i % 3 === 1) await put(card.id, { language: 'es', cardProductId: lg });
      if (i % 5 === 0) await put(card.id, { cardProductId: pt, language: 'es' });
      if (i % 4 === 1) await put(card.id, { productType: 'sealed' as never }); // sellada: no cuenta
      made.push({ id: card.id, en, price });
    }
    const body = (await platformBinder()).body;
    let withField = 0;
    for (const m of made) {
      const c = cellOf(body, m.id);
      expect(c.totalCount).toBe(m.en);
      expect(c.countsByFinish.find((x) => x.finish === 'normal')?.count ?? 0).toBe(m.en);
      expect(c.coveredVariantCount).toBe(m.en > 0 ? 1 : 0);
      expect(c.variants.find((v) => v.finish === 'normal')!.marketReferenceMxnCents).toBe(m.price);
      for (const [f, v] of Object.entries(c.versionsByFinish ?? {})) {
        withField += 1;
        const d = c.countsByFinish.find((x) => x.finish === f)?.count ?? 0;
        expect(d + v.league + v.pattern + Object.values(v.byLanguage).reduce((s, n) => s + n, 0)).toBe(v.total);
        expect(v.total).toBeGreaterThan(d);
        expect(Object.values(v.byLanguage).every((n) => n > 0)).toBe(true);
      }
    }
    expect(withField).toBeGreaterThanOrEqual(10);
  });
});

describe('BURB-8 — scope en los tres binders', () => {
  it('/vault y /admin/vaults solo ven piezas del cliente; /admin/inventory solo plataforma', async () => {
    const a = await w.customer(); const b = await w.customer();
    const card = await w.card({ finishes: ['normal'] });
    const lg = await mkProduct(card.id, 'stamped');
    await put(card.id, { ownerType: 'platform' });                                          // plataforma: 1 por defecto
    await put(card.id, { ownerType: 'platform', cardProductId: lg });                       // plataforma: 1 liga
    await put(card.id, { ownerType: 'customer', ownerUserId: a.id, language: 'es' });       // A: 1 español
    await put(card.id, { ownerType: 'customer', ownerUserId: a.id, cardProductId: lg });     // A: 1 liga
    await put(card.id, { ownerType: 'customer', ownerUserId: a.id, language: 'es', status: 'withdrawn' }); // fuera de bóveda
    await put(card.id, { ownerType: 'customer', ownerUserId: a.id, productType: 'sealed' as never });      // sellada
    await put(card.id, { ownerType: 'customer', ownerUserId: b.id, language: 'es' });       // de B
    const plat = cellOf((await platformBinder()).body, card.id);
    expect(plat.versionsByFinish).toEqual({ normal: { total: 2, league: 1, pattern: 0, byLanguage: {} } });
    const exp = { normal: { total: 2, league: 1, pattern: 0, byLanguage: { es: 1 } } };
    const own = await w.h.api('GET', `/vault/master-sets/${w.setId}`, { token: a.token });
    expect(own.status).toBe(200);
    expect(cellOf(own.body, card.id).versionsByFinish).toEqual(exp);
    const viaAdmin = await admin(`/admin/vaults/${a.id}/master-sets/${w.setId}`);
    expect(viaAdmin.status).toBe(200);
    expect(cellOf(viaAdmin.body, card.id).versionsByFinish).toEqual(exp);
  });
});

describe('BURB-10 — rendimiento: ≤1 consulta de inventario adicional en un set de ≥200 celdas', () => {
  it('el binder hace 2 groupBy de inventario (1 de antes + 1 nueva), no una por celda', async () => {
    const set = await w.h.prisma.cardSet.create({ data: { externalId: `burb-${Date.now()}`, name: `Burb ${Date.now()}`, series: 'T', releaseDate: '2024/01/01', printedTotal: 210 } as never });
    await w.h.prisma.card.createMany({
      data: Array.from({ length: 210 }, (_, i) => ({
        externalId: `burb-${set.id}-${i}`, setId: set.id, name: `B${i}`, number: String(i + 1), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'],
      })) as never,
    });
    const cards = await w.h.prisma.card.findMany({ where: { setId: set.id }, select: { id: true } });
    await w.h.prisma.inventoryItem.createMany({
      data: cards.slice(0, 40).map((c, i) => ({
        folio: `BURB-${set.id}-${i}`, cardId: c.id, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'in_stock',
        acquisitionType: 'compra', acquisitionCostCents: 1000, language: i % 2 ? 'es' : 'en',
      })) as never,
    });
    const spy = jest.spyOn(w.h.prisma.inventoryItem, 'groupBy');
    const r = await admin(`/admin/inventory/master-sets/${set.id}`);
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    expect(r.status).toBe(200);
    expect((r.body as any).cells).toHaveLength(210);
    expect(calls).toBeLessThanOrEqual(2);
    expect((r.body as any).cells.filter((c: Cell) => c.versionsByFinish).length).toBe(20);
  });
});
