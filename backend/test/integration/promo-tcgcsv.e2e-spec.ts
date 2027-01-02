/**
 * promo-tcgcsv.e2e-spec.ts — P-PROMOS opción C, 2.ª ronda (ARCHITECTURE §5.12; API_CONTRACT PROMO-B1..B7) contra Postgres REAL
 * (pool de 5) y la app por HTTP. TCGCSV y pokemontcg.io van con dobles OFFLINE (nombres REALES de TCGCSV 24451, medidos
 * 2026-11-07); lo demás (guards, DTO, Prisma, candado consultivo, reconciliador, escritor de precio) es el real.
 *
 *  - Acceso: sin sesión 401, cliente 403. Lista explícita: SOLO 24451 se lista/importa; 22872 y 24722 y cualquier otro ⇒ 404.
 *  - §MOTOR-CARTAS B4: guardia contra la base local (pokemontcg.io no se consulta). Set ya local (semilla `mep` o nombre) ⇒ 409 COVERED.
 *  - Sellos: `(30th Celebration)` se queda en el nombre; `[Staff]`/`(Prerelease)`/`(Winner)` ⇒ producto aparte; otro paréntesis o
 *    corchete ⇒ `unknown_stamp`; campos pasados de tope ⇒ `field_too_long`.
 *  - Atomicidad: fallo a mitad ⇒ 0 filas (503 TCGCSV_IMPORT_FAILED); candado ocupado ⇒ 409 inmediato; N=30 simultáneos con pool 5
 *    ⇒ 1×200, 29×409, 0×5xx; reimportar ⇒ 0 duplicados.
 *  - PROMO-B6 `PRICE_PENDING`; PROMO-B5 sombra POR SET (sync/sync-all/upsertCards de `mep` con set local `tcgcsv:24451` ⇒ 0 nuevas
 *    + aviso + AuditLog), remote-sets y resolver no recorren `tcgcsv:`; el barrido de precios los lee por pptSetId/productId.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { TcgcsvCatalogClient } from '../../src/modules/pricing/providers/tcgcsv-singles.provider';
import { PokemonTcgIoClient } from '../../src/modules/catalog/pokemontcg-io.client';
import { TcgcsvSinglesBulkPriceProvider } from '../../src/modules/pricing/providers/tcgcsv-singles-bulk.provider';
import { CardProductResolverService } from '../../src/modules/catalog/card-product-resolver.service';
import { CatalogSyncService } from '../../src/modules/catalog/catalog-sync.service';
import { SaleDecisionService, hypotheticalRawSaleItem } from '../../src/modules/pricing/sale-decision.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { FinishReconciler } from '../../src/modules/catalog/finish-reconciler.service';
import { PriceIngestJobService } from '../../src/jobs/price-ingest.service';

jest.setTimeout(180_000);

const G = 24451;
const P = {
  meganium: 654594,
  meganiumStaff: 656800,
  pikachu: 713257, // «Pikachu ex - 107 (30th Celebration)»
  paradise: 714597,
  paradiseStaff: 714598,
  enamorus: 730452, // sin precio de mercado
  orphanStaff: 730999, // [Staff] sin base
  mystery: 731000, // corchete desconocido
  pcenter: 731002, // paréntesis desconocido
  sealed: 731001, // sin Number
  tox: 663194,
  toxPre: 663193, // «(Prerelease)»
  pika93: 716741,
  pika93Win: 716740, // «(Winner)»
  longy: 731003, // rareza de 65 caracteres
  pitch: 731004, // «Meganium - 001 (Pitch Black Stamped)» ⇒ event_promo
  miraidonPitch: 731006, // PROMO-B8: sin plana ⇒ carta propia «Miraidon (Pitch Black Stamped)»
  miraidonStaff: 731007, // y su [Staff] cuelga de ella
  slowbroPre: 731008, // PROMO-B8: «(Prerelease)» sin plana ⇒ carta propia
  slowbroStaff: 731009,
  worlds: 731005, // «Paradise Resort - 092 (World Championships 2026)» ⇒ championship
};
const img = (id: number) => `https://tcgplayer-cdn.tcgplayer.com/product/${id}_200w.jpg`;
const prod = (productId: number, name: string, number: string | null, rarity = 'Promo') => ({
  productId,
  name,
  number,
  rarity: number == null ? null : rarity,
  imageUrl: img(productId),
});

const PRODUCTS = [
  prod(P.meganium, 'Meganium - 001', '001'),
  prod(P.meganiumStaff, 'Meganium - 001 [Staff]', '001'),
  prod(P.pikachu, 'Pikachu ex - 107 (30th Celebration)', '107'),
  prod(P.paradise, 'Paradise Resort - 092', '092'),
  prod(P.paradiseStaff, 'Paradise Resort - 092 (World Championships 2026) [Staff]', '092'),
  prod(P.worlds, 'Paradise Resort - 092 (World Championships 2026)', '092'),
  prod(P.miraidonPitch, 'Miraidon - 082 (Pitch Black Stamped)', '082'),
  prod(P.miraidonStaff, 'Miraidon - 082 [Staff]', '082'),
  prod(P.slowbroPre, 'Slowbro - 083 (Prerelease)', '083'),
  prod(P.slowbroStaff, 'Slowbro - 083 [Staff]', '083'),
  prod(P.pitch, 'Meganium - 001 (Pitch Black Stamped)', '001'),
  prod(P.enamorus, 'Enamorus - 113', '113', 'Uncommon'),
  prod(P.orphanStaff, 'Orphan - 300 [Staff]', '300'),
  prod(P.mystery, 'Foo - 200 [Mystery Stamp]', '200'),
  prod(P.pcenter, 'Alakazam - 009 (Mystery Paren)', '009'),
  prod(P.sealed, 'Mega Evolution Promo Pack', null),
  prod(P.tox, 'Toxtricity - 017', '017'),
  prod(P.toxPre, 'Toxtricity - 017 (Prerelease)', '017'),
  prod(P.pika93, 'Pikachu - 093', '093'),
  prod(P.pika93Win, 'Pikachu - 093 (Winner)', '093'),
  prod(P.longy, 'Longy - 300', '300', 'R'.repeat(65)),
];
const price = (productId: number, subTypeName: string, marketPrice: number | null) => ({ productId, subTypeName, marketPrice });
const PRICES_BY_GROUP: Record<number, ReturnType<typeof price>[]> = {
  [G]: [
    price(P.meganium, 'Holofoil', 1.5),
    price(P.meganiumStaff, 'Holofoil', 4),
    price(P.pikachu, 'Holofoil', 25),
    price(P.paradise, 'Normal', 2),
    price(P.paradiseStaff, 'Normal', 9.99),
    price(P.enamorus, 'Normal', null), // existe la fila pero sin mercado
    price(P.orphanStaff, 'Holofoil', 3),
    price(P.tox, 'Holofoil', 1),
    price(P.toxPre, 'Holofoil', 2),
    price(P.pika93, 'Holofoil', 3),
    price(P.pika93Win, 'Holofoil', 8),
    price(P.longy, 'Normal', 1),
    price(P.worlds, 'Normal', 5),
    price(P.miraidonPitch, 'Holofoil', 6),
    price(P.miraidonStaff, 'Holofoil', 7),
    price(P.slowbroPre, 'Holofoil', 2),
    price(P.slowbroStaff, 'Holofoil', 3),
    price(P.pitch, 'Holofoil', 12),
  ],
};

class FakeTcgcsv {
  groups = [
    { groupId: G, name: 'ME: Mega Evolution Promo', publishedOn: '2025-09-26T00:00:00' },
    { groupId: 22872, name: 'SV: Scarlet & Violet Promo Cards' },
    { groupId: 24722, name: 'Zz Otro Grupo' },
  ];
  prices = PRICES_BY_GROUP;
  fail = false;
  failProducts = false;
  /** Espera en la descarga: hace que N peticiones lleguen JUNTAS a la transacción. */
  delayMs = 0;
  async listGroups() {
    if (this.fail) throw new Error('tcgcsv down');
    return this.groups;
  }
  async getCardProducts(groupId: number) {
    if (this.fail || this.failProducts) throw new Error('tcgcsv down');
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    return groupId === G ? PRODUCTS : [];
  }
  async getProducts(groupId: number) {
    return groupId === G ? PRODUCTS.map((p) => ({ productId: p.productId, name: p.name, number: p.number })) : [];
  }
  async getPrices(groupId: number) {
    return this.prices[groupId] ?? [];
  }
}

class FakePtcg {
  sets: { id: string; name: string; series?: string; releaseDate?: string; printedTotal?: number }[] = [];
  cards: Record<string, unknown[]> = {};
  down = false;
  async getSets() {
    if (this.down) throw new Error('pokemontcg.io down');
    return this.sets;
  }
  /** El import usa la lista acotada (reintentos/caché viven en el cliente real). */
  async getSetsBounded() {
    return this.getSets();
  }
  async getCardsBySet(setId: string) {
    const data = this.cards[setId] ?? [];
    return { data, page: 1, pageSize: 250, count: data.length, totalCount: data.length };
  }
}

const codeOf = (r: { body: any }) => r.body?.error?.code ?? r.body?.code;

describe('E2E — P-PROMOS opción C (2.ª ronda): import de cartas desde un grupo de TCGCSV (PROMO-B1..B7)', () => {
  let h: E2EHarness;
  let admin: string;
  let customer: string;
  const tcgcsv = new FakeTcgcsv();
  const ptcg = new FakePtcg();
  const run = randomUUID().slice(0, 8);
  const SET_EXT = `tcgcsv:${G}`;
  const otherExt = `zzother-${run}`;

  const setRow = () => h.prisma.cardSet.findUnique({ where: { externalId: SET_EXT } });
  const cardsOfSet = async () => h.prisma.card.findMany({ where: { set: { externalId: SET_EXT } }, orderBy: { number: 'asc' } });
  const productsOfSet = () => h.prisma.cardProduct.findMany({ where: { sourceGroupId: G }, orderBy: { tcgplayerProductId: 'asc' } });
  // §MOTOR-CARTAS B9: el import pone la estructura; el precio llega con `price-ingest`, que aquí corre justo después.
  const importG = async (token = admin) => {
    const res = await h.api<any>('POST', '/admin/catalog/import-tcgcsv-set', { token, json: { groupId: G } });
    if (res.status === 200) await h.app.get(PriceIngestJobService).run(SET_EXT);
    return res;
  };
  /** 0 filas: ni set, ni cartas, ni productos, ni precios, ni bitácora del import. */
  const expectNothingWritten = async () => {
    expect(await setRow()).toBeNull();
    expect(await h.prisma.card.count({ where: { externalId: { startsWith: 'tcgcsv:' } } })).toBe(0);
    expect(await h.prisma.cardProduct.count({ where: { sourceGroupId: G } })).toBe(0);
    expect(await h.prisma.priceReference.count({ where: { card: { externalId: { startsWith: 'tcgcsv:' } } } })).toBe(0);
    expect(await h.prisma.auditLog.count({ where: { action: 'catalog.tcgcsv_import' } })).toBe(0);
  };

  /** §MOTOR-CARTAS B2: las pruebas del camino pokemontcg.io corren con el dial de reversa, por el PUT real. */
  const catalogSource = async (value: 'tcgcsv' | 'pokemontcg_first') =>
    expect((await h.api('PUT', '/admin/settings', { token: admin, json: { catalogSource: value } })).status).toBe(200);

  async function wipe() {
    const sets = await h.prisma.cardSet.findMany({
      where: { externalId: { in: [SET_EXT, 'tcgcsv:22872', 'tcgcsv:24722', 'tcgcsv:424242', 'mep', otherExt] } },
      select: { id: true },
    });
    const setIds = sets.map((s) => s.id);
    const cards = await h.prisma.card.findMany({ where: { setId: { in: setIds } }, select: { id: true } });
    const cardIds = cards.map((c) => c.id);
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.stampedProductCandidate.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
    await h.prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
    await h.prisma.auditLog.deleteMany({ where: { action: { in: ['catalog.tcgcsv_import', 'catalog.tcgcsv_shadowed'] } } });
  }

  beforeAll(async () => {
    h = await E2EHarness.create((b) =>
      b.overrideProvider(TcgcsvCatalogClient).useValue(tcgcsv).overrideProvider(PokemonTcgIoClient).useValue(ptcg),
    );
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    await wipe();
  });

  afterAll(async () => {
    if (h) {
      // `POST sync-all` (PROMO-B5) es fire-and-forget y termina con el recalculo de la liga (tx sobre PromoCollectionLink):
      // sin esperarlo, el `wipe` choca con el (FK `PriceReference_cardId_fkey` o `deadlock detected`). Preexistente a 44d0d609.
      await (h.app.get(CatalogSyncService) as CatalogSyncService).awaitSyncAll(60_000).catch(() => undefined);
      await wipe();
      await h.close();
    }
  });

  it('acceso: sin sesión 401, cliente 403 en los dos endpoints', async () => {
    expect((await h.api('GET', '/admin/catalog/tcgcsv-groups')).status).toBe(401);
    expect((await h.api('GET', '/admin/catalog/tcgcsv-groups', { token: customer })).status).toBe(403);
    expect((await h.api('POST', '/admin/catalog/import-tcgcsv-set', { token: customer, json: { groupId: G } })).status).toBe(403);
    expect(await setRow()).toBeNull();
  });

  it('PRM2-3: `vault_operator` recibe 403 en los dos endpoints de import (y 0 filas)', async () => {
    const operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    expect((await h.api('GET', '/admin/catalog/tcgcsv-groups', { token: operator })).status).toBe(403);
    expect((await h.api('POST', '/admin/catalog/import-tcgcsv-set', { token: operator, json: { groupId: G } })).status).toBe(403);
    expect(await setRow()).toBeNull();
  });

  it('lista explícita: GET lista SOLO 24451 (con productCount); 22872, 24722 y desconocidos ⇒ 404; basura ⇒ 400', async () => {
    const list = await h.api<any[]>('GET', '/admin/catalog/tcgcsv-groups', { token: admin });
    expect(list.status).toBe(200);
    expect(list.body).toEqual([
      { groupId: G, name: 'ME: Mega Evolution Promo', publishedOn: '2025-09-26T00:00:00', imported: false, productCount: 20, cardCount: 0 },
    ]);
    tcgcsv.failProducts = true;
    try {
      const degraded = await h.api<any[]>('GET', '/admin/catalog/tcgcsv-groups', { token: admin });
      expect(degraded.body[0]).toMatchObject({ groupId: G, productCount: null });
    } finally {
      tcgcsv.failProducts = false;
    }
    for (const groupId of [22872, 24722, 424242]) {
      const r = await h.api<any>('POST', '/admin/catalog/import-tcgcsv-set', { token: admin, json: { groupId } });
      expect(r.status).toBe(404);
      expect(codeOf(r)).toBe('TCGCSV_GROUP_UNKNOWN');
    }
    for (const bad of [{ groupId: 'x' }, { groupId: 1.5 }, {}]) {
      expect((await h.api('POST', '/admin/catalog/import-tcgcsv-set', { token: admin, json: bad })).status).toBe(400);
    }
    expect(await h.prisma.cardSet.count({ where: { externalId: { in: ['tcgcsv:22872', 'tcgcsv:24722', 'tcgcsv:424242'] } } })).toBe(0);
  });

  it('§MOTOR-CARTAS B4: pokemontcg.io caído ya no frena el import (guardia local, 0 llamadas)', async () => {
    ptcg.down = true;
    const spy = jest.spyOn(ptcg, 'getSets');
    try {
      expect((await importG()).status).toBe(200);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      ptcg.down = false;
      spy.mockRestore();
      await wipe();
    }
  });

  it('PROMO-B4 (§MOTOR-CARTAS B4): el set ya está en la base (por la semilla `mep` o por nombre) ⇒ 409 TCGCSV_GROUP_COVERED y 0 filas', async () => {
    for (const local of [
      { externalId: 'mep', name: 'Otro nombre' },
      { externalId: otherExt, name: 'Mega Evolution Promo' },
    ]) {
      await h.prisma.cardSet.create({ data: local });
      try {
        const r = await importG();
        expect(r.status).toBe(409);
        expect(codeOf(r)).toBe('TCGCSV_GROUP_COVERED');
        await expectNothingWritten();
      } finally {
        await h.prisma.cardSet.delete({ where: { externalId: local.externalId } });
      }
    }
  });

  it('TCGCSV caído ⇒ 502 y no se escribe nada', async () => {
    tcgcsv.fail = true;
    try {
      const r = await importG();
      expect(r.status).toBe(502);
      await expectNothingWritten();
    } finally {
      tcgcsv.fail = false;
    }
  });

  it('candado ocupado ⇒ 409 TCGCSV_IMPORT_IN_PROGRESS inmediato (sin esperar) y 0 filas', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holder = h.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tcgcsv-import'), ${G}::int)`;
        locked();
        await held;
      },
      { timeout: 60_000 },
    );
    await isLocked;
    try {
      const t0 = Date.now();
      const r = await importG();
      expect(r.status).toBe(409);
      expect(codeOf(r)).toBe('TCGCSV_IMPORT_IN_PROGRESS');
      expect(Date.now() - t0).toBeLessThan(3000);
      await expectNothingWritten();
    } finally {
      release();
      await holder;
    }
  });

  it('atomicidad: un fallo a mitad del import ⇒ rollback total (0 filas) y 503 TCGCSV_IMPORT_FAILED', async () => {
    // §MOTOR-CARTAS B9: el import ya no escribe precios; el fallo se inyecta en el último paso de la MISMA transacción.
    let calls = 0;
    const spy = jest.spyOn(h.app.get(FinishReconciler), 'reconcile').mockImplementation(async () => {
      calls += 1;
      throw new Error('boom a mitad');
    });
    try {
      const r = await importG();
      expect(r.status).toBe(503);
      expect(codeOf(r)).toBe('TCGCSV_IMPORT_FAILED');
      expect(calls).toBe(1); // las cartas y productos ya estaban escritos en la transacción
      await expectNothingWritten();
    } finally {
      spy.mockRestore();
    }
  });

  it('PROMO-B1/B2/B7: importar 24451 crea cartas con imagen y precio; los sellos son producto aparte; lo dudoso se reporta', async () => {
    const r = await importG();
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['created', 'noPrice', 'setId', 'skipped', 'stamped', 'updated']);
    const set = (await setRow())!;
    expect(r.body).toMatchObject({ setId: set.id, created: 8, updated: 0, stamped: 8, noPrice: 1 });
    expect([...r.body.skipped].sort((a: any, b: any) => a.productId - b.productId)).toEqual(
      [
        { productId: P.orphanStaff, name: 'Orphan - 300 [Staff]', reason: 'no_base' },
        { productId: P.mystery, name: 'Foo - 200 [Mystery Stamp]', reason: 'unknown_stamp' },
        { productId: P.pcenter, name: 'Alakazam - 009 (Mystery Paren)', reason: 'unknown_stamp' },
        { productId: P.sealed, name: 'Mega Evolution Promo Pack', reason: 'no_number' },
        { productId: P.longy, name: 'Longy - 300', reason: 'field_too_long' },
      ].sort((a, b) => a.productId - b.productId),
    );
    expect(set).toMatchObject({ name: 'ME: Mega Evolution Promo', pptSetId: String(G), tcgcsvGroupId: G, releaseDate: '2025/09/26' });

    // B1: Pikachu 107 con paréntesis, imagen grande y precio de mercado.
    const pika = await h.prisma.card.findUniqueOrThrow({ where: { externalId: `tcgcsv:${P.pikachu}` } });
    expect(pika).toMatchObject({ name: 'Pikachu ex (30th Celebration)', number: '107', tcgplayerId: String(P.pikachu), rarity: 'Promo' });
    expect(pika.imageSmallUrl).toBe(img(P.pikachu));
    expect(pika.imageLargeUrl).toBe(`https://tcgplayer-cdn.tcgplayer.com/product/${P.pikachu}_in_1000x1000.jpg`);
    expect(pika.availableFinishes).toEqual(['holofoil']);
    const ref = await h.prisma.priceReference.findFirstOrThrow({ where: { cardId: pika.id, finish: 'holofoil' } });
    expect(ref).toMatchObject({ source: 'tcgcsv_singles', refKind: 'market', priceUsdCents: 2500 });

    // B2: sellos = CardProduct stamped de su base única (no cartas con «[Staff]»/«(Prerelease)»/«(Winner)»).
    const cards = await cardsOfSet();
    expect(cards.map((c) => c.number)).toEqual(['001', '017', '082', '083', '092', '093', '107', '113']);
    expect(cards.filter((c) => /[[(](?!30th)/.test(c.name)).map((c) => c.name).sort()).toEqual(['Miraidon (Pitch Black Stamped)', 'Slowbro (Prerelease)']);
    const stampOf = async (pid: number) => h.prisma.cardProduct.findUniqueOrThrow({ where: { tcgplayerProductId: pid } });
    const byNum = (n: string) => cards.find((c) => c.number === n)!;
    expect(await stampOf(P.paradiseStaff)).toMatchObject({ cardId: byNum('092').id, kind: 'stamped', stampType: 'staff', stampLabel: 'Staff', sourceGroupId: G });
    // PROMO-B8: sin plana ⇒ carta propia set_base; su [Staff] cuelga de ella.
    expect(await stampOf(P.miraidonPitch)).toMatchObject({ cardId: byNum('082').id, kind: 'set_base', stampType: null });
    expect(await stampOf(P.miraidonStaff)).toMatchObject({ cardId: byNum('082').id, kind: 'stamped', stampType: 'staff' });
    expect(await stampOf(P.slowbroPre)).toMatchObject({ cardId: byNum('083').id, kind: 'set_base' });
    expect(await stampOf(P.slowbroStaff)).toMatchObject({ cardId: byNum('083').id, kind: 'stamped', stampType: 'staff' });
    expect(await stampOf(P.worlds)).toMatchObject({ cardId: byNum('092').id, kind: 'stamped', stampType: 'championship', stampLabel: 'World Championships 2026' });
    expect(await stampOf(P.pitch)).toMatchObject({ cardId: byNum('001').id, kind: 'stamped', stampType: 'event_promo', stampLabel: 'Pitch Black Stamped' });
    expect(await stampOf(P.toxPre)).toMatchObject({ cardId: byNum('017').id, kind: 'stamped', stampType: 'prerelease', stampLabel: 'Prerelease' });
    expect(await stampOf(P.pika93Win)).toMatchObject({ cardId: byNum('093').id, kind: 'stamped', stampType: 'championship', stampLabel: 'Winner' });
    const staff = await stampOf(P.paradiseStaff);
    expect((await h.prisma.priceReference.findFirstOrThrow({ where: { cardProductId: staff.id } })).priceUsdCents).toBe(999);
    expect(byNum('092').availableFinishes).toEqual(['normal']);
    const prods = await productsOfSet();
    expect(prods.filter((p) => p.kind === 'set_base')).toHaveLength(8);
    expect(prods.filter((p) => p.kind === 'stamped')).toHaveLength(8);
    // Lo omitido NO existe.
    const omitted = [P.orphanStaff, P.mystery, P.pcenter, P.sealed, P.longy];
    expect(await h.prisma.cardProduct.count({ where: { tcgplayerProductId: { in: omitted } } })).toBe(0);
    expect(await h.prisma.card.count({ where: { externalId: { in: omitted.map((x) => `tcgcsv:${x}`) } } })).toBe(0);
    // Bitácora DENTRO de la transacción, con actor.
    const audit = await h.prisma.auditLog.findFirst({ where: { action: 'catalog.tcgcsv_import', entityId: set.id } });
    expect(audit?.after).toMatchObject({ groupId: G, created: 8, stamped: 8, noPrice: 1, skipped: 5 });
    expect(audit?.actorUserId).toBeTruthy();
    const list = await h.api<any[]>('GET', '/admin/catalog/tcgcsv-groups', { token: admin });
    expect(list.body.find((g) => g.groupId === G)).toMatchObject({ imported: true, cardCount: 8, productCount: 20 });
  });

  it('PROMO-B3: reimportar ⇒ 0 duplicados, 0 filas de precio nuevas', async () => {
    const before = { cards: await cardsOfSet(), prods: await productsOfSet(), refs: await h.prisma.priceReference.count({ where: { card: { set: { externalId: SET_EXT } } } }) };
    const again = await importG();
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ created: 0, updated: 8, stamped: 8, noPrice: 1 });
    expect((await cardsOfSet()).map((c) => c.id)).toEqual(before.cards.map((c) => c.id));
    expect((await productsOfSet()).map((p) => p.id)).toEqual(before.prods.map((p) => p.id));
    expect(await h.prisma.priceReference.count({ where: { card: { set: { externalId: SET_EXT } } } })).toBe(before.refs);
    expect(await h.prisma.cardSet.count({ where: { externalId: SET_EXT } })).toBe(1);
  });

  it('PROMO-B3 (estrés): N=30 importaciones simultáneas desde cero con pool 5 ⇒ 1×200, 29×409, 0×5xx y 0 duplicados', async () => {
    await wipe();
    tcgcsv.delayMs = 400; // todas llegan juntas a la transacción
    try {
      const all = await Promise.all(Array.from({ length: 30 }, () => importG()));
      const count = (st: number) => all.filter((x) => x.status === st).length;
      expect({ ok: count(200), conflict: count(409), other: all.filter((x) => ![200, 409].includes(x.status)).map((x) => x.status) }).toEqual({
        ok: 1,
        conflict: 29,
        other: [],
      });
      expect(all.filter((x) => x.status === 409).every((x) => codeOf(x) === 'TCGCSV_IMPORT_IN_PROGRESS')).toBe(true);
    } finally {
      tcgcsv.delayMs = 0;
    }
    expect((await cardsOfSet()).length).toBe(8);
    expect((await productsOfSet()).length).toBe(16);
    expect(await h.prisma.cardSet.count({ where: { externalId: SET_EXT } })).toBe(1);
  });

  it('PROMO-B6: la carta sin precio se crea y su venta es PRICE_PENDING; la que tiene precio sí se decide', async () => {
    const decider = h.app.get(SaleDecisionService);
    const dials = await h.app.get(SettingsService).getIvaDials();
    const item = async (productId: number, finish: 'normal' | 'holofoil') => {
      const card = await h.prisma.card.findUniqueOrThrow({ where: { externalId: `tcgcsv:${productId}` }, include: { set: true } });
      return hypotheticalRawSaleItem({ id: randomUUID(), folio: 'PROMO-TEST', card, finish, language: 'en', cardProductId: null });
    };
    const priced = await decider.decide(await item(P.pikachu, 'holofoil'), dials);
    expect(priced.unitPriceCents).toBeGreaterThan(0);
    await expect(decider.decide(await item(P.enamorus, 'normal'), dials)).rejects.toMatchObject({ code: 'PRICE_PENDING', status: 422 });
    const enamorus = await h.prisma.card.findUniqueOrThrow({ where: { externalId: `tcgcsv:${P.enamorus}` } });
    expect(await h.prisma.priceReference.count({ where: { cardId: enamorus.id } })).toBe(0);
    expect(enamorus.availableFinishes).toEqual(['normal']);
  });

  it('QA-PRM-PEND: carta importada sin precio CON pieza en stock (sin publicar) ⇒ ficha pricePending:true; con precio ⇒ false', async () => {
    const mk = async (productId: number, finish: 'normal' | 'holofoil') => {
      const card = await h.prisma.card.findUniqueOrThrow({ where: { externalId: `tcgcsv:${productId}` } });
      await h.prisma.inventoryItem.create({
        data: {
          folio: `PEND-${run}-${productId}`, cardId: card.id, productType: 'raw', rawCondition: 'NM', finish,
          ownerType: 'platform', status: 'in_stock', acquisitionType: 'compra', acquisitionCostCents: 1000,
        },
      });
      return card.id;
    };
    try {
      const noPriceId = await mk(P.enamorus, 'normal');
      const ficha = await h.api<any>('GET', `/catalog/cards/${noPriceId}`);
      expect(ficha.status).toBe(200);
      expect(ficha.body.listings).toEqual([]);
      expect(ficha.body.pricePending).toBe(true);
      expect(JSON.stringify(ficha.body)).not.toMatch(/acquisition|costCents|"cost|margin/i);
      const pricedId = await mk(P.pikachu, 'holofoil');
      const priced = await h.api<any>('GET', `/catalog/cards/${pricedId}`);
      expect(priced.body.pricePending).toBe(false);
    } finally {
      await h.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: `PEND-${run}-` } } });
    }
  });

  it('PROMO-B5: remote-sets (remoto y degradado) no lista `tcgcsv:`; sync-all no toca estos sets', async () => {
    const snapshot = async () => JSON.stringify([(await cardsOfSet()).map((c) => [c.id, c.name, c.number, c.imageLargeUrl]), (await productsOfSet()).map((p) => [p.id, p.kind, p.cardId])]);
    const before = await snapshot();
    // Modo `tcgcsv` (default): lista LOCAL, sin los sets de promos TCGCSV y sin modo degradado.
    const local = await h.api<any>('GET', '/admin/catalog/remote-sets', { token: admin });
    expect([local.body.degraded, local.body.source]).toEqual([false, 'local']);
    expect(local.body.data.some((s: any) => s.id.startsWith('tcgcsv:'))).toBe(false);
    await catalogSource('pokemontcg_first');
    ptcg.sets = [{ id: 'zzremote', name: 'Zz Remote', releaseDate: '2026/01/01', printedTotal: 1 }];
    const remote = await h.api<any>('GET', '/admin/catalog/remote-sets', { token: admin });
    expect(remote.status).toBe(200);
    expect(remote.body.data.map((s: any) => s.id)).toEqual(['zzremote']);
    ptcg.down = true;
    try {
      const degraded = await h.api<any>('GET', '/admin/catalog/remote-sets', { token: admin });
      expect(degraded.body.degraded).toBe(true);
      expect(degraded.body.data.some((s: any) => s.id.startsWith('tcgcsv:'))).toBe(false);
    } finally {
      ptcg.down = false;
    }
    ptcg.sets = [];
    const all = await h.api<any>('POST', '/admin/catalog/sync-all', { token: admin, json: { force: true } });
    expect(all.status).toBe(202);
    expect(all.body.setsQueued).toBe(0);
    expect(await snapshot()).toBe(before);
    // §MOTOR-CARTAS B7: el id `tcgcsv:<n>` se acepta, pero el resolver sigue sin recorrer un set de PROMOS.
    const rv = await h.api<any>('POST', '/admin/catalog/refresh-variants', { token: admin, json: { setId: SET_EXT } });
    expect(rv.status).toBeLessThan(300);
    expect(rv.body.cardsProcessed).toBe(0);
    expect(await snapshot()).toBe(before);
    const queue: string[] = await (h.app.get(CatalogSyncService) as any).localSetExternalIdsWithCards();
    expect(queue.some((id) => id.startsWith('tcgcsv:'))).toBe(false);
    await catalogSource('tcgcsv');
  });

  it('PROMO-B5: el resolver de variantes NO recorre un set `tcgcsv:` (un `stamped` no pasa a `promo`)', async () => {
    const set = (await setRow())!;
    const before = await productsOfSet();
    expect(await h.app.get(CardProductResolverService).resolveCardProductsForSet(set.id)).toBeNull();
    const after = await productsOfSet();
    expect(after.map((p) => [p.id, p.kind, p.stampType, p.cardId, p.finishes])).toEqual(before.map((p) => [p.id, p.kind, p.stampType, p.cardId, p.finishes]));
  });

  it('PROMO-B5 (sombra POR SET): `sync`, `sync-all` y `upsertCards` de `mep` con el set local `tcgcsv:24451` ⇒ 0 cartas nuevas + aviso + AuditLog', async () => {
    const setBody = { id: 'mep', name: 'Mega Evolution Promo', series: 'Mega Evolution', releaseDate: '2026/11/01', printedTotal: 2 };
    ptcg.sets = [setBody];
    // Cartas SIN producto TCGplayer reconocible: la sombra no depende de URLs.
    ptcg.cards['mep'] = [
      { id: 'mep-1', name: 'Meganium', number: '1', set: setBody },
      { id: 'mep-2', name: 'Otra', number: '2', set: setBody },
    ];
    await catalogSource('pokemontcg_first');
    const snap = async () => JSON.stringify([(await cardsOfSet()).map((c) => [c.id, c.name]), (await productsOfSet()).map((p) => [p.id, p.cardId])]);
    const before = await snap();
    await h.prisma.auditLog.deleteMany({ where: { action: 'catalog.sync_claim', entityId: 'mep' } }); // AE-3: 1 sync por set cada 10 min; estado propio de la prueba
    const r = await h.api<any>('POST', '/admin/catalog/sync', { token: admin, json: { setId: 'mep' } });
    expect(r.status).toBe(202);
    expect(r.body.shadowed).toEqual(['mep']);
    expect(r.body.setsQueued).toBe(0);
    expect(await h.prisma.card.count({ where: { externalId: { in: ['mep-1', 'mep-2'] } } })).toBe(0);
    expect(await h.prisma.cardSet.count({ where: { externalId: 'mep' } })).toBe(0); // ni siquiera el CardSet
    // sync-all (importSet) y upsertCards directo: tampoco.
    const svc = h.app.get(CatalogSyncService) as any;
    expect(await svc.importSet(setBody, { force: true })).toMatchObject({ outcome: 'noop', cardsUpserted: 0, shadowedBy: { ptcgSetId: 'mep', groupId: G } });
    // `upsertCards` directo sobre una fila local `mep` (p. ej. preexistente): tampoco crea nada.
    const mepRow = await h.prisma.cardSet.create({ data: { externalId: 'mep', name: 'Mega Evolution Promo' } });
    expect(await svc.upsertCards(ptcg.cards['mep'], mepRow.id)).toBe(0);
    expect(await h.prisma.card.count({ where: { externalId: { in: ['mep-1', 'mep-2'] } } })).toBe(0);
    expect(await snap()).toBe(before);
    const shadow = await h.prisma.auditLog.findMany({ where: { action: 'catalog.tcgcsv_shadowed' } });
    expect(shadow.length).toBeGreaterThanOrEqual(1);
    expect(shadow[0].after).toMatchObject({ pokemontcgIoSetId: 'mep', tcgcsvGroupId: G });
    // Un set de pokemontcg.io SIN relación sigue sincronizando normal.
    const other = { id: otherExt, name: 'Zz Other', series: 'Zz', releaseDate: '2026/02/02', printedTotal: 1 };
    ptcg.cards[otherExt] = [{ id: `${otherExt}-1`, name: 'Algo', number: '1', set: other }];
    await h.prisma.auditLog.deleteMany({ where: { action: 'catalog.sync_claim', entityId: otherExt } });
    const ok = await h.api<any>('POST', '/admin/catalog/sync', { token: admin, json: { setId: otherExt } });
    expect(ok.status).toBe(202);
    // AE-3: el mismo set otra vez dentro de 10 min (también con force) ⇒ 429 RATE_LIMITED propio de `sync`.
    for (const force of [false, true]) {
      const again = await h.api<any>('POST', '/admin/catalog/sync', { token: admin, json: { setId: otherExt, force } });
      expect(again.status).toBe(429);
    }
    expect(ok.body.shadowed).toBeUndefined();
    expect(await h.prisma.card.count({ where: { externalId: `${otherExt}-1` } })).toBe(1);
    ptcg.sets = [];
    await catalogSource('tcgcsv');
  });

  it('NO MEDIDO: el barrido de precios resuelve estos sets por pptSetId y escribe por productId (también el sello)', async () => {
    const set = (await setRow())!;
    tcgcsv.prices = {
      [G]: PRICES_BY_GROUP[G].map((p) =>
        p.productId === P.pikachu ? { ...p, marketPrice: 31 } : p.productId === P.paradiseStaff ? { ...p, marketPrice: 12.5 } : p,
      ),
    };
    try {
      const res = await h.app.get(TcgcsvSinglesBulkPriceProvider).fetchPricesForSet({ set });
      expect(res.requestOk).toBe(true);
      expect(res.setUnresolved).toBeUndefined();
      const byProduct = new Map(res.rows.map((x) => [x.externalId, x]));
      expect(byProduct.get(`tcgcsv:${P.pikachu}`)).toMatchObject({ finish: 'holofoil', marketCents: 3100 });
      const staff = await h.prisma.cardProduct.findUniqueOrThrow({ where: { tcgplayerProductId: P.paradiseStaff } });
      expect(res.rows.find((x) => x.cardProductId === staff.id)).toMatchObject({ marketCents: 1250 });
      expect(res.rows.some((x) => x.externalId === `tcgcsv:${P.enamorus}`)).toBe(false);
    } finally {
      tcgcsv.prices = PRICES_BY_GROUP;
    }
  });
});
