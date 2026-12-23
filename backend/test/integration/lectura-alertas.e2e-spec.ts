/**
 * lectura-alertas.e2e-spec.ts — 🔒💰 §LECTURA-2 lote E (API_CONTRACT_LECTURA_2E §8, E-1..E-9) por HTTP contra Postgres REAL, sin
 * mocks de guards, pipes, filtro ni Prisma. El universo de `alertas` es TODA la tienda: lo de otras suites se aparta mientras
 * corre (casos ⇒ `superseded`, pendientes ⇒ `resolved`, pedidos recientes ⇒ fecha vieja, freno ⇒ fuera) y se devuelve al
 * terminar. `zzsent…` = dato inventado que NO puede salir por ningún lado.
 */
import { randomBytes, randomUUID } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { createWshWorld, type WshCard, type WshWorld } from './helpers/wishlist-db';
import { toMexicoCityDateKey } from '../../src/common/business-days';
import { mxDayStart } from '../../src/modules/spend-alerts/mx-day';
import { CostFloorAdminService } from '../../src/modules/pricing/cost-floor-admin.service';
import { costSkuKeyOf } from '../../src/modules/inventory/cost-capture';
import { FirstPageTurn } from '../../src/modules/lectura/first-page-turn';
import { LecturaInventarioService } from '../../src/modules/lectura/lectura-inventario.service';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

jest.setTimeout(300_000);

const KEYS_FIXTURE = join(__dirname, 'fixtures', 'lectura-keys.json');
const RUN = randomBytes(3).toString('hex');
const SENT = `zzsent${RUN}`;
const DAY = 86_400_000;
const TOOL_NAMES = ['ventas', 'finanzas', 'mas_vendido', 'inventario', 'ventas_detalle', 'demanda', 'compras', 'alertas'];
let ipSeq = 0;
const freshIp = () => `198.51.${190 + Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

type Row = Record<string, any>;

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
const strip = ({ calculadoEn: _c, ...x }: any) => x;

const ymdAgo = (n: number) => new Date(Date.parse(`${toMexicoCityDateKey(new Date())}T00:00:00.000Z`) - n * DAY).toISOString().slice(0, 10);
/** Instante a las `hh:mm` de México de hace `n` días. */
const at = (n: number, minutes = 12 * 60) => new Date(mxDayStart(ymdAgo(n)).getTime() + minutes * 60_000);

describe('E2E — §LECTURA-2 lote E: alertas', () => {
  let w: WshWorld;
  let reader: string;
  let adminId: string;
  const tokenIds: string[] = [];
  let parkedCases: { id: string; status: any }[] = [];
  let parkedPending: string[] = [];
  let parkedOrders: { id: string; settledAt: Date | null }[] = [];
  const mine = { cases: [] as string[], pending: [] as string[], orders: [] as string[], pieces: [] as string[], cardProducts: [] as string[], codes: [] as string[] };

  const api = () => w.h.prisma;
  const get = (qs = '', token: string | undefined = reader) => w.h.api('GET', `/lectura/alertas${qs ? `?${qs}` : ''}`, { token, headers: { 'x-forwarded-for': freshIp() } });
  const other = (path: string) => w.h.api('GET', `/lectura/${path}`, { token: reader, headers: { 'x-forwarded-for': freshIp() } });
  const rpc = (json: unknown, token = reader) => w.h.api('POST', '/lectura/mcp', { token, headers: { 'x-forwarded-for': freshIp() }, json: json as never });
  const mcp = (args: Record<string, unknown> = {}) => rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'alertas', arguments: args } });
  const panel = (path: string) => w.h.api('GET', `/admin/${path}`, { token: w.adminToken });
  const ok = async () => {
    const res = await get();
    expect([res.status, res.status === 200 ? '' : res.text]).toEqual([200, '']);
    return res.body as Row;
  };
  const floorAdmin = () => w.h.app.get(CostFloorAdminService);
  const floorMode = async (m: 'off' | 'shadow' | 'on') => {
    await w.setDial('cost_floor_mode', m);
    floorAdmin().invalidateShadowCache();
  };

  // ── Siembra ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const piece = async (cardId: string, over: Row = {}) => {
    const id = await w.piece(cardId, { listCents: null, ...over } as never);
    mine.pieces.push(id);
    return id;
  };
  async function sale(daysAgo: number, lines: { card: WshCard; price: number; cost: number | null; explicit?: boolean }[], over: Row = {}) {
    const subtotal = lines.reduce((a, l) => a + l.price, 0) + (over.extraSubtotal ?? 0);
    const { extraSubtotal: _x, ...data } = over;
    const order = await api().order.create({
      data: {
        orderNumber: `${SENT}-${randomUUID()}`,
        guestEmail: `${SENT}@example.test`,
        fulfillmentMode: 'direct_ship',
        shippingAddressSnapshot: { recipientName: `${SENT} persona`, street: `${SENT} calle`, phone: '5570000000' },
        status: 'settled',
        settledAt: at(daysAgo),
        createdAt: at(daysAgo),
        subtotalCents: subtotal,
        processingFeeCents: 0,
        ivaCents: 0,
        totalCents: subtotal,
        ivaRatePct: 16,
        priceConvention: 'IVA_EXCLUSIVE',
        feeConvention: 'FEE_ON_TOP',
        ...data,
      } as never,
    });
    mine.orders.push(order.id);
    for (const l of lines) {
      const id = await piece(l.card.id, { status: 'delivered', acquisitionCostCents: l.cost, costExplicit: l.explicit ?? false });
      await api().orderItem.create({ data: { orderId: order.id, inventoryItemId: id, cardSnapshot: { name: `${SENT} snap` }, unitPriceCents: l.price } });
    }
    return order.id;
  }
  const reviewCase = async (cardId: string, over: Row = {}) => {
    const c = await api().priceReviewCase.create({
      data: {
        cardId,
        productType: 'raw',
        gradeKey: 'raw:NM',
        finish: 'normal',
        axis: 'sell',
        proposedMxnCents: 99_000,
        baselineMxnCents: 10_000,
        jumpFactorMilli: 9900,
        sourceCount: 1,
        familyCount: 1,
        consensus: false,
        quotesSnapshot: [{ source: `${SENT}-quote` }],
        resolvedByUserId: `${SENT}-user`,
        ...over,
      } as never,
    });
    mine.cases.push(c.id);
    return c.id;
  };
  const pending = async (cardId: string, over: Row = {}) => {
    const p = await api().pendingPriceEntry.create({
      data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', context: 'inventory', refId: `${SENT}-ref`, ...over } as never,
    });
    mine.pending.push(p.id);
    return p.id;
  };
  /** Una versión «patrón» de la carta (§1 «Carta».version = su rótulo). */
  const patternProduct = async (cardId: string, patternLabel: string) => {
    const p = await api().cardProduct.create({
      data: { cardId, tcgplayerProductId: 710_000_000 + Math.floor(Math.random() * 1_000_000), name: `Prod ${patternLabel}`, kind: 'variant', pattern: 'poke_ball', patternLabel },
    });
    mine.cardProducts.push(p.id);
    return p;
  };
  const skuKey = (cardId: string) => costSkuKeyOf({ cardId, finish: 'normal', language: 'en', cardProductId: null });
  const floorRow = (cardId: string, over: Row = {}) =>
    api().costFloorSku.create({
      data: {
        skuKey: skuKey(cardId), status: 'blocked', avgCostNetCents: 9000, minCostCents: 9000, maxCostCents: 9000, zeroCostPieces: 0, marketPriceCents: 5000,
        marketNetCents: 4000, estLossPerPieceCents: 5000, piecesCount: 1, belowCost: false, blockedSince: new Date(), evaluatedAt: new Date(), lastStockAt: new Date(),
        releasedBy: `${SENT}-releasedBy`, ...over,
      } as never,
    });

  async function wipe() {
    await api().priceReviewCase.deleteMany({ where: { id: { in: mine.cases } } });
    await api().pendingPriceEntry.deleteMany({ where: { id: { in: mine.pending } } });
    await api().discountRedemption.deleteMany({ where: { orderId: { in: mine.orders } } });
    await api().orderItem.deleteMany({ where: { orderId: { in: mine.orders } } });
    await api().orderAccessoryLine.deleteMany({ where: { orderId: { in: mine.orders } } });
    await api().order.deleteMany({ where: { id: { in: mine.orders } } });
    await api().discountCode.deleteMany({ where: { id: { in: mine.codes } } });
    await api().costFloorPiece.deleteMany({});
    await api().costFloorSku.deleteMany({});
    await api().listingPrice.deleteMany({ where: { inventoryItemId: { in: mine.pieces } } });
    await api().inventoryItem.deleteMany({ where: { id: { in: mine.pieces } } });
    await api().priceEvidence.deleteMany({ where: { cardProductId: { in: mine.cardProducts } } });
    await api().cardProduct.deleteMany({ where: { id: { in: mine.cardProducts } } });
    for (const k of Object.keys(mine) as (keyof typeof mine)[]) mine[k].length = 0;
    floorAdmin().invalidateShadowCache();
  }

  beforeAll(async () => {
    w = await createWshWorld();
    for (const [k, v] of Object.entries({ iva_pct: 16, iva_transfer_pct: 100, stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300 })) await w.setDial(k, v);
    adminId = (await api().user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })).id;
    parkedCases = await api().priceReviewCase.findMany({ where: { status: { in: ['open', 'kept'] } }, select: { id: true, status: true } });
    await api().priceReviewCase.updateMany({ where: { id: { in: parkedCases.map((c) => c.id) } }, data: { status: 'superseded' } });
    parkedPending = (await api().pendingPriceEntry.findMany({ where: { status: 'open' }, select: { id: true } })).map((p) => p.id);
    await api().pendingPriceEntry.updateMany({ where: { id: { in: parkedPending } }, data: { status: 'resolved' } });
    parkedOrders = await api().order.findMany({ where: { settledAt: { gte: at(60) } }, select: { id: true, settledAt: true } });
    await api().order.updateMany({ where: { id: { in: parkedOrders.map((o) => o.id) } }, data: { settledAt: new Date('2000-01-01T12:00:00.000Z') } });
    await api().costFloorPiece.deleteMany({});
    await api().costFloorSku.deleteMany({});
    await api().marketingApiToken.updateMany({ where: { scope: 'finance-reader', revokedAt: null }, data: { revokedAt: new Date() } });
    const r = await w.h.api('POST', '/admin/lectura/tokens', { token: w.adminToken, json: { label: 'e2e alertas' } });
    expect(r.status).toBe(201);
    reader = r.body.token;
    tokenIds.push(r.body.id);
  });

  beforeEach(wipe);
  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (!w) return;
    await wipe();
    for (const c of parkedCases) await api().priceReviewCase.updateMany({ where: { id: c.id }, data: { status: c.status } });
    await api().pendingPriceEntry.updateMany({ where: { id: { in: parkedPending } }, data: { status: 'open' } });
    for (const o of parkedOrders) await api().order.updateMany({ where: { id: o.id }, data: { settledAt: o.settledAt } });
    await w.setDial('cost_floor_mode', 'shadow');
    await w.setDial('price_evidence_mode', 'shadow');
    await api().auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: { in: tokenIds } } });
    await api().marketingApiToken.deleteMany({ where: { id: { in: tokenIds } } });
    await w.close();
  });

  it('E-1: tools/list = 8 solo lectura, 1.5.0; MCP ≡ REST salvo `calculadoEn`; sin parámetros; auditoría; 401', async () => {
    const card = await w.card({ finishes: ['normal'] });
    await reviewCase(card.id);
    const list = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const tools = list.body.result.tools as Row[];
    expect(tools.map((t) => t.name)).toEqual(TOOL_NAMES);
    expect(tools.every((t) => t.annotations.readOnlyHint === true && t.inputSchema.additionalProperties === false)).toBe(true);
    expect(tools[7].inputSchema.properties).toEqual({});
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    expect(init.body.result.serverInfo.version).toBe('1.5.0');
    expect(init.body.result.instructions).toContain('`alertas`');

    const rest = await ok();
    expect(Object.keys(rest)).toEqual(['calculadoEn', 'dia', 'preciosDetenidos', 'ventasBajoCosto', 'frenoCosto']);
    expect(rest.dia).toBe(toMexicoCityDateKey(new Date()));
    const res = await mcp();
    expect(res.body.result?.isError).toBe(false);
    expect(strip(JSON.parse(res.body.result.content[0].text))).toEqual(strip(rest));
    const ignored = await get('limit=1&limit=2&from=2001-01-01&where[x]=1');
    expect([ignored.status, strip(ignored.body)]).toEqual([200, strip(rest)]);
    for (const args of [{ limit: 1 }, { from: '2001-01-01' }]) expect((await mcp(args)).body.error?.code).toBe(-32602);

    const audit = await api().auditLog.findMany({ where: { action: 'lectura.read', entityId: tokenIds[0] }, orderBy: { createdAt: 'desc' }, take: 3 });
    const rows = rest.preciosDetenidos.porRevisar.filas.length + rest.preciosDetenidos.sinPrecio.venta.filas.length + rest.ventasBajoCosto.filas.length + rest.frenoCosto.filas.length;
    expect(rows).toBeGreaterThan(0);
    expect(audit.map((a) => a.after)).toEqual([
      { route: 'alertas', period: rest.dia, rows },
      { route: 'alertas', period: rest.dia, rows, canal: 'mcp' },
      { route: 'alertas', period: rest.dia, rows },
    ]);
    const mkt = await w.h.api('POST', '/admin/marketing/tokens', { token: w.adminToken, json: { label: 'e2e alertas marketing' } });
    tokenIds.push(mkt.body.id);
    const revoked = await w.h.api('POST', '/admin/lectura/tokens', { token: w.adminToken, json: { label: 'e2e alertas revocada' } });
    tokenIds.push(revoked.body.id);
    await api().marketingApiToken.update({ where: { id: revoked.body.id }, data: { revokedAt: new Date() } });
    for (const t of [mkt.body.token, w.adminToken, revoked.body.token, undefined]) {
      expect((await w.h.api('GET', '/lectura/alertas', { token: t, headers: { 'x-forwarded-for': freshIp() } })).status).toBe(401);
    }
  });

  it('E-2: `porRevisar` = solo `open` y `kept`, nunca sumados; base/propuesto/días desde la cadena; el más viejo primero; ≡ panel', async () => {
    const cards: Record<string, WshCard> = {};
    for (const s of ['open', 'kept', 'accepted', 'manual', 'superseded']) {
      cards[s] = await w.card({ finishes: ['normal'] });
      await reviewCase(cards[s].id, { status: s, createdAt: at(s === 'open' ? 2 : 5) });
    }
    const chained = await w.card({ finishes: ['normal'] });
    await reviewCase(chained.id, { createdAt: at(1), chainStartedAt: at(9), baselineMxnCents: null, gradeKey: 'graded:PSA:10', productType: 'graded' });
    const out = await ok();
    const r = out.preciosDetenidos.porRevisar;
    expect([r.casos, r.conservados, r.totalFilas]).toEqual([2, 1, 3]);
    expect(r.filas.map((f: Row) => [f.nombre, f.estado, f.ultimoSanoCents, f.propuestoCents, f.dias])).toEqual([
      [chained.name, 'open', null, 99_000, 9],
      [cards.kept.name, 'kept', 10_000, 99_000, 5],
      [cards.open.name, 'open', 10_000, 99_000, 2],
    ]);
    expect(r.filas[0]).toEqual({
      tipo: 'graded', nombre: chained.name, numero: chained.number, set: w.setName, acabado: 'normal', condicion: null, gradeadora: 'PSA', grado: '10', idioma: null, version: null,
      estado: 'open', ultimoSanoCents: null, propuestoCents: 99_000, dias: 9,
    });
    expect(r.filas[1].condicion).toBe('NM');
    // La versión: el caso guarda el id interno del producto.
    const versioned = await w.card({ finishes: ['normal'] });
    await reviewCase(versioned.id, { createdAt: at(30), cardProductId: (await patternProduct(versioned.id, 'Poké Ball E2')).id });
    expect((await ok()).preciosDetenidos.porRevisar.filas[0]).toMatchObject({ nombre: versioned.name, version: 'Poké Ball E2' });
    await api().priceReviewCase.deleteMany({ where: { cardId: versioned.id } });
    // Sellado: sin producto ligado nunca toma el nombre de la carta ancla.
    const anchor = await w.card({ finishes: ['normal'] });
    await reviewCase(anchor.id, { createdAt: at(30), productType: 'sealed', gradeKey: 'sealed' });
    expect((await ok()).preciosDetenidos.porRevisar.filas[0]).toMatchObject({ tipo: 'sealed', nombre: 'Sellado sin identificar', numero: null, acabado: null, condicion: null, version: null });
    await api().priceReviewCase.deleteMany({ where: { cardId: anchor.id } });
    const queue = await panel('pricing/review-queue?status=open');
    const kept = await panel('pricing/review-queue?status=kept');
    expect([r.casos, r.conservados]).toEqual([queue.body.counts.open, kept.body.total]);
  });

  it('E-3: `sinPrecio` = abiertas de `inventory` (con filas) y de `buylist` (solo conteos); catalog, portfolio y resueltas fuera; ≡ panel', async () => {
    const card = await w.card({ finishes: ['normal'] });
    const b = await w.card({ finishes: ['normal'] });
    await pending(card.id, { reason: 'no_market', createdAt: at(1) });
    await pending(b.id, { reason: 'premium_at_floor', createdAt: at(8), language: 'es' });
    await pending(card.id, { reason: null, createdAt: at(3), finish: 'reverse_holo' });
    await pending(card.id, { context: 'buylist', reason: 'premium_at_floor' });
    await pending(b.id, { context: 'buylist', reason: 'no_market' });
    await pending(card.id, { context: 'catalog', reason: 'no_market' });
    await pending(card.id, { context: 'portfolio', reason: 'no_market' });
    await pending(card.id, { status: 'resolved', reason: 'no_market' });
    await pending(card.id, { context: 'buylist', status: 'resolved', reason: 'no_market' });
    const { venta, compra } = (await ok()).preciosDetenidos.sinPrecio;
    expect([venta.entradas, venta.totalFilas, venta.porMotivo]).toEqual([3, 3, { no_market: 1, premium_at_floor: 1, desconocido: 1 }]);
    expect(venta.filas.map((f: Row) => [f.nombre, f.motivo, f.dias, f.acabado, f.idioma])).toEqual([
      [b.name, 'premium_at_floor', 8, 'normal', 'es'],
      [card.name, 'desconocido', 3, 'reverse_holo', 'en'],
      [card.name, 'no_market', 1, 'normal', 'en'],
    ]);
    expect(compra).toEqual({ entradas: 2, porMotivo: { no_market: 1, premium_at_floor: 1, desconocido: 0 } });
    // La versión: la cola de pendientes guarda el número de producto.
    const versioned = await w.card({ finishes: ['normal'] });
    const prod = await patternProduct(versioned.id, 'Poké Ball E3');
    const extra = await pending(versioned.id, { reason: 'no_market', createdAt: at(30), cardProductId: prod.tcgplayerProductId });
    expect((await ok()).preciosDetenidos.sinPrecio.venta.filas[0]).toMatchObject({ nombre: versioned.name, version: 'Poké Ball E3' });
    await api().pendingPriceEntry.delete({ where: { id: extra } });
    const pv = await panel('pricing/pending?context=inventory');
    const pc = await panel('pricing/pending?context=buylist');
    expect([venta.entradas, compra.entradas]).toEqual([pv.body.data.length, pc.body.data.length]);
  });

  it('E-4: `porEvidencia`: fuera de `on` `detenidos` es null; con `on` cuenta las `sospechosa`', async () => {
    const card = await w.card({ finishes: ['normal'] });
    const product = await api().cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: 700_000_000 + Math.floor(Math.random() * 1_000_000), name: 'Prod E4' } });
    mine.cardProducts.push(product.id);
    const before = await api().priceEvidence.count({ where: { verdict: 'sospechosa' } });
    const ev = (finish: string, verdict: string) =>
      api().priceEvidence.create({ data: { cardProductId: product.id, finish, verdict, marketUsdCents: 1000, verdictSince: new Date(), capturedDate: new Date() } as never });
    await ev('normal', 'sospechosa');
    await ev('reverse_holo', 'sin_verificar');
    const seen: unknown[] = [];
    for (const m of ['off', 'shadow', 'on']) {
      await w.setDial('price_evidence_mode', m);
      seen.push((await ok()).preciosDetenidos.porEvidencia);
    }
    expect(seen).toEqual([
      { modo: 'apagada', detenidos: null },
      { modo: 'vigilando', detenidos: null },
      { modo: 'activa', detenidos: before + 1 },
    ]);
  });

  it('E-5: se juzga cada renglón; igual, ganancia del mismo día, sin costo, regalo y el día 31 no entran; el 30 sí; ≡ ventas_detalle', async () => {
    const [mixed, equal, unknown, gift, edge30, edge31, onlyLoss] = await Promise.all(Array.from({ length: 7 }, () => w.card({ finishes: ['normal'] })));
    await sale(1, [{ card: mixed, price: 4_000, cost: 10_000 }, { card: mixed, price: 30_000, cost: 10_000 }]);
    await sale(1, [{ card: equal, price: 10_000, cost: 10_000 }]);
    await sale(1, [{ card: unknown, price: 100, cost: null }, { card: unknown, price: 200, cost: 0 }]);
    await sale(1, [{ card: gift, price: 100, cost: 0, explicit: true }]);
    await sale(29, [{ card: edge30, price: 1_000, cost: 1_500 }]);
    await sale(30, [{ card: edge31, price: 1_000, cost: 9_999 }]);
    await sale(2, [{ card: onlyLoss, price: 1_000, cost: 3_000 }, { card: onlyLoss, price: 1_000, cost: 2_000 }], { status: 'refunded' });
    // Un accesorio bajo costo no es un renglón de esta lista (su parte del pedido tampoco cambia el reparto de `ventas_detalle`).
    const out = (await ok()).ventasBajoCosto;
    expect([out.desde, out.hasta]).toEqual([ymdAgo(29), ymdAgo(0)]);
    expect(out.filas.map((f: Row) => [f.nombre, f.dia, f.piezas, f.ventaNetaCents, f.costoNetoCents, f.perdidaCents])).toEqual([
      [mixed.name, ymdAgo(1), 1, 4_000, 10_000, 6_000],
      [onlyLoss.name, ymdAgo(2), 2, 2_000, 5_000, 3_000],
      [edge30.name, ymdAgo(29), 1, 1_000, 1_500, 500],
    ]);
    expect(Object.keys(out.filas[0])).toEqual(['dia', 'tipo', 'nombre', 'numero', 'set', 'acabado', 'condicion', 'gradeadora', 'grado', 'idioma', 'version', 'piezas', 'ventaNetaCents', 'costoNetoCents', 'perdidaCents']);
    expect([out.piezas, out.ventaNetaCents, out.costoNetoCents, out.perdidaCents, out.totalFilas]).toEqual([4, 7_000, 16_500, 9_500, 3]);
    expect([out.piezasSinCosto, out.ventaNetaSinCostoCents]).toEqual([2, 300]);
    const vd = (await other(`ventas-detalle?from=${ymdAgo(29)}&to=${ymdAgo(0)}&limit=100`)).body;
    const row = (name: string) => vd.filas.find((f: Row) => f.nombre === name);
    expect([row(onlyLoss.name).margenCents, row(edge30.name).margenCents]).toEqual([-3_000, -500]);
    expect(out.filas[0].perdidaCents).toBeGreaterThanOrEqual(-row(mixed.name).margenCents);
    expect(vd.totales.piezasSinCosto).toBe(out.piezasSinCosto);
  });

  /** Lo que el panel muestra, con los nombres de §4. */
  const fromPanel = (i: Row) => ({
    clase: i.kind === 'sku' ? 'producto' : 'pieza',
    estado: i.status === 'blocked' ? 'frenada' : 'liberada',
    piezas: i.kind === 'sku' ? i.piecesCount : 1,
    costoNetoPromedioCents: i.avgCostNetCents,
    mercadoCents: i.marketPriceCents,
    precioPropioCents: i.kind === 'sku' ? null : i.ownPriceCents,
    minimoCents: i.minPriceCents ?? null,
    perdidaTotalCents: i.estLossTotalCents,
    piezasSinCosto: i.kind === 'sku' ? i.zeroCostPieces : null,
    costoDudoso: i.kind === 'sku' ? i.suspect : null,
  });
  const numbers = (f: Row) => Object.fromEntries(Object.keys(fromPanel({})).map((k) => [k, f[k]]));

  it('E-6: el freno en los 3 modos = la pantalla «Frenadas por costo» (`apagado`: solo modo, parámetros y piezas sin costo)', async () => {
    const [sku, own, free] = await Promise.all(Array.from({ length: 3 }, () => w.card({ finishes: ['normal'] })));
    await w.market(sku.id, 'normal', 10_000);
    await w.market(own.id, 'normal', 10_000);
    await piece(sku.id, { acquisitionCostCents: 90_000, status: 'listed' });
    await piece(sku.id, { acquisitionCostCents: null, status: 'listed' });
    const ownPiece = await piece(own.id, { acquisitionCostCents: 80_000, status: 'listed', listCents: 2_500 });
    await floorRow(sku.id, { avgCostNetCents: 90_000, minCostCents: 90_000, maxCostCents: 90_000, marketPriceCents: 10_000, estLossPerPieceCents: 81_000, zeroCostPieces: 1 });
    await floorRow(free.id, { status: 'released', minPriceCents: 3_000, belowCost: true, estLossPerPieceCents: 100 });
    // Una fila de caché de pieza que la medición en vivo NO daría: en `on` se ve, en `prueba` no.
    await api().costFloorPiece.create({
      data: { pieceId: ownPiece, skuKey: skuKey(own.id), source: 'piece', ownPriceCents: 1_111, avgCostNetCents: 2_222, netCents: 111, lossCents: 2_111, status: 'held', evaluatedAt: new Date() },
    });
    const unknownWhere = { ownerType: 'platform' as const, productType: 'raw' as const, status: { in: ['in_stock' as const, 'listed' as const] }, OR: [{ acquisitionCostCents: null }, { acquisitionCostCents: 0, costExplicit: false }] };
    const unknownCost = await api().inventoryItem.count({ where: unknownWhere });
    expect(unknownCost).toBeGreaterThan(0);

    for (const [mode, label] of [['on', 'encendido'], ['shadow', 'prueba']] as const) {
      await floorMode(mode);
      const screen = (await panel('cost-floor/skus?status=all&page=1')).body;
      const out = (await ok()).frenoCosto;
      expect([mode, out.modo, out.frenadosProductos, out.liberadosProductos, out.piezasPropiasFrenadas, out.piezasPropiasLiberadas, out.perdidaEstimadaCents, out.totalFilas]).toEqual([
        mode, label, screen.totals.blocked, screen.totals.released, screen.totals.blockedPieces, screen.totals.releasedPieces, screen.totals.estLossTotalCents, screen.total,
      ]);
      expect(out.filas.map(numbers)).toEqual(screen.items.map(fromPanel));
      expect([out.liberadosBajoCosto, out.piezasSinCosto]).toEqual([1, unknownCost]);
      expect(out.parametros).toEqual({ costoMinimoCents: expect.any(Number), margenRecuperacionBps: expect.any(Number), margenSugeridoBps: expect.any(Number), incluyeCargoFijo: expect.any(Boolean) });
      const ownRow = out.filas.find((f: Row) => f.clase === 'pieza' && f.nombre === own.name);
      expect([mode, ownRow.precioPropioCents === 1_111]).toEqual([mode, mode === 'on']);
      expect([ownRow.tipo, ownRow.condicion, ownRow.numero]).toEqual(['raw', 'NM', own.number]);
      const skuRow = out.filas.find((f: Row) => f.clase === 'producto' && f.nombre === sku.name);
      expect([skuRow.tipo, skuRow.condicion, skuRow.acabado, skuRow.idioma, skuRow.costoDudoso, skuRow.piezasSinCosto]).toEqual(['raw', null, 'normal', 'en', true, 1]);
    }

    await floorMode('off');
    const off = (await ok()).frenoCosto;
    expect(off).toEqual({
      modo: 'apagado', parametros: expect.any(Object), frenadosProductos: null, liberadosProductos: null, piezasPropiasFrenadas: null, piezasPropiasLiberadas: null,
      perdidaEstimadaCents: null, liberadosBajoCosto: null, piezasSinCosto: unknownCost, totalFilas: null, filas: [],
    });
  });

  it('E-7: 60 filas ⇒ 50 en cada lista, con `totalFilas`, conteos y sumas de las 60', async () => {
    const cards: WshCard[] = [];
    for (let i = 0; i < 60; i++) cards.push(await w.card({ finishes: ['normal'] }));
    for (const [i, c] of cards.entries()) {
      await reviewCase(c.id, { status: i < 45 ? 'open' : 'kept', createdAt: at(60 - i) });
      await pending(c.id, { reason: 'no_market', createdAt: at(60 - i) });
      await floorRow(c.id, { estLossPerPieceCents: 100 + i });
    }
    await sale(1, cards.map((c, i) => ({ card: c, price: 1_000, cost: 1_001 + i })));
    await floorMode('on');
    const out = await ok();
    const sumLoss = Array.from({ length: 60 }, (_, i) => i + 1).reduce((a, b) => a + b, 0);
    const p = out.preciosDetenidos;
    expect([p.porRevisar.filas.length, p.porRevisar.totalFilas, p.porRevisar.casos, p.porRevisar.conservados]).toEqual([50, 60, 45, 15]);
    expect([p.sinPrecio.venta.filas.length, p.sinPrecio.venta.totalFilas, p.sinPrecio.venta.entradas]).toEqual([50, 60, 60]);
    expect([p.porRevisar.filas[0].dias, p.sinPrecio.venta.filas[0].dias]).toEqual([60, 60]);
    const v = out.ventasBajoCosto;
    expect([v.filas.length, v.totalFilas, v.piezas, v.ventaNetaCents, v.perdidaCents, v.costoNetoCents]).toEqual([50, 60, 60, 60_000, sumLoss, 60_000 + sumLoss]);
    expect([v.filas[0].perdidaCents, v.filas[49].perdidaCents]).toEqual([60, 11]);
    const f = out.frenoCosto;
    const lossAll = Array.from({ length: 60 }, (_, i) => 100 + i).reduce((a, b) => a + b, 0);
    expect([f.filas.length, f.totalFilas, f.frenadosProductos, f.perdidaEstimadaCents]).toEqual([50, 60, 60, lossAll]);
  });

  it('E-8: nada de §5 sale (respuestas, errores, logs, auditoría) y las claves == `lectura-keys.json`', async () => {
    const [a, b, c] = await Promise.all(Array.from({ length: 3 }, () => w.card({ finishes: ['normal'] })));
    const caseId = await reviewCase(a.id, { sealedProductId: null });
    const pendingId = await pending(b.id, { reason: 'no_market' });
    const code = await api().discountCode.create({ data: { code: `${SENT}CODE`.toUpperCase(), kind: 'percent', percentPct: 10, startsAt: new Date(), createdByUserId: adminId } });
    mine.codes.push(code.id);
    const orderId = await sale(1, [{ card: a, price: 4_123, cost: 10_000 }], { discountCents: 777 });
    await api().discountRedemption.create({ data: { codeId: code.id, orderId, customerEmail: `${SENT}@example.test`, status: 'consumed', consumedAt: new Date() } as never });
    const skuPiece = await piece(c.id, { acquisitionCostCents: 9_000, status: 'listed', listCents: 2_500, certNumber: `${SENT}-cert` });
    await w.market(c.id, 'normal', 5_000);
    await floorRow(c.id, { status: 'released', minPriceCents: 3_000 });
    await api().costFloorPiece.create({
      data: { pieceId: skuPiece, skuKey: skuKey(c.id), source: 'piece', ownPriceCents: 2_900, avgCostNetCents: 9_000, netCents: 2_000, lossCents: 7_000, status: 'held', evaluatedAt: new Date() },
    });
    await floorMode('on');
    const pieces = await api().inventoryItem.findMany({ where: { id: { in: mine.pieces } }, select: { id: true, folio: true } });
    const order = await api().order.findUniqueOrThrow({ where: { id: orderId }, select: { orderNumber: true } });

    const writes: string[] = [];
    for (const stream of [process.stdout, process.stderr]) {
      jest.spyOn(stream, 'write').mockImplementation(((chunk: unknown) => (writes.push(String(chunk)), true)) as never);
    }
    for (const m of ['log', 'warn', 'error', 'info', 'debug'] as const) jest.spyOn(console, m).mockImplementation((...x) => void writes.push(x.join(' ')));
    const rest = await get();
    const viaMcp = await mcp();
    const badArgs = await mcp({ refId: `${SENT}-arg` });
    const unauth = await get('', `${SENT}-token`);
    const turn = w.h.app.get(FirstPageTurn);
    await turn.acquire(0);
    const { LecturaAlertasService } = await import('../../src/modules/lectura/lectura-alertas.service');
    const svc = w.h.app.get(LecturaAlertasService);
    const prevWait = svc.turnWaitMs;
    svc.turnWaitMs = 0;
    const busy = await get();
    svc.turnWaitMs = prevWait;
    turn.release();
    jest.restoreAllMocks();

    expect([rest.status, viaMcp.body.result?.isError, badArgs.body.error?.code, unauth.status, busy.status, busy.headers['retry-after']]).toEqual([200, false, -32602, 401, 429, '5']);
    // control: la siembra SÍ llega a las cuatro listas (si no, «0 apariciones» sería vacuidad).
    const out = rest.body;
    expect(
      [out.preciosDetenidos.porRevisar.filas.length, out.preciosDetenidos.sinPrecio.venta.filas.length, out.ventasBajoCosto.filas.length, out.frenoCosto.filas.length].every((n) => n > 0),
    ).toBe(true);
    const audits = JSON.stringify(await api().auditLog.findMany({ where: { action: 'lectura.read', entityId: { in: tokenIds } } }));
    const everything = [rest.text, viaMcp.text, badArgs.text.replace(`unknown argument: refId`, ''), unauth.text, busy.text, writes.join(''), audits].join('\n');
    const forbidden = [
      SENT, SENT.toUpperCase(), caseId, pendingId, orderId, order.orderNumber!, adminId, ...pieces.flatMap((p) => [p.id, p.folio]), a.id, b.id, c.id, '5570000000',
    ];
    expect(forbidden.filter((v) => everything.includes(v))).toEqual([]);
    const got = [...keyPaths(out)].sort();
    const forbiddenKeys = /\.(cardId|id|orderId|refId|pieceId|skuKey|releasedBy|resolvedByUserId|quotesSnapshot|code|discount\w*|folio|userId|at|seller\w*|customer\w*)$/i;
    expect(got.filter((k) => forbiddenKeys.test(k))).toEqual([]);
    const fixture = JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8'));
    if (process.env.LECTURA_KEYS_WRITE === '1' && !process.env.CI) writeFileSync(KEYS_FIXTURE, JSON.stringify({ ...fixture, alertas: got }, null, 2) + '\n');
    expect(got).toEqual(JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8')).alertas);
  });

  /** Huella de TODAS las tablas (menos las dos que §6 permite, que se miran aparte). */
  async function dbPrint() {
    const tables = await api().$queryRaw<{ t: string }[]>`SELECT tablename::text AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`;
    const out: Record<string, string> = {};
    for (const { t } of tables) {
      if (t === 'AuditLog' || t === 'MarketingApiToken') continue;
      const [r] = await api().$queryRawUnsafe<{ h: string }[]>(`SELECT count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS h FROM "${t}" x`);
      out[t] = r.h;
    }
    return out;
  }
  const changed = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).filter((k) => a[k] !== b[k]);

  it('E-9: 0 filas cambiadas salvo §6 (freno encendido y en prueba), sin precio encolado', async () => {
    const [noPrice, sku] = await Promise.all([w.card({ finishes: ['normal'] }), w.card({ finishes: ['normal'] })]);
    await piece(noPrice.id, { acquisitionCostCents: 9_000, status: 'listed' }); // sin referencia de mercado
    await piece(noPrice.id, { acquisitionCostCents: 9_000, status: 'listed', listCents: 2_500 });
    await w.market(sku.id, 'normal', 10_000);
    await piece(sku.id, { acquisitionCostCents: 90_000, status: 'listed' });
    await floorRow(noPrice.id); // fila de SKU para la pieza con precio propio y otra sin fila (mide `Pm` en vivo)
    await reviewCase(sku.id);
    await pending(sku.id);
    await sale(1, [{ card: sku, price: 1_000, cost: 2_000 }]);
    for (const mode of ['on', 'shadow'] as const) {
      await floorMode(mode);
      if (mode === 'shadow') await api().costFloorSku.deleteMany({}); // en prueba, las piezas sin fila de SKU miden su mercado en vivo
      const token = await api().marketingApiToken.findUniqueOrThrow({ where: { id: tokenIds[0] } });
      const audits = await api().auditLog.count();
      const before = await dbPrint();
      await ok();
      await new Promise((r) => setTimeout(r, 1_500)); // nada se encola para después
      expect([mode, changed(before, await dbPrint())]).toEqual([mode, []]);
      expect(await api().auditLog.count()).toBe(audits + 1);
      const after = await api().marketingApiToken.findUniqueOrThrow({ where: { id: tokenIds[0] } });
      expect({ ...after, lastUsedAt: null }).toEqual({ ...token, lastUsedAt: null });
    }
  });

  it('E-9: con `inventario` a la vez nunca hay dos calculando (turno compartido)', async () => {
    const { LecturaAlertasService } = await import('../../src/modules/lectura/lectura-alertas.service');
    let now = 0;
    let max = 0;
    let calls = 0;
    const watch = (svc: object) => {
      const real = (svc as any).compute.bind(svc);
      jest.spyOn(svc as any, 'compute').mockImplementation(async (...a: unknown[]) => {
        calls += 1;
        max = Math.max(max, (now += 1));
        await new Promise((r) => setTimeout(r, 150));
        try {
          return await real(...a);
        } finally {
          now -= 1;
        }
      });
    };
    watch(w.h.app.get(LecturaAlertasService));
    watch(w.h.app.get(LecturaInventarioService));
    const all = await Promise.all([get(), other('inventario?limit=1'), get(), other('inventario?limit=1')]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect([calls, max]).toEqual([4, 1]);
  });

  it('E-9: 5 000 piezas en menos de 10 s (freno encendido y en prueba)', async () => {
    const cards: WshCard[] = [];
    for (let i = 0; i < 100; i++) cards.push(await w.card({ finishes: ['normal'] }));
    for (const c of cards) await w.market(c.id, 'normal', 10_000);
    const data = Array.from({ length: 5_000 }, (_, i) => ({
      id: randomUUID(),
      folio: `ALR-${RUN}-${i}`,
      cardId: cards[i % 100].id,
      productType: 'raw' as const,
      rawCondition: 'NM' as const,
      finish: 'normal' as const,
      ownerType: 'platform' as const,
      status: 'listed' as const,
      acquisitionType: 'compra' as const,
      acquisitionCostCents: i % 7 === 0 ? null : 90_000,
      listPriceCents: i % 2 === 0 ? 2_500 : null,
    }));
    mine.pieces.push(...data.map((d) => d.id));
    await api().inventoryItem.createMany({ data });
    for (const c of cards.slice(0, 60)) await floorRow(c.id);
    const times: string[] = [];
    for (const mode of ['on', 'shadow'] as const) {
      await floorMode(mode);
      const t0 = Date.now();
      const out = await ok();
      const ms = Date.now() - t0;
      times.push(`${mode}=${ms}ms filas=${out.frenoCosto.totalFilas}`);
      expect([mode, ms < 10_000]).toEqual([mode, true]);
      if (mode === 'shadow') expect(out.frenoCosto.piezasPropiasFrenadas).toBeGreaterThanOrEqual(2_000);
    }
    process.stdout.write(`E-9 tiempos: ${times.join(' · ')}\n`);
  });
});
