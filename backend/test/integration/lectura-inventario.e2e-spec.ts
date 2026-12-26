/**
 * lectura-inventario.e2e-spec.ts — 🔒💰 §LECTURA-2 lote A (API_CONTRACT_LECTURA_2 §8, L2-1..L2-10) por HTTP contra Postgres REAL.
 * Sin mocks de guards, pipes, filtro ni Prisma. Todo lo sembrado cuelga de sets `INV-L2 …` (prefijo `l2-inv-`) y se borra al final.
 * Los cuadres «sin filtros» (L2-4) se miden contra el panel sobre la MISMA base, así que no dependen de lo que dejen otras suites.
 */
import { randomUUID } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { monitorEventLoopDelay } from 'perf_hooks';
import { join } from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { cleanupSales, mkOrder, mx, seedSales, SID } from './helpers/sales-db';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { buildGroups, LIGHT_SELECT } from '../../src/modules/lectura/lectura-inventario';
import { LecturaInventarioService } from '../../src/modules/lectura/lectura-inventario.service';
import { todayMx } from '../../src/modules/sales-analytics/sales-period';
import { mxDayStart } from '../../src/modules/spend-alerts/mx-day';

jest.setTimeout(300_000);

const KEYS_FIXTURE = join(__dirname, 'fixtures', 'lectura-keys.json');
const PREFIX = 'l2-inv-';
let ipSeq = 0;
const freshIp = () => `198.51.${101 + Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

function keyPaths(v: unknown, prefix = '', acc = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keyPaths(x, `${prefix}[]`, acc));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      acc.add(`${prefix}.${k}`);
      keyPaths(x, `${prefix}.${k}`, acc);
    }
  }
  return acc;
}

const daysAgoAt = (days: number, hh: number, mm = 0) => {
  const d = new Date(mxDayStart(todayMx(new Date())).getTime() - days * 864e5);
  return mx(todayMx(new Date(d.getTime() + 12 * 3600e3)), hh, mm);
};

describe('E2E — §LECTURA-2 lote A: inventario', () => {
  let h: E2EHarness;
  let adminJwt: string;
  let customerId: string;
  let reader: string;
  const tokenIds: string[] = [];
  let seq = 0;

  type Row = Record<string, any>;

  async function mkSet(tag: string) {
    return h.prisma.cardSet.create({ data: { id: randomUUID(), externalId: `${PREFIX}${tag}-${Date.now()}`, name: `INV-L2 ${tag}` } });
  }
  async function mkCard(setId: string, name: string, number = String(++seq)) {
    return h.prisma.card.create({ data: { id: randomUUID(), externalId: `${PREFIX}${randomUUID()}`, setId, name, number } });
  }
  async function mkPiece(cardId: string, over: Record<string, unknown> = {}) {
    return h.prisma.inventoryItem.create({
      data: {
        folio: `L2-INV-${randomUUID()}`,
        cardId,
        productType: 'raw',
        rawCondition: 'NM',
        acquisitionType: 'compra',
        acquisitionCostCents: 1000,
        status: 'listed',
        ...over,
      } as never,
    });
  }
  async function mkReference(cardId: string, priceMxnCents: number) {
    await h.prisma.priceReference.create({
      data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'manual', priceMxnCents, capturedDate: new Date(todayMx(new Date())), isManualOverride: true, refKind: 'market' },
    });
  }

  const inv = async (qs = '') => {
    const res = await h.api('GET', `/lectura/inventario${qs ? `?${qs}` : ''}`, { token: reader, headers: { 'x-forwarded-for': freshIp() } });
    return res;
  };
  const ok = async (qs = '') => {
    const res = await inv(qs);
    expect([qs, res.status]).toEqual([qs, 200]);
    return res.body as { totalFilas: number; siguienteCursor: string | null; filas: Row[]; totales: any; dia: string };
  };
  const bySet = (name: string, extra = '') => `texto=${encodeURIComponent(name)}&limit=100${extra ? `&${extra}` : ''}`;

  async function cleanup() {
    const cards = (await h.prisma.card.findMany({ where: { externalId: { startsWith: PREFIX } }, select: { id: true } })).map((c) => c.id);
    const items = (await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cards } }, select: { id: true } })).map((i) => i.id);
    await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: items } } });
    await h.prisma.orderItem.deleteMany({ where: { inventoryItemId: { in: items } } });
    await h.prisma.order.deleteMany({ where: { orderNumber: { startsWith: 'L2-INV-' } } });
    await h.prisma.inventoryItem.deleteMany({ where: { id: { in: items } } });
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cards } } });
    await h.prisma.cardProduct.deleteMany({ where: { cardId: { in: cards } } });
    await h.prisma.costFloorSku.deleteMany({ where: { skuKey: { in: cards.map((c) => `${c}|raw|normal|en|`) } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cards } } });
    await h.prisma.cardSet.deleteMany({ where: { externalId: { startsWith: PREFIX } } });
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    adminJwt = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    customerId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email }, select: { id: true } })).id;
    await h.prisma.marketingApiToken.updateMany({ where: { scope: 'finance-reader', revokedAt: null }, data: { revokedAt: new Date() } });
    const r = await h.api('POST', '/admin/lectura/tokens', { token: adminJwt, json: { label: 'e2e inventario' } });
    expect(r.status).toBe(201);
    reader = r.body.token;
    tokenIds.push(r.body.id);
    await cleanup();
  });

  afterAll(async () => {
    if (!h) return;
    await cleanup();
    await h.prisma.auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: { in: tokenIds } } });
    await h.prisma.marketingApiToken.deleteMany({ where: { id: { in: tokenIds } } });
    await h.close();
  });

  it('L2-1: mas_vendido devuelve `limit` cartas/sets/sellado; sin limit 10; panel y ventas siguen en 10', async () => {
    await seedSales(h.prisma);
    const setIds: string[] = [];
    const items: { card: string; productType: 'raw'; unit: number; acq: number }[] = [];
    const orderId = randomUUID();
    try {
      // 51 cartas en 11 sets (además de lo de la fixture), un pedido liquidado dentro de la ventana 2021.
      for (let s = 0; s < 11; s++) setIds.push((await mkSet(`top-${s}`)).id);
      for (let i = 0; i < 51; i++) items.push({ card: (await mkCard(setIds[i % 11], `Top ${String(i).padStart(2, '0')}`)).id, productType: 'raw', unit: 1000 + i, acq: 500 });
      await mkOrder(h.prisma, { id: orderId, userId: SID.userA, status: 'settled', settledAt: mx('2021-03-04', 12), conv: 'IVA_INCLUSIVE', subtotal: 52275, iva: 7210, fee: 0, total: 52275, items });
      const q = 'from=2021-03-01&to=2021-03-07';
      const top = async (limit?: number) =>
        (await h.api('GET', `/lectura/mas-vendido?${q}&topSort=pieces${limit ? `&limit=${limit}` : ''}`, { token: reader, headers: { 'x-forwarded-for': freshIp() } })).body;
      const panel = (await h.api('GET', `/admin/reports/sales?${q}&topSort=pieces`, { token: adminJwt })).body;
      const ventas = (await h.api('GET', `/lectura/ventas?${q}&topSort=pieces`, { token: reader, headers: { 'x-forwarded-for': freshIp() } })).body;
      const [n50, n11, def] = [await top(50), await top(11), await top()];
      expect([n50.cards.length, n11.cards.length, def.cards.length]).toEqual([50, 11, 10]);
      expect(n50.sets.length).toBeGreaterThan(10);
      expect(n11.sets.length).toBe(11);
      expect([def.sets.length, panel.top.cards.length, panel.top.sets.length, ventas.top.cards.length]).toEqual([10, 10, 10, 10]);
      // hay menos sellados que `limit`: trae los que hay (cada lista con su propio total).
      expect(n50.sealed.length).toBe(panel.top.sealed.length);
      expect(n50.cards.slice(0, 10)).toEqual(panel.top.cards);
      expect(n50.sets.slice(0, 10)).toEqual(panel.top.sets);
    } finally {
      // Aquí y no en el `try`: si una aserción falla, la siembra no puede quedarse para las demás pruebas.
      await h.prisma.orderItem.deleteMany({ where: { orderId } });
      await h.prisma.order.deleteMany({ where: { id: orderId } });
      await h.prisma.orderItem.deleteMany({ where: { inventoryItem: { card: { setId: { in: setIds } } } } });
      await h.prisma.inventoryItem.deleteMany({ where: { card: { setId: { in: setIds } } } });
      await cleanupSales(h.prisma);
      await cleanup();
    }
  });

  it('L2-2: MCP `inventario` ≡ REST salvo calculadoEn; auditoría con route inventario; marketing-reader y JWT ⇒ 401', async () => {
    const set = await mkSet('par');
    await mkPiece((await mkCard(set.id, 'Paridad')).id);
    const rest = await ok(bySet('INV-L2 par'));
    const mcp = await h.api('POST', '/lectura/mcp', {
      token: reader,
      headers: { 'x-forwarded-for': freshIp() },
      json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'inventario', arguments: { texto: 'INV-L2 par', limit: 100, sinCosto: false, diasMin: 0 } } },
    });
    expect(mcp.body.result.isError).toBe(false);
    const strip = ({ calculadoEn: _c, ...x }: any) => x;
    expect(strip(JSON.parse(mcp.body.result.content[0].text))).toEqual(strip(rest));
    const audit = await h.prisma.auditLog.findMany({ where: { action: 'lectura.read', entityId: tokenIds[0] }, orderBy: { createdAt: 'desc' }, take: 2 });
    expect(audit.map((a) => a.after)).toEqual([
      { route: 'inventario', period: rest.dia, rows: 1, canal: 'mcp' },
      { route: 'inventario', period: rest.dia, rows: 1 },
    ]);
    const mk = await h.api('POST', '/admin/marketing/tokens', { token: adminJwt, json: { label: 'e2e inv marketing' } });
    tokenIds.push(mk.body.id);
    for (const t of [mk.body.token, adminJwt, undefined]) {
      expect((await h.api('GET', '/lectura/inventario', { token: t, headers: { 'x-forwarded-for': freshIp() } })).status).toBe(401);
    }
    await cleanup();
  });

  it('L2-3: matriz ownerType × 10 status × ownershipStatus — solo cuentan las celdas de §2', async () => {
    const set = await mkSet('mat');
    const statuses = ['in_stock', 'listed', 'reserved', 'in_custody', 'picking', 'shipped', 'delivered', 'lost', 'damaged', 'withdrawn'];
    const expected: string[] = [];
    for (const ownerType of ['platform', 'customer']) {
      for (const status of statuses) {
        for (const ownershipStatus of [null, 'pending', 'settled']) {
          const name = `M ${ownerType} ${status} ${ownershipStatus}`;
          const card = await mkCard(set.id, name);
          await mkPiece(card.id, { ownerType, status, ownershipStatus, ownerUserId: ownerType === 'customer' ? customerId : null });
          const disponible = ownerType === 'platform' && (status === 'in_stock' || status === 'listed');
          const apartada = status === 'reserved' && (ownerType === 'platform' || ownershipStatus === 'pending');
          if (disponible || apartada) expected.push(name);
        }
      }
    }
    const body = await ok(bySet('INV-L2 mat'));
    expect(body.filas.map((f) => f.nombre).sort()).toEqual(expected.sort());
    expect(expected).toHaveLength(10); // 2+2 platform × 3 ownership = 6, reserved platform × 3, reserved customer pending × 1
    expect(body.totales.disponible.piezas + body.totales.apartado.piezas).toBe(10);
    expect(body.totales.apartado.porPagarBoveda.piezas).toBe(1);
    // una pieza de cliente en bóveda PAGADA no mueve ningún número (ni sin filtros).
    const before = await ok('limit=1');
    await mkPiece((await mkCard(set.id, 'boveda pagada')).id, { ownerType: 'customer', status: 'in_custody', ownershipStatus: 'settled', ownerUserId: customerId, acquisitionCostCents: 999_999 });
    const after = await ok('limit=1');
    expect(after.totales).toEqual(before.totales);
    expect(after.totalFilas).toBe(before.totalFilas);
    await cleanup();
  });

  it('L2-4: sin filtros, piezas, costo y mercado cuadran al centavo con /admin/finance/inventory-value', async () => {
    const set = await mkSet('cuadre');
    const c1 = await mkCard(set.id, 'Cuadre uno');
    const c2 = await mkCard(set.id, 'Cuadre dos');
    await mkReference(c1.id, 50_000);
    await mkReference(c2.id, 12_345);
    await mkPiece(c1.id, { acquisitionCostCents: 700 });
    await mkPiece(c1.id, { status: 'reserved', acquisitionCostCents: 701 });
    await mkPiece(c2.id, { status: 'in_stock', acquisitionCostCents: 702 });
    await mkPiece(c2.id, { ownerType: 'customer', status: 'reserved', ownershipStatus: 'pending', ownerUserId: customerId, acquisitionCostCents: 703 });
    const [body, panel] = [await ok('limit=1'), (await h.api('GET', '/admin/finance/inventory-value', { token: adminJwt })).body];
    const { disponible: d, apartado: a } = body.totales;
    const p = a.porPagarBoveda;
    const n = (v: number | null) => v ?? 0;
    expect(d.piezas + a.piezas - p.piezas).toBe(Object.values(panel.breakdown as Record<string, { pieceCount: number }>).reduce((s, b) => s + b.pieceCount, 0));
    expect(n(d.costoCents) + n(a.costoCents) - n(p.costoCents)).toBe(panel.atCostCents);
    expect(n(d.mercadoCents) + n(a.mercadoCents) - n(p.mercadoCents)).toBe(panel.atReferenceCents);
    expect(panel.atReferenceCents).toBeGreaterThan(0); // control de no vacuidad
    await cleanup();
  });

  it('L2-5: `venta` ≡ precio de la ficha pública; precio del dueño, pendiente, frenada y apartada (= renglón del pedido)', async () => {
    const set = await mkSet('venta');
    const mk = async (name: string, over: Record<string, unknown> = {}, ref?: number) => {
      const card = await mkCard(set.id, name);
      if (ref) await mkReference(card.id, ref);
      return { card, piece: await mkPiece(card.id, over) };
    };
    const curva = await mk('Venta curva', {}, 80_000);
    const dueno = await mk('Venta dueno', { listPriceCents: 25_000 }, 80_000);
    const pendiente = await mk('Venta pendiente');
    const frenada = await mk('Venta frenada', {}, 80_000);
    const apartada = await mk('Venta apartada', { status: 'reserved' }, 80_000);
    const order = await h.prisma.order.create({
      data: { orderNumber: `L2-INV-${randomUUID()}`, guestEmail: 'l2-inv@example.test', status: 'pending', subtotalCents: 4321, processingFeeCents: 0, ivaCents: 0, totalCents: 4321, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP', fulfillmentMode: 'direct_ship', shippingAddressSnapshot: {} },
    });
    await h.prisma.orderItem.create({ data: { orderId: order.id, inventoryItemId: apartada.piece.id, cardSnapshot: {}, unitPriceCents: 4321 } });
    await h.prisma.inventoryItem.update({ where: { id: apartada.piece.id }, data: { reservedByOrderId: order.id } });

    const mode = await h.prisma.configSetting.findUnique({ where: { key: 'cost_floor_mode' } });
    await h.prisma.configSetting.upsert({ where: { key: 'cost_floor_mode' }, create: { key: 'cost_floor_mode', valueJson: 'on' }, update: { valueJson: 'on' } });
    try {
      const now = new Date();
      await h.prisma.costFloorSku.create({
        data: { skuKey: `${frenada.card.id}|raw|normal|en|`, status: 'blocked', avgCostNetCents: 900_000, minCostCents: 900_000, maxCostCents: 900_000, marketPriceCents: 1, marketNetCents: 1, estLossPerPieceCents: 1, piecesCount: 1, blockedSince: now, evaluatedAt: now, lastStockAt: now },
      });
      // Con el freno en `on` (camino `held`) tampoco se escribe ni se encola nada.
      const prices = h.app.get(ListingPriceService);
      await prices.idle();
      const before = await fingerprint();
      const body = await ok(bySet('INV-L2 venta'));
      await prices.idle();
      expect(await fingerprint()).toEqual(before);
      const row = (name: string) => body.filas.find((f) => f.nombre === name)!;
      for (const x of [curva, dueno]) {
        const ficha = await h.api('GET', `/catalog/listings/${x.piece.id}`);
        expect(ficha.status).toBe(200);
        expect(ficha.body.displayPriceCents).toBeGreaterThan(0);
        const v = row(x.card.name).venta;
        expect([v.minCents, v.maxCents, v.disponibleCents]).toEqual([ficha.body.displayPriceCents, ficha.body.displayPriceCents, ficha.body.displayPriceCents]);
      }
      expect(row('Venta dueno').venta.precioListaMinCents).toBe(25_000);
      expect(row(pendiente.card.name).venta).toMatchObject({ minCents: null, maxCents: null, disponibleCents: null, piezasPrecioPendiente: 1, piezasFrenadas: 0 });
      expect(row('Venta frenada').venta).toMatchObject({ minCents: null, disponibleCents: null, piezasPrecioPendiente: 0, piezasFrenadas: 1 });
      expect(row('Venta apartada').venta).toMatchObject({ minCents: null, disponibleCents: 0, apartadoCents: 4321, piezasPrecioPendiente: 0 });
    } finally {
      if (mode) await h.prisma.configSetting.update({ where: { key: 'cost_floor_mode' }, data: { valueJson: mode.valueJson as never } });
      else await h.prisma.configSetting.delete({ where: { key: 'cost_floor_mode' } });
      await cleanup();
    }
  });

  it('L2-6: costos 100, 101, NULL, 0 sin marca y 0 regalo ⇒ total, neto, min, max, promedio y piezasSinCosto=2', async () => {
    const set = await mkSet('costo');
    const card = await mkCard(set.id, 'Costos');
    await mkPiece(card.id, { acquisitionCostCents: 100 });
    await mkPiece(card.id, { acquisitionCostCents: 101, acquisitionCostIvaCents: 14 });
    await mkPiece(card.id, { acquisitionCostCents: null });
    await mkPiece(card.id, { acquisitionCostCents: 0, costExplicit: false });
    await mkPiece(card.id, { acquisitionCostCents: 0, costExplicit: true });
    const body = await ok(bySet('INV-L2 costo'));
    expect(body.filas).toHaveLength(1);
    expect(body.filas[0].costo).toEqual({ totalCents: 201, netoCents: 187, minCents: 0, maxCents: 101, promedioCents: 67, piezasSinCosto: 2 });
    expect(body.totales.disponible).toMatchObject({ piezas: 5, costoCents: 201, costoNetoCents: 187, piezasSinCosto: 2 });
    await cleanup();
  });

  it('L2-7: recorrer las páginas en los 5 órdenes da cada fila una vez; Σ filas = totales; limit 101 y cursor alterado ⇒ 400', async () => {
    const set = await mkSet('pag');
    for (let i = 0; i < 8; i++) {
      const card = await mkCard(set.id, `Pag ${i % 3}`, String(100 + i)); // nombres repetidos: el desempate es la clave
      if (i % 2 === 0) await mkReference(card.id, 10_000 + i);
      for (let j = 0; j <= i % 3; j++) await mkPiece(card.id, { acquisitionCostCents: i === 5 ? null : 100 * (i % 4), costExplicit: true, createdAt: daysAgoAt(i % 4, 12) });
    }
    const all = await ok(bySet('INV-L2 pag'));
    expect([all.totalFilas, all.filas.length, all.siguienteCursor]).toEqual([8, 8, null]);
    for (const orden of ['dias', 'disponibles', 'costo', 'nombre', 'recientes']) {
      const seen: Row[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: Awaited<ReturnType<typeof ok>> = await ok(`texto=INV-L2+pag&limit=3&orden=${orden}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        expect(page.totalFilas).toBe(8);
        if (pages === 0) expect(page.totales).toEqual(all.totales);
        else expect(page.totales).toBeNull();
        seen.push(...page.filas);
        cursor = page.siguienteCursor;
        pages += 1;
      } while (cursor && pages < 10);
      expect([orden, pages, seen.length, new Set(seen.map((f) => f.numero)).size]).toEqual([orden, 3, 8, 8]);
      const sum = (f: (r: Row) => number) => seen.reduce((s, r) => s + f(r), 0);
      const t = all.totales.disponible;
      expect(sum((r) => r.disponibles)).toBe(t.piezas);
      expect(sum((r) => r.costo.totalCents ?? 0)).toBe(t.costoCents);
      expect(sum((r) => r.costo.netoCents ?? 0)).toBe(t.costoNetoCents);
      expect(sum((r) => r.costo.piezasSinCosto)).toBe(t.piezasSinCosto);
      expect(sum((r) => r.venta.disponibleCents ?? 0)).toBe(t.ventaCents);
      expect(sum((r) => r.mercado.totalCents ?? 0)).toBe(t.mercadoCents);
      expect(sum((r) => r.mercado.piezasSinMercado)).toBe(t.piezasSinMercado);
      if (orden === 'costo') expect(seen[seen.length - 1].costo.totalCents).toBeNull();
      if (orden === 'disponibles') expect(seen.map((r) => r.disponibles)).toEqual([...seen.map((r) => r.disponibles)].sort((a, b) => a - b));
      if (orden === 'dias') expect(seen.map((r) => r.dias.max)).toEqual([...seen.map((r) => r.dias.max)].sort((a, b) => b - a));
    }
    const first = await ok('texto=INV-L2+pag&limit=3');
    const c = first.siguienteCursor!;
    for (const bad of [
      'limit=101',
      `texto=INV-L2+pag&limit=3&cursor=${encodeURIComponent((c[0] === 'e' ? 'f' : 'e') + c.slice(1))}`,
      `texto=INV-L2+pag&limit=3&orden=nombre&cursor=${encodeURIComponent(c)}`,
      `limit=3&cursor=${encodeURIComponent(c)}`,
      'cursor=basura',
    ]) {
      const res = await inv(bad);
      expect([bad, res.status, res.body.error?.code]).toEqual([bad, 400, 'VALIDATION_ERROR']);
    }
    await cleanup();
  });

  it('§LECTURA-2A-RECIENTE R-1/R-2/R-3/R-4/R-5/R-7: `recientes` por HTTP ordena al instante, pagina sin repetir y MCP ≡ REST', async () => {
    const set = await mkSet('rec');
    const add = async (name: string, createdAt: Date) => mkPiece((await mkCard(set.id, name)).id, { createdAt });
    // Se siembra y LUEGO se fechan las piezas al revés del desempate (huella ascendente): así la hora manda y no la huella.
    const byHash = async (names: string[]) => {
      const pieces = await h.prisma.inventoryItem.findMany({ where: { card: { setId: set.id, name: { in: names } } }, select: LIGHT_SELECT });
      return buildGroups(pieces, todayMx(new Date())).sort((a, b) => (a.keyHash < b.keyHash ? -1 : 1));
    };
    const hours = ['Hora A', 'Hora B', 'Hora C'];
    const same = ['Igual A', 'Igual B', 'Igual C', 'Igual D'];
    for (const n of [...hours, ...same]) await add(n, daysAgoAt(9, 12));
    for (const [i, g] of (await byHash(hours)).entries()) await h.prisma.inventoryItem.update({ where: { id: g.pieces[0].id }, data: { createdAt: daysAgoAt(2, 9 + i) } });
    const tied = (await byHash(same)).map((g) => g.nombre);
    const newestByHour = (await byHash(hours)).map((g) => g.nombre).reverse();
    const old = await mkCard(set.id, 'Repuesta');
    await mkPiece(old.id, { createdAt: daysAgoAt(60, 12) });
    await mkPiece(old.id, { createdAt: daysAgoAt(1, 12) });
    const expected = ['Repuesta', ...newestByHour, ...tied];

    const all = await ok(bySet('INV-L2 rec', 'orden=recientes'));
    expect(all.filas.map((f) => f.nombre)).toEqual(expected);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: Awaited<ReturnType<typeof ok>> = await ok(`texto=INV-L2+rec&limit=3&orden=recientes${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      expect(page.totalFilas).toBe(expected.length);
      seen.push(...page.filas.map((f) => f.nombre));
      cursor = page.siguienteCursor;
      pages += 1;
    } while (cursor && pages < 10);
    expect(seen).toEqual(expected);

    const def = await ok(bySet('INV-L2 rec'));
    const dias = await ok(bySet('INV-L2 rec', 'orden=dias'));
    expect([(def as any).orden, def.filas]).toEqual(['dias', dias.filas]);
    for (const orden of ['dias', 'disponibles', 'costo', 'nombre', 'recientes']) {
      expect([orden, (await ok(`texto=INV-L2+rec&limit=1&orden=${orden}`)).totales]).toEqual([orden, def.totales]);
    }

    const cursorOf = async (orden: string) => encodeURIComponent((await ok(`texto=INV-L2+rec&limit=3&orden=${orden}`)).siguienteCursor!);
    for (const bad of [`orden=recientes&cursor=${await cursorOf('dias')}`, `orden=dias&cursor=${await cursorOf('recientes')}`]) {
      const res = await inv(`texto=INV-L2+rec&limit=3&${bad}`);
      expect([res.status, res.body.error?.code]).toEqual([400, 'VALIDATION_ERROR']);
    }

    const mcp = await h.api('POST', '/lectura/mcp', {
      token: reader,
      headers: { 'x-forwarded-for': freshIp() },
      json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'inventario', arguments: { texto: 'INV-L2 rec', limit: 100, orden: 'recientes' } } },
    });
    expect(mcp.body.result.isError).toBe(false);
    const strip = ({ calculadoEn: _c, ...x }: any) => x;
    expect(strip(JSON.parse(mcp.body.result.content[0].text))).toEqual(strip(all));
    await cleanup();
  });

  it('§LECTURA-2A-RECIENTE R-6: la pieza más nueva vendida baja la fila a su alta anterior; apartada la deja arriba', async () => {
    const set = await mkSet('rec6');
    const mixed = await mkCard(set.id, 'Mixta');
    await mkPiece(mixed.id, { createdAt: daysAgoAt(20, 12) });
    const newest = await mkPiece(mixed.id, { createdAt: daysAgoAt(1, 12) });
    await mkPiece((await mkCard(set.id, 'Otra')).id, { createdAt: daysAgoAt(5, 12) });
    const order = async () => (await ok(bySet('INV-L2 rec6', 'orden=recientes'))).filas.map((f) => [f.nombre, f.disponibles]);
    expect(await order()).toEqual([['Mixta', 2], ['Otra', 1]]);
    await h.prisma.inventoryItem.update({ where: { id: newest.id }, data: { status: 'reserved' } });
    expect(await order()).toEqual([['Mixta', 1], ['Otra', 1]]);
    await h.prisma.inventoryItem.update({ where: { id: newest.id }, data: { status: 'delivered', ownerType: 'customer', ownershipStatus: 'settled', ownerUserId: customerId } });
    expect(await order()).toEqual([['Otra', 1], ['Mixta', 1]]);
    await cleanup();
  });

  it('§3/§5: `version` legible desde CardProduct real y sin filas gemelas; `sinCosto` fuera del conjunto ⇒ 400 con allowed', async () => {
    const set = await mkSet('version');
    const card = await mkCard(set.id, 'Versiones');
    const base = 880_000_000 + (Date.now() % 1_000_000) * 10;
    const product = async (n: number, kind: string, name: string, extra: Record<string, unknown> = {}) => {
      await h.prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: base + n, kind, name, ...extra } as never });
      await mkPiece(card.id, { cardProductId: base + n });
    };
    await mkPiece(card.id);
    await product(1, 'set_base', 'Versiones');
    await product(2, 'stamped', 'Versiones (liga)', { stampType: 'league' });
    await product(3, 'variant', 'Versiones (Master Ball)', { pattern: 'master_ball', patternLabel: 'Master Ball' });
    await product(4, 'promo', 'Versiones - 001');
    await product(5, 'deck_exclusive', 'Versiones (Deck)');
    const body = await ok(bySet('INV-L2 version'));
    expect(body.filas.map((f) => `${f.version}×${f.disponibles}`).sort()).toEqual(
      ['null×2', 'LIGA · Promo de Liga — sello de la Liga×1', 'Master Ball×1', 'Promo · Versiones - 001×1', 'Deck Exclusive · Versiones (Deck)×1'].sort(),
    );
    const bad = await inv('sinCosto=si');
    expect([bad.status, bad.body.error.details]).toEqual([400, { field: 'sinCosto', allowed: ['true', 'false'] }]);
    await cleanup();
  });

  it('L2-8: una pieza creada 23:30 (CDMX) cuenta desde ese día; diasMin incluye el borde', async () => {
    const set = await mkSet('dias');
    await mkPiece((await mkCard(set.id, 'Nocturna')).id, { createdAt: daysAgoAt(10, 23, 30) });
    const body = await ok(bySet('INV-L2 dias'));
    expect(body.filas[0].dias).toMatchObject({ max: 10, min: 10 });
    expect((await ok(bySet('INV-L2 dias', 'diasMin=10'))).totalFilas).toBe(1);
    expect((await ok(bySet('INV-L2 dias', 'diasMin=11'))).totalFilas).toBe(0);
    await cleanup();
  });

  it('L2-9: 0 datos personales (pedido, invitado, bóveda, folio, certificado, ubicación) y claves ≡ lectura-keys.json', async () => {
    const set = await mkSet('pii');
    const card = await mkCard(set.id, 'Privada');
    await mkReference(card.id, 40_000);
    const location = await h.prisma.vaultLocation.create({ data: { zone: 'platform_stock', box: 'L2BOX', row: 'L2ROW', slot: randomUUID().slice(0, 8), label: 'UBIC-L2-SECRETA' } });
    const graded = await mkPiece(card.id, { productType: 'graded', rawCondition: null, gradingCompany: 'PSA', gradeValue: '10', certNumber: 'CERT-L2-998877', locationId: location.id });
    const vault = await mkPiece(card.id, { ownerType: 'customer', status: 'reserved', ownershipStatus: 'pending', ownerUserId: customerId });
    const order = await h.prisma.order.create({
      data: { orderNumber: `L2-INV-${randomUUID()}`, guestEmail: 'l2-inv-invitado@example.test', status: 'pending', subtotalCents: 1, processingFeeCents: 0, ivaCents: 0, totalCents: 1, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP', fulfillmentMode: 'direct_ship', shippingAddressSnapshot: { recipientName: 'Persona L2', street: 'Calle L2 123', phone: '5599998888' } },
    });
    await h.prisma.orderItem.create({ data: { orderId: order.id, inventoryItemId: vault.id, cardSnapshot: {}, unitPriceCents: 1 } });
    await h.prisma.inventoryItem.update({ where: { id: vault.id }, data: { reservedByOrderId: order.id } });
    const res = await inv(bySet('INV-L2 pii'));
    expect(res.status).toBe(200);
    const forbidden = [
      E2E_USERS.customer.email, 'l2-inv-invitado@example.test', E2E_USERS.customer.name, E2E_USERS.customer.firstName, E2E_USERS.customer.lastName, E2E_USERS.customer.phone,
      'Persona L2', 'Calle L2', '5599998888', order.id, order.orderNumber!, customerId, graded.id, vault.id, graded.folio, vault.folio, 'CERT-L2-998877', location.id, 'UBIC-L2-SECRETA', 'L2BOX',
    ];
    expect(forbidden.filter((v) => res.text.includes(v))).toEqual([]);
    expect(res.body.totales.apartado.porPagarBoveda.piezas).toBe(1); // control: lo sembrado sí está
    const got = [...keyPaths(res.body)].sort();
    const fixture = JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8'));
    if (process.env.LECTURA_KEYS_WRITE === '1' && !process.env.CI) writeFileSync(KEYS_FIXTURE, JSON.stringify({ ...fixture, inventario: got }, null, 2) + '\n');
    expect(got).toEqual(JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8')).inventario);
    await h.prisma.orderItem.deleteMany({ where: { orderId: order.id } });
    await cleanup();
    await h.prisma.vaultLocation.delete({ where: { id: location.id } });
  });

  /** Huella de TODA la base salvo `AuditLog` y `lastUsedAt`: una fila nueva, borrada o cambiada la mueve. */
  async function fingerprint(): Promise<Record<string, string>> {
    const tables = await h.prisma.$queryRaw<{ t: string }[]>`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('AuditLog')`;
    const out: Record<string, string> = {};
    for (const { t } of tables) {
      const expr = t === 'MarketingApiToken' ? `(to_jsonb(x) - 'lastUsedAt')::text` : 'x::text';
      // Nombres de tabla tomados del catálogo de Postgres (no de entrada de usuario).
      const [r] = await h.prisma.$queryRawUnsafe<{ n: number; h: string }[]>(`SELECT count(*)::int AS n, coalesce(sum(hashtextextended(${expr}, 0)), 0)::text AS h FROM "${t}" x`);
      out[t] = `${r.n}:${r.h}`;
    }
    return out;
  }

  it('L2-10: 5 000 piezas — 1.ª página < 10 s, consultas por lote (no por pieza), 0 escrituras y 0 encolados', async () => {
    const set = await mkSet('carga');
    const cards = Array.from({ length: 500 }, (_, i) => ({ id: randomUUID(), externalId: `${PREFIX}${randomUUID()}`, setId: set.id, name: `Carga ${String(i).padStart(3, '0')}`, number: String(i) }));
    await h.prisma.card.createMany({ data: cards });
    await h.prisma.priceReference.createMany({
      data: cards.filter((_, i) => i % 2 === 0).map((c) => ({ cardId: c.id, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'normal' as const, source: 'manual' as const, priceMxnCents: 20_000, capturedDate: new Date(todayMx(new Date())), isManualOverride: true, refKind: 'market' as const })),
    });
    const statuses = ['listed', 'in_stock', 'reserved'] as const;
    await h.prisma.inventoryItem.createMany({
      data: Array.from({ length: 5000 }, (_, i) => ({ folio: `L2-INV-C-${i}-${Date.now()}`, cardId: cards[i % 500].id, productType: 'raw' as const, rawCondition: 'NM' as const, acquisitionType: 'compra' as const, acquisitionCostCents: 500 + (i % 7), status: statuses[i % 3] })),
    });
    const prices = h.app.get(ListingPriceService);
    await prices.idle();
    const enqueue = jest.spyOn(prices, 'enqueue');
    let counting = false;
    let queries = 0;
    const byOp: Record<string, number> = {};
    h.prisma.$use(async (params, next) => {
      if (counting) {
        queries += 1;
        const k = `${params.model ?? 'raw'}.${params.action}`;
        byOp[k] = (byOp[k] ?? 0) + 1;
      }
      return next(params);
    });
    const before = await fingerprint();
    counting = true;
    // Cuánto se para el proceso con UNA 1.ª página (medición, sin umbral: depende de la máquina).
    const loop = monitorEventLoopDelay({ resolution: 10 });
    loop.enable();
    const t0 = Date.now();
    const body = await ok('limit=100');
    const ms = Date.now() - t0;
    loop.disable();
    counting = false;
    // eslint-disable-next-line no-console
    console.log(`L2-10: bucle de eventos parado máx ${(loop.max / 1e6).toFixed(0)} ms, p99 ${(loop.percentile(99) / 1e6).toFixed(0)} ms`);
    await prices.idle();
    expect(await fingerprint()).toEqual(before);
    expect(enqueue).not.toHaveBeenCalled();
    enqueue.mockRestore();
    // eslint-disable-next-line no-console
    console.log(`L2-10: 1.ª página ${ms} ms, ${queries} operaciones Prisma, ${body.totalFilas} filas ${JSON.stringify(byOp)}`);
    expect(body.totales.disponible.piezas + body.totales.apartado.piezas).toBeGreaterThanOrEqual(5000);
    expect(ms).toBeLessThan(10_000);
    // Por lote de 500: MEDIDO ~29 lecturas por lote (diales, curva, FX, filas de precio…). Una consulta por pieza daría ≥ 5 000.
    const pieces = body.totales.disponible.piezas + body.totales.apartado.piezas;
    const lots = Math.ceil(pieces / 500);
    expect(queries).toBeGreaterThan(lots);
    expect(queries).toBeLessThanOrEqual(40 * lots);
    expect(byOp['InventoryItem.findMany']).toBe(1 + lots);
  });

  type Facts = { factsOf: (p: unknown[]) => Promise<unknown> };
  const firstPage = () => inv('limit=5');

  it('L2-11: 5 000 piezas, 8 primeras páginas a la vez — nunca más de una preciando; 200 o 429 con Retry-After, 0 errores 500', async () => {
    const service = h.app.get(LecturaInventarioService);
    const inner = service as unknown as Facts;
    const real = inner.factsOf.bind(service);
    let running = 0;
    let peak = 0;
    const spy = jest.spyOn(inner, 'factsOf').mockImplementation(async (p) => {
      running += 1;
      peak = Math.max(peak, running);
      try {
        return await real(p);
      } finally {
        running -= 1;
      }
    });
    try {
      const t0 = Date.now();
      const all = await Promise.all(Array.from({ length: 8 }, firstPage));
      const codes = all.map((r) => r.status);
      // eslint-disable-next-line no-console
      console.log(`L2-11: 8 simultáneas en ${Date.now() - t0} ms, estados ${codes.join(',')}, pico preciando ${peak}`);
      expect(peak).toBe(1);
      expect(codes.filter((c) => c !== 200 && c !== 429)).toEqual([]);
      expect(codes).toContain(200);
      for (const r of all.filter((x) => x.status === 429)) expect([r.headers['retry-after'], r.body.error.code, r.body.error.details]).toEqual(['5', 'RATE_LIMITED', { retryAfterSeconds: 5 }]);
    } finally {
      spy.mockRestore();
    }
  });

  it('L2-11: espera 0 ⇒ la 2.ª da 429 (MCP: isError); el `cursor` también; liberado el turno, también si la 1.ª falló, ⇒ 200', async () => {
    const service = h.app.get(LecturaInventarioService);
    const inner = service as unknown as Facts;
    const real = inner.factsOf.bind(service);
    const cursor = (await ok('limit=5')).siguienteCursor!;
    let open!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const inside = new Promise<void>((r) => (entered = r));
    const spy = jest.spyOn(inner, 'factsOf').mockImplementationOnce(async (p) => {
      entered();
      await gate;
      return real(p);
    });
    service.turnWaitMs = 0;
    try {
      const first = firstPage().then((r) => r);
      await inside;
      const second = await firstPage();
      expect([second.status, second.headers['retry-after'], second.headers['cache-control'], second.body.error.details]).toEqual([429, '5', 'no-store', { retryAfterSeconds: 5 }]);
      const mcp = await h.api('POST', '/lectura/mcp', { token: reader, headers: { 'x-forwarded-for': freshIp() }, json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'inventario', arguments: { limit: 5 } } } });
      expect([mcp.status, mcp.body.result.isError, JSON.parse(mcp.body.result.content[0].text).details]).toEqual([200, true, { retryAfterSeconds: 5 }]);
      const paged = await inv(`limit=5&cursor=${encodeURIComponent(cursor)}`);
      expect([paged.status, paged.headers['retry-after'], paged.body.error?.details]).toEqual([429, '5', { retryAfterSeconds: 5 }]);
      open();
      expect((await first).status).toBe(200);
      expect((await firstPage()).status).toBe(200);
      spy.mockImplementationOnce(async () => {
        throw new Error('fallo forzado L2-11');
      });
      expect((await firstPage()).status).toBe(500);
      expect((await firstPage()).status).toBe(200);
    } finally {
      open();
      service.turnWaitMs = 10_000;
      spy.mockRestore();
    }
  });

  it('L2-13: el mismo `cursor` 40 veces a la vez (5 000 piezas) — nunca más de 1 leyendo; 200 o 429, 0 5xx; inválido ⇒ 400 sin turno', async () => {
    const service = h.app.get(LecturaInventarioService);
    const inner = service as unknown as { compute: (...a: unknown[]) => Promise<unknown> };
    const real = inner.compute.bind(service);
    // Token propio: las 40 no gastan el cupo por hora del token de las demás pruebas.
    const issued = await h.api('POST', '/admin/lectura/tokens', { token: adminJwt, json: { label: 'e2e inventario L2-13' } });
    expect(issued.status).toBe(201);
    tokenIds.push(issued.body.id);
    const call = (qs: string) => h.api('GET', `/lectura/inventario?${qs}`, { token: issued.body.token, headers: { 'x-forwarded-for': freshIp() } });
    const first = await call('limit=5');
    expect([first.status, first.body.totalFilas > 5]).toEqual([200, true]);
    const page = `limit=5&cursor=${encodeURIComponent(first.body.siguienteCursor)}`;

    let running = 0;
    let peak = 0;
    let gate: Promise<void> | null = null;
    let entered: () => void = () => undefined;
    let open: () => void = () => undefined;
    const spy = jest.spyOn(inner, 'compute').mockImplementation(async (...a) => {
      running += 1;
      peak = Math.max(peak, running);
      try {
        if (gate) {
          entered();
          await gate;
        }
        return await real(...a);
      } finally {
        running -= 1;
      }
    });
    try {
      const t0 = Date.now();
      const all = await Promise.all(Array.from({ length: 40 }, () => call(page)));
      const codes = all.map((r) => r.status);
      // eslint-disable-next-line no-console
      console.log(`L2-13: 40 con el mismo cursor en ${Date.now() - t0} ms, 200×${codes.filter((c) => c === 200).length}, 429×${codes.filter((c) => c === 429).length}, pico leyendo ${peak}`);
      expect(peak).toBe(1);
      expect(codes.filter((c) => c !== 200 && c !== 429)).toEqual([]);
      expect(codes).toContain(200);
      for (const r of all.filter((x) => x.status === 429)) expect([r.headers['retry-after'], r.body.error.code, r.body.error.details]).toEqual(['5', 'RATE_LIMITED', { retryAfterSeconds: 5 }]);

      gate = new Promise<void>((r) => (open = r));
      const inside = new Promise<void>((r) => (entered = r));
      service.turnWaitMs = 0;
      const held = call(page).then((r) => r);
      await inside;
      gate = null;
      const second = await call(page);
      expect([second.status, second.headers['retry-after']]).toEqual([429, '5']);
      // Con el turno ocupado y espera 0, el inválido responde 400 (no 429): se valida antes de pedir turno.
      const bad = await call('limit=5&cursor=basura');
      expect([bad.status, bad.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
      open();
      expect((await held).status).toBe(200);
      expect((await call(page)).status).toBe(200);
    } finally {
      open();
      service.turnWaitMs = 10_000;
      spy.mockRestore();
    }
  });

  it('L2-12: `texto` = pokemon, POKÉMON o Pokémon ⇒ las mismas filas, por nombre y por set', async () => {
    const byName = await mkSet('acentos');
    await mkPiece((await mkCard(byName.id, 'Pokémon Center L2')).id);
    const bySetName = await mkSet('Pokémon L2');
    await mkPiece((await mkCard(bySetName.id, 'Mew L2')).id);
    const got: string[][] = [];
    for (const texto of ['pokemon', 'POKÉMON', 'Pokémon']) got.push((await ok(`limit=100&texto=${encodeURIComponent(texto)}`)).filas.map((f) => f.nombre).sort());
    expect(got[0]).toEqual(expect.arrayContaining(['Mew L2', 'Pokémon Center L2']));
    expect([got[1], got[2]]).toEqual([got[0], got[0]]);
  });

  it('huella de control: la comparación de L2-10 SÍ ve una fila cambiada', async () => {
    const before = await fingerprint();
    const card = await h.prisma.card.findFirstOrThrow({ where: { externalId: { startsWith: PREFIX } }, select: { id: true, rarity: true } });
    await h.prisma.card.update({ where: { id: card.id }, data: { rarity: 'control-l2' } });
    expect(await fingerprint()).not.toEqual(before);
  });
});
