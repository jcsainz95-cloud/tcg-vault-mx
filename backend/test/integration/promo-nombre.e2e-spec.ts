/**
 * promo-nombre.e2e-spec.ts — 💰 §PROMO-NOMBRE contra Postgres REAL y la app por HTTP. Propiedad: backend.
 * Estado de producción reproducido: el producto de «Pokémon League Headquarters» guardado `promo` (por la palabra «League» de su propio
 * nombre) con sus acabados y precios, y la carta solo con `normal`. Tras el job que corre al desplegar (`pattern-reclassify`), la carta
 * tiene normal + reverse como variantes propias, sin productos separados, y vende/compra igual que una carta que nunca estuvo mal.
 * La segunda ruta (refresh-variants) cubre el resolver: re-clasifica lo guardado y enlaza bien lo nuevo.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { PriceIngestJobService } from '../../src/jobs/price-ingest.service';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { SchedulerService } from '../../src/jobs/scheduler.service';
import { TcgcsvCatalogClient } from '../../src/modules/pricing/providers/tcgcsv-singles.provider';
import { FxService } from '../../src/modules/pricing/fx.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';

jest.setTimeout(180_000);

describe('E2E — §PROMO-NOMBRE (una palabra del nombre propio no hace promo)', () => {
  let h: E2EHarness;
  let admin: string;
  const run = randomUUID().slice(0, 8);
  const base = 600_000_000 + Math.floor(Math.random() * 90_000_000);
  const group = 9_000_000 + Math.floor(Math.random() * 900_000);
  const pid = { hq: base + 1, control: base + 2, jumboPromo: base + 3, staffExtra: base + 4, staffBase: base + 5, stored: base + 6, fresh: base + 7 };
  const today = new Date(new Date().toISOString().slice(0, 10));
  const setIds: string[] = [];
  const cardIds: string[] = [];
  let setA: { id: string; externalId: string };
  let setB: { id: string; externalId: string };
  const card: Record<'hq' | 'control' | 'jumboPromo' | 'twoProducts' | 'stored' | 'fresh', string> = {} as never;

  type Quote = { quote: { quotedPriceCents: number }; referencePrice: { priceMxnCents: number }; priceBasis: string };
  type Cell = {
    cardId: string;
    availableFinishes: string[];
    countsByFinish: { finish: string; count: number }[];
    totalCount: number;
    variants: { finish: string; count: number; marketReferenceMxnCents: number | null }[];
    separateProducts?: { productId: number; kind: string }[];
  };
  const cell = async (setId: string, cardId: string): Promise<Cell> => {
    const r = await h.api<{ cells: Cell[] }>('GET', `/admin/inventory/master-sets/${setId}`, { token: admin });
    expect(r.status).toBe(200);
    return r.body.cells.find((c) => c.cardId === cardId)!;
  };
  const kindOf = async (productId: number) => (await h.prisma.cardProduct.findUniqueOrThrow({ where: { tcgplayerProductId: productId } })).kind;
  const finishesOf = async (cardId: string) => (await h.prisma.card.findUniqueOrThrow({ where: { id: cardId } })).availableFinishes;
  const audits = (entityId: string) => h.prisma.auditLog.findMany({ where: { action: 'catalog.product_kind_corrected', entityId } });
  const job = () => h.app.get(SchedulerService).process({ name: 'pattern-reclassify' });
  const addPiece = (cardId: string, finish: string, extra: Record<string, unknown> = {}) =>
    h.api<{ id: string }>('POST', '/admin/inventory/items', {
      token: admin,
      json: { cardId, finish, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 100, ...extra },
    });
  const quote = async (cardId: string, finish: string) => {
    const r = await h.api<Quote>('POST', '/buylist/quote', { json: { cardId, finish, productType: 'raw', rawCondition: 'NM' } });
    expect({ finish, status: r.status, body: r.status < 300 ? 'ok' : r.text }).toEqual({ finish, status: r.status, body: 'ok' });
    return r.body;
  };

  async function mkCard(setId: string, name: string, number: string): Promise<string> {
    const c = await h.prisma.card.create({ data: { externalId: `pn-${run}-${cardIds.length}`, setId, name, number, availableFinishes: ['normal'] } });
    cardIds.push(c.id);
    return c.id;
  }
  async function mkProduct(cardId: string, tcgplayerProductId: number, kind: 'set_base' | 'promo', name: string): Promise<string> {
    const cp = await h.prisma.cardProduct.create({ data: { cardId, tcgplayerProductId, kind, name, finishes: ['normal', 'reverse_holo'] } });
    // Lo que ya dejó escrito el barrido diario de precio: una fila por (producto, acabado). 0.18 y 0.33 USD a 18.00.
    for (const [finish, usd, mxn] of [['normal', 18, 324], ['reverse_holo', 33, 594]] as const) {
      await h.prisma.priceReference.create({
        data: { cardId, cardProductId: cp.id, productType: 'raw', gradeKey: 'raw:NM', finish, source: 'tcgcsv_singles', priceUsdCents: usd, fxRate: 18, fxBufferPct: 0, priceMxnCents: mxn, capturedDate: today, refKind: 'market' },
      });
    }
    return cp.id;
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    jest.spyOn(h.app.get(FxService), 'getCurrent').mockResolvedValue({ rate: 18, bufferPct: 0, source: 'banxico', effectiveDate: today.toISOString().slice(0, 10) } as never);
    // el prototipo: `price-ingest` (B9) y el resolver usan instancias distintas del cliente
    const client = TcgcsvCatalogClient.prototype;
    const source = [
      { productId: pid.stored, name: 'League Staff', number: '153/185' },
      { productId: pid.fresh, name: 'Jumbo Ice Cream', number: '091/094' },
    ];
    jest.spyOn(client, 'getProducts').mockImplementation(async (g: number) => (g === group ? source : []));
    jest.spyOn(client, 'getPrices').mockImplementation(async (g: number) =>
      g === group
        ? source.flatMap((p) => [
            { productId: p.productId, subTypeName: 'Normal', marketPrice: 0.18 },
            { productId: p.productId, subTypeName: 'Reverse Holofoil', marketPrice: 0.33 },
          ])
        : [],
    );
    jest.spyOn(client, 'listGroups').mockResolvedValue([]);

    for (const [ext, pptSetId] of [[`pna-${run}`, null], [`pnb-${run}`, String(group)]] as const) {
      const s = await h.prisma.cardSet.create({ data: { externalId: ext, name: `Set promo-nombre ${ext}`, pptSetId } });
      setIds.push(s.id);
    }
    setA = { id: setIds[0], externalId: `pna-${run}` };
    setB = { id: setIds[1], externalId: `pnb-${run}` };

    card.hq = await mkCard(setA.id, 'Pokémon League Headquarters', '192');
    await mkProduct(card.hq, pid.hq, 'promo', 'Pokemon League Headquarters');
    // Testigo: mismos precios, bien clasificada desde siempre.
    card.control = await mkCard(setA.id, 'Cuartel Testigo', '193');
    await mkProduct(card.control, pid.control, 'set_base', 'Cuartel Testigo');
    await h.prisma.card.update({ where: { id: card.control }, data: { availableFinishes: ['normal', 'reverse_holo'] } });
    // Promo de verdad (marca tras « - ») y carta que YA tiene producto de set: ninguno se toca.
    card.jumboPromo = await mkCard(setA.id, 'Mabosstiff ex', '194');
    await mkProduct(card.jumboPromo, pid.jumboPromo, 'promo', 'Mabosstiff ex - Jumbo Card');
    card.twoProducts = await mkCard(setA.id, 'League Staff', '195');
    await mkProduct(card.twoProducts, pid.staffBase, 'set_base', 'League Staff');
    await mkProduct(card.twoProducts, pid.staffExtra, 'promo', 'League Staff');
    // Ruta del resolver: una guardada `promo` y una nueva sin producto.
    card.stored = await mkCard(setB.id, 'League Staff', '153');
    await mkProduct(card.stored, pid.stored, 'promo', 'League Staff');
    card.fresh = await mkCard(setB.id, 'Jumbo Ice Cream', '91');
  });

  afterAll(async () => {
    if (!h) return;
    const items = (await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cardIds } }, select: { id: true } })).map((i) => i.id);
    await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: items } } });
    await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: items } } });
    await h.prisma.auditLog.deleteMany({ where: { action: 'catalog.product_kind_corrected' } });
    await h.prisma.inventoryItem.deleteMany({ where: { id: { in: items } } });
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
    await h.prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
    await h.close();
  });

  it('estado de producción + job del despliegue: la reverse vuelve a la carta, con cantidad, precios y sin tejas PROMO', async () => {
    // La pieza normal que ya estaba en venta, y el síntoma medido.
    const piece = await addPiece(card.hq, 'normal', { listPriceCents: 1500 });
    expect(piece.status).toBe(201);
    const before = await cell(setA.id, card.hq);
    expect(before.variants.map((v) => v.finish)).toEqual(['normal']);
    expect(before.separateProducts?.map((p) => p.productId)).toEqual([pid.hq]);
    expect((await addPiece(card.hq, 'reverse_holo')).status).toBe(422);

    await job();

    expect(await kindOf(pid.hq)).toBe('set_base');
    expect(await finishesOf(card.hq)).toEqual(['normal', 'reverse_holo']);
    expect((await addPiece(card.hq, 'reverse_holo')).status).toBe(201);
    const after = await cell(setA.id, card.hq);
    expect(after.separateProducts).toBeUndefined();
    expect(after.variants.map((v) => [v.finish, v.count, v.marketReferenceMxnCents])).toEqual([
      ['normal', 1, 324],
      ['reverse_holo', 1, 594],
    ]);
    expect(after.countsByFinish).toEqual([
      { finish: 'normal', count: 1 },
      { finish: 'reverse_holo', count: 1 },
    ]);

    // Venta: la ficha pública trae los dos acabados con el mismo precio que la testigo (con las mismas piezas).
    expect((await addPiece(card.control, 'normal', { listPriceCents: 1500 })).status).toBe(201);
    expect((await addPiece(card.control, 'reverse_holo')).status).toBe(201);
    await h.app.get(ListingPriceService).idle();
    const ficha = async (id: string) => {
      const r = await h.api<{ card: { availableFinishes: string[] }; listings: { finish: string; displayPriceCents: number; priceBasis: string; stockCount: number }[] }>('GET', `/catalog/cards/${id}`);
      expect(r.status).toBe(200);
      return { finishes: r.body.card.availableFinishes, sale: r.body.listings.map((l) => [l.finish, l.displayPriceCents, l.priceBasis, l.stockCount]).sort() };
    };
    const mine = await ficha(card.hq);
    // Normal: el precio manual que ya tenía; reverse: el automático (mercado 5.94 ⇒ piso de la curva).
    expect(mine).toEqual({ finishes: ['normal', 'reverse_holo'], sale: [['normal', 1900, 'override', 1], ['reverse_holo', 3100, 'floor', 1]] });
    expect(await ficha(card.control)).toEqual(mine);
    // Compra: el cotizador da lo mismo que a la testigo, en centavos enteros.
    for (const [finish, referenceCents, offer, basis] of [['normal', 324, 100, 'floor'], ['reverse_holo', 594, 178, 'market']] as const) {
      const [a, b] = [await quote(card.hq, finish), await quote(card.control, finish)];
      const money = (q: Quote) => ({ offer: q.quote.quotedPriceCents, reference: q.referencePrice.priceMxnCents, basis: q.priceBasis });
      expect(money(a)).toEqual({ offer, reference: referenceCents, basis });
      expect(money(b)).toEqual(money(a));
    }
  });

  it('no toca el promo real ni la carta que ya tiene producto de set; idempotente y con UNA fila de bitácora', async () => {
    const id = (await h.prisma.cardProduct.findUniqueOrThrow({ where: { tcgplayerProductId: pid.hq } })).id;
    const rows = await audits(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].before).toEqual({ kind: 'promo', availableFinishes: ['normal'] });
    expect(rows[0].after).toMatchObject({ kind: 'set_base', productId: pid.hq, availableFinishes: ['normal', 'reverse_holo'] });
    await job();
    expect(await audits(id)).toHaveLength(1);
    expect(await kindOf(pid.jumboPromo)).toBe('promo');
    expect(await finishesOf(card.jumboPromo)).toEqual(['normal']);
    expect(await kindOf(pid.staffExtra)).toBe('promo');
  });

  it('resolver (refresh-variants): re-clasifica lo guardado y enlaza lo nuevo como carta de set', async () => {
    // El job ya pudo corregir `stored`: se devuelve al estado de producción para probar ESTA ruta sola.
    await h.prisma.cardProduct.update({ where: { tcgplayerProductId: pid.stored }, data: { kind: 'promo' } });
    await h.prisma.card.update({ where: { id: card.stored }, data: { availableFinishes: ['normal'] } });
    const r = await h.api('POST', '/admin/catalog/refresh-variants', { token: admin, json: { setId: setB.externalId } });
    expect(r.status).toBe(200);
    await h.app.get(PriceIngestJobService).run(setB.externalId); // §MOTOR-CARTAS B9: el precio lo pone `price-ingest`
    for (const [cardId, productId] of [[card.stored, pid.stored], [card.fresh, pid.fresh]] as const) {
      expect(await kindOf(productId)).toBe('set_base');
      const c = await cell(setB.id, cardId);
      expect(c.separateProducts).toBeUndefined();
      expect(c.variants.map((v) => [v.finish, v.marketReferenceMxnCents])).toEqual([
        ['normal', 324],
        ['reverse_holo', 594],
      ]);
    }
  });
});
