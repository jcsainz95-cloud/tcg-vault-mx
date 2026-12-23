/**
 * lectura-ventas-detalle.e2e-spec.ts — 🔒💰 §LECTURA-2 lote B (API_CONTRACT_LECTURA_2B §8, B-1..B-11) por HTTP contra Postgres
 * REAL, sin mocks de guards, pipes, filtro ni Prisma. Todo lo sembrado cuelga de sets `VD-L2 …` (prefijo `l2-vd-`) y de pedidos
 * `L2-VD-…`, en fechas de 2023 que ninguna otra suite usa; se borra al final.
 */
import { randomUUID } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { mx } from './helpers/sales-db';
import { LecturaInventarioService } from '../../src/modules/lectura/lectura-inventario.service';
import { LecturaVentasDetalleService } from '../../src/modules/lectura/lectura-ventas-detalle.service';
import { parseVentasDetalleQuery } from '../../src/modules/lectura/lectura-ventas-detalle';

jest.setTimeout(300_000);

const KEYS_FIXTURE = join(__dirname, 'fixtures', 'lectura-keys.json');
const PREFIX = 'l2-vd-';
const ORDER_PREFIX = 'L2-VD-';
let ipSeq = 0;
const freshIp = () => `198.51.${111 + Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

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

type Row = Record<string, any>;
interface PieceSpec {
  card: string;
  unit: number;
  unitDiscount?: number;
  /** Atributos de la pieza vendida. */
  over?: Record<string, unknown>;
}
interface SaleSpec {
  at: Date;
  status?: 'settled' | 'refunded' | 'chargeback' | 'pending' | 'failed';
  conv?: 'IVA_EXCLUSIVE' | 'IVA_INCLUSIVE';
  items: PieceSpec[];
  accessory?: { unit: number; quantity: number; unitCost: number | null };
  bundle?: { unit: number; componentCost: number; componentQty: number };
  discountCents?: number;
  guest?: string;
}

describe('E2E — §LECTURA-2 lote B: ventas-detalle', () => {
  let h: E2EHarness;
  let adminJwt: string;
  let customerId: string;
  let adminId: string;
  let reader: string;
  const tokenIds: string[] = [];
  const accessoryIds: string[] = [];
  let seq = 0;

  const mkSet = (tag: string) => h.prisma.cardSet.create({ data: { id: randomUUID(), externalId: `${PREFIX}${tag}-${Date.now()}`, name: `VD-L2 ${tag}` } });
  const mkCard = (setId: string, name: string, number = String(++seq)) =>
    h.prisma.card.create({ data: { id: randomUUID(), externalId: `${PREFIX}${randomUUID()}`, setId, name, number } });
  const mkPiece = (cardId: string, over: Record<string, unknown> = {}) =>
    h.prisma.inventoryItem.create({
      data: { folio: `L2-VD-${randomUUID()}`, cardId, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: 1000, status: 'delivered', ...over } as never,
    });

  async function mkSale(s: SaleSpec) {
    const conv = s.conv ?? 'IVA_EXCLUSIVE';
    const status = s.status ?? 'settled';
    const subtotal =
      s.items.reduce((a, i) => a + i.unit, 0) + (s.accessory ? s.accessory.unit * s.accessory.quantity : 0) + (s.bundle ? s.bundle.unit : 0);
    const order = await h.prisma.order.create({
      data: {
        orderNumber: `${ORDER_PREFIX}${randomUUID()}`,
        ...(s.guest ? { guestEmail: s.guest, fulfillmentMode: 'direct_ship' as const, shippingAddressSnapshot: { recipientName: 'Persona VD', street: 'Calle VD 77', phone: '5577776666' } } : { userId: customerId, fulfillmentMode: 'vault' as const }),
        status,
        settledAt: status === 'pending' || status === 'failed' ? null : s.at,
        createdAt: s.at,
        subtotalCents: subtotal,
        discountCents: s.discountCents ?? 0,
        processingFeeCents: 0,
        ivaCents: 0,
        totalCents: subtotal,
        ivaRatePct: 16,
        priceConvention: conv,
        feeConvention: 'FEE_ON_TOP',
      },
    });
    const items: { id: string; pieceId: string; folio: string }[] = [];
    for (const it of s.items) {
      const piece = await mkPiece(it.card, it.over);
      const oi = await h.prisma.orderItem.create({
        data: { orderId: order.id, inventoryItemId: piece.id, cardSnapshot: {}, unitPriceCents: it.unit, unitDiscountCents: it.unitDiscount ?? 0 },
      });
      items.push({ id: oi.id, pieceId: piece.id, folio: piece.folio });
    }
    const sold = { status: 'sold' as const, soldAt: s.at, reservedUntil: s.at, snapshot: {} };
    let accessoryLineId: string | null = null;
    const acc = async () => {
      const a = await h.prisma.accessory.create({ data: { name: `VD acc ${randomUUID().slice(0, 8)}`, category: 'sleeves', priceCents: 100, unitCostCents: 1, stockQty: 0 } });
      accessoryIds.push(a.id);
      return a.id;
    };
    if (s.accessory) {
      const line = await h.prisma.orderAccessoryLine.create({
        data: { orderId: order.id, kind: 'accessory', accessoryId: await acc(), quantity: s.accessory.quantity, unitPriceCents: s.accessory.unit, unitCostCents: s.accessory.unitCost, ...sold },
      });
      accessoryLineId = line.id;
    }
    if (s.bundle) {
      await h.prisma.orderAccessoryLine.create({
        data: {
          orderId: order.id,
          kind: 'energy_bundle',
          quantity: 1,
          unitPriceCents: s.bundle.unit,
          metaDeckId: randomUUID(),
          metaDeckListId: randomUUID(),
          deckSlug: 'vd',
          deckName: 'VD',
          deckOrderItemIds: [items[0].id],
          ...sold,
          components: { create: [{ accessoryId: await acc(), energyType: 'fire', quantity: s.bundle.componentQty, unitCostCents: s.bundle.componentCost }] },
        },
      });
    }
    return { id: order.id, orderNumber: order.orderNumber!, items, accessoryLineId, subtotal };
  }

  /** Reembolso de tarjeta `submitted` el instante `at` (mercancía y envío con IVA DENTRO de `merch`/`ship`). */
  async function mkRefund(at: Date, over: Record<string, unknown>) {
    const d = { merchandiseCents: 0, merchandiseIvaCents: 0, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0, ...over } as Record<string, any>;
    return h.prisma.paymentRefund.create({
      data: {
        idempotencyKey: `l2-vd-${randomUUID()}`,
        stripeRefundId: `re_l2vd_${randomUUID()}`,
        kind: 'order_remaining',
        status: 'submitted',
        submittedAt: at,
        requestedByUserId: adminId,
        requestedByRole: 'super_admin',
        amountCents: d.merchandiseCents + d.shippingCents + d.processingFeeCents,
        ...d,
      } as never,
    });
  }

  /** SPEI pagado el instante `at` por una venta `orderId` (la pieza llegó mal tras un retiro). */
  async function mkSpei(at: Date, orderId: string, pieceId: string, merch: number, iva: number) {
    const shipment = await h.prisma.shipmentRequest.create({
      data: { userId: customerId, addressSnapshot: {}, status: 'solicitado', shippingFeeCents: 0, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP' } as never,
    });
    const line = await h.prisma.shipmentItem.create({ data: { shipmentRequestId: shipment.id, inventoryItemId: pieceId } as never });
    return h.prisma.manualRefund.create({
      data: {
        idempotencyKey: `l2-vd-${randomUUID()}`,
        source: 'withdrawal_delivered',
        status: 'paid',
        customerUserId: customerId,
        orderId,
        shipmentItemId: line.id,
        deliveredReason: 'arrived_damaged',
        deliveredNote: 'nota privada VD',
        amountCents: merch,
        merchandiseCents: merch,
        merchandiseIvaCents: iva,
        processingFeeCents: 0,
        compensationCents: 0,
        createdByUserId: adminId,
        paidAt: at,
        paidByUserId: adminId,
      },
    });
  }

  const get = (path: string, qs = '', token = reader) => h.api('GET', `/lectura/${path}${qs ? `?${qs}` : ''}`, { token, headers: { 'x-forwarded-for': freshIp() } });
  const vd = (qs = '') => get('ventas-detalle', qs);
  const ok = async (qs: string) => {
    const res = await vd(qs);
    expect([qs, res.status, res.status === 200 ? '' : res.text]).toEqual([qs, 200, '']);
    return res.body as { desde: string; hasta: string; orden: string; totalFilas: number; siguienteCursor: string | null; filas: Row[]; totales: any; periodo: any };
  };
  const range = (from: string, to = from, extra = '') => `from=${from}&to=${to}&limit=100${extra ? `&${extra}` : ''}`;
  const rpc = (json: unknown, token = reader) => h.api('POST', '/lectura/mcp', { token, headers: { 'x-forwarded-for': freshIp() }, json: json as never });
  const mcpCall = (name: string, args: Record<string, unknown>) => rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

  async function cleanup() {
    const cards = (await h.prisma.card.findMany({ where: { externalId: { startsWith: PREFIX } }, select: { id: true } })).map((c) => c.id);
    const items = (await h.prisma.inventoryItem.findMany({ where: { cardId: { in: cards } }, select: { id: true } })).map((i) => i.id);
    const orders = (await h.prisma.order.findMany({ where: { orderNumber: { startsWith: ORDER_PREFIX } }, select: { id: true } })).map((o) => o.id);
    const shipments = (await h.prisma.shipmentItem.findMany({ where: { inventoryItemId: { in: items } }, select: { shipmentRequestId: true } })).map((s) => s.shipmentRequestId);
    const lines = (await h.prisma.orderAccessoryLine.findMany({ where: { orderId: { in: orders } }, select: { id: true } })).map((l) => l.id);
    await h.prisma.manualRefund.deleteMany({ where: { idempotencyKey: { startsWith: PREFIX } } });
    await h.prisma.paymentRefund.deleteMany({ where: { idempotencyKey: { startsWith: PREFIX } } });
    await h.prisma.shipmentItem.deleteMany({ where: { inventoryItemId: { in: items } } });
    await h.prisma.shipmentRequest.deleteMany({ where: { id: { in: shipments } } });
    await h.prisma.orderEnergyBundleComponent.deleteMany({ where: { lineId: { in: lines } } });
    await h.prisma.orderAccessoryLine.deleteMany({ where: { id: { in: lines } } });
    await h.prisma.orderItem.deleteMany({ where: { orderId: { in: orders } } });
    await h.prisma.order.deleteMany({ where: { id: { in: orders } } });
    await h.prisma.listingPrice.deleteMany({ where: { inventoryItemId: { in: items } } });
    await h.prisma.inventoryItem.deleteMany({ where: { id: { in: items } } });
    await h.prisma.card.deleteMany({ where: { id: { in: cards } } });
    await h.prisma.cardSet.deleteMany({ where: { externalId: { startsWith: PREFIX } } });
    await h.prisma.accessory.deleteMany({ where: { id: { in: accessoryIds } } });
    accessoryIds.length = 0;
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    adminJwt = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const userId = async (email: string) => (await h.prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })).id;
    customerId = await userId(E2E_USERS.customer.email);
    adminId = await userId(E2E_USERS.admin.email);
    await h.prisma.marketingApiToken.updateMany({ where: { scope: 'finance-reader', revokedAt: null }, data: { revokedAt: new Date() } });
    const r = await h.api('POST', '/admin/lectura/tokens', { token: adminJwt, json: { label: 'e2e ventas detalle' } });
    expect(r.status).toBe(201);
    reader = r.body.token;
    tokenIds.push(r.body.id);
    await cleanup();
  });

  afterEach(async () => {
    if (h) await cleanup();
  });

  afterAll(async () => {
    if (!h) return;
    await cleanup();
    await h.prisma.auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: { in: tokenIds } } });
    await h.prisma.marketingApiToken.deleteMany({ where: { id: { in: tokenIds } } });
    await h.close();
  });

  it('B-1: tools/list = 8 solo lectura, 1.5.0, instructions nombra ventas_detalle; MCP ≡ REST; auditoría; argumentos cerrados; 401', async () => {
    const set = await mkSet('mcp');
    const card = await mkCard(set.id, 'Paridad VD');
    await mkSale({ at: mx('2023-07-03', 12), items: [{ card: card.id, unit: 1000 }] });

    const list = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const tools = list.body.result.tools as any[];
    expect(tools.map((t) => t.name)).toEqual(['ventas', 'finanzas', 'mas_vendido', 'inventario', 'ventas_detalle', 'demanda', 'compras', 'alertas']);
    expect(tools.every((t) => t.annotations.readOnlyHint === true && t.inputSchema.additionalProperties === false)).toBe(true);
    expect(Object.keys(tools[4].inputSchema.properties).sort()).toEqual(['cursor', 'from', 'limit', 'orden', 'preset', 'sinCosto', 'texto', 'tipo', 'to']);
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    expect(init.body.result.serverInfo.version).toBe('1.5.0');
    expect(init.body.result.instructions).toContain('ventas_detalle');

    const rest = await ok(range('2023-07-03', '2023-07-03', 'sinCosto=false'));
    expect(rest.filas).toHaveLength(1);
    const mcp = await mcpCall('ventas_detalle', { from: '2023-07-03', to: '2023-07-03', limit: 100, sinCosto: false });
    expect(mcp.body.result.isError).toBe(false);
    const strip = ({ calculadoEn: _c, ...x }: any) => x;
    expect(strip(JSON.parse(mcp.body.result.content[0].text))).toEqual(strip(rest));

    const audit = await h.prisma.auditLog.findMany({ where: { action: 'lectura.read', entityId: tokenIds[0] }, orderBy: { createdAt: 'desc' }, take: 2 });
    expect(audit.map((a) => a.after)).toEqual([
      { route: 'ventas-detalle', period: '2023-07-03..2023-07-03', rows: 1, canal: 'mcp' },
      { route: 'ventas-detalle', period: '2023-07-03..2023-07-03', rows: 1 },
    ]);

    for (const args of [{ groupBy: 'day' }, { orderId: 'x' }, { from: '2023-07-03', to: '2023-07-03', diasMin: 1 }, { sinCosto: 'true' }, { limit: '5' }]) {
      const res = await mcpCall('ventas_detalle', args);
      expect([args, res.body.error?.code]).toEqual([args, -32602]);
    }
    // parámetro repetido en REST ⇒ 400 (LEC-S4)
    for (const qs of ['preset=today&preset=last7', 'orden[]=dia', 'from=2023-07-03&from=2023-07-04&to=2023-07-04']) {
      const res = await vd(qs);
      expect([qs, res.status, res.body.error?.code]).toEqual([qs, 400, 'VALIDATION_ERROR']);
    }

    const mk = await h.api('POST', '/admin/marketing/tokens', { token: adminJwt, json: { label: 'e2e vd marketing' } });
    tokenIds.push(mk.body.id);
    const revoked = await h.api('POST', '/admin/lectura/tokens', { token: adminJwt, json: { label: 'e2e vd revocada' } });
    tokenIds.push(revoked.body.id);
    await h.prisma.marketingApiToken.update({ where: { id: revoked.body.id }, data: { revokedAt: new Date() } });
    for (const t of [mk.body.token, adminJwt, revoked.body.token, undefined]) {
      const res = await h.api('GET', '/lectura/ventas-detalle', { token: t, headers: { 'x-forwarded-for': freshIp() } });
      expect(res.status).toBe(401);
    }
  });

  it('B-2: cuadres §5.1-5 (raw, gradeada, sellado, accesorio, paquete, descuento, contracargo, ambas convenciones de IVA)', async () => {
    const set = await mkSet('cuadre');
    const raw = await mkCard(set.id, 'Cuadre raw');
    const graded = await mkCard(set.id, 'Cuadre graded');
    const box = await mkCard(set.id, 'Cuadre caja');
    const gradedOver = { productType: 'graded', rawCondition: null, gradingCompany: 'PSA', gradeValue: '10' };
    const sealedOver = { productType: 'sealed', rawCondition: null, sealedSubtype: 'box', sealedProductName: 'Caja VD', sealedCondition: 'mint' };
    const o1 = await mkSale({
      at: mx('2023-08-01', 10),
      conv: 'IVA_INCLUSIVE',
      items: [
        { card: raw.id, unit: 11_600, over: { acquisitionCostCents: 5000 } },
        { card: graded.id, unit: 23_200, over: { ...gradedOver, acquisitionCostCents: 9000 } },
        { card: box.id, unit: 5801, over: { ...sealedOver, acquisitionCostCents: 4001, acquisitionCostIvaCents: 552 } },
      ],
      accessory: { unit: 1501, quantity: 2, unitCost: 400 },
      bundle: { unit: 999, componentCost: 10, componentQty: 3 },
    });
    await mkSale({ at: mx('2023-08-02', 10), discountCents: 500, items: [{ card: raw.id, unit: 10_000, unitDiscount: 500, over: { acquisitionCostCents: 4000 } }], accessory: { unit: 333, quantity: 1, unitCost: null } });
    await mkSale({ at: mx('2023-08-03', 10), status: 'chargeback', items: [{ card: raw.id, unit: 5000, over: { acquisitionCostCents: 2000 } }] });
    const o4 = await mkSale({ at: mx('2023-08-03', 11), status: 'refunded', conv: 'IVA_INCLUSIVE', guest: 'vd-guest@example.test', items: [{ card: raw.id, unit: 7001, over: { acquisitionCostCents: null } }] });
    await mkSale({ at: mx('2023-08-03', 12), status: 'pending', items: [{ card: raw.id, unit: 999_999 }] });
    await mkRefund(mx('2023-08-04', 9), { kind: 'order_full', orderId: o4.id, merchandiseCents: 7001, merchandiseIvaCents: 966, shippingCents: 1160, shippingIvaCents: 160, processingFeeCents: 100 });
    await mkRefund(mx('2023-08-05', 9), { orderId: o1.id, orderItemId: o1.items[1].id, merchandiseCents: 23_200, merchandiseIvaCents: 3200 });
    await mkRefund(mx('2023-08-05', 10), { orderId: o1.id, merchandiseCents: 1001, merchandiseIvaCents: 138 });
    await mkRefund(mx('2023-08-05', 11), { kind: 'item_delivered', deliveredReason: 'arrived_damaged', reason: 'vd', orderId: o1.id, orderAccessoryLineId: o1.accessoryLineId, accessoryQty: 1, merchandiseCents: 1501, merchandiseIvaCents: 207 });

    const q = 'from=2023-08-01&to=2023-08-07';
    const out = await ok(`${q}&limit=100`);
    const ventas = (await get('ventas', q)).body;
    const { pnl } = (await get('finanzas', q)).body;
    const p = out.periodo;
    const sum = (f: (r: Row) => number, rows: Row[] = out.filas) => rows.reduce((a, r) => a + f(r), 0);
    // §5.1
    expect(p.ventaNetaCents).toBe(ventas.totals.netSalesCents);
    expect(sum((r) => r.ventaNetaCents) + p.ventaNetaFueraDeFilasCents).toBe(p.ventaNetaCents);
    // §5.2
    for (const tipo of ['raw', 'graded', 'sealed']) {
      const rows = out.filas.filter((r) => r.tipo === tipo);
      expect([tipo, sum((r) => r.piezas, rows), sum((r) => r.ventaNetaCents, rows)]).toEqual([tipo, ventas.mix.byProductType[tipo].pieces, ventas.mix.byProductType[tipo].netCents]);
    }
    // §5.3
    expect(p.reembolsoMercanciaCents + p.reembolsoEnvioCents).toBe(ventas.totals.refunds.netCents);
    expect(sum((r) => r.reembolsoCents) + p.reembolsoFueraDeFilasCents).toBe(p.reembolsoMercanciaCents);
    // §5.4 y §5.5
    expect(p.ventaNetaCents - p.ventaNetaContracargoCents).toBe(pnl.incomeCents);
    expect(p.costoNetoCents).toBe(pnl.cogsCents);
    // control de no vacuidad: cada pieza del cuadre pesa
    expect([p.ventaNetaFueraDeFilasCents, p.ventaNetaContracargoCents, p.costoNetoCents, p.reembolsoFueraDeFilasCents, p.reembolsoEnvioCents].every((v) => v > 0)).toBe(true);
    expect(new Set(out.filas.map((r) => r.tipo))).toEqual(new Set(['raw', 'graded', 'sealed']));
    expect(out.filas.some((r) => r.dia === '2023-08-03' && r.piezas === 2)).toBe(true); // contracargo y reembolsado, incluidos
    // costo de contracargos: en filas, no en `periodo.costoNetoCents`
    expect(sum((r) => r.costoNetoCents ?? 0)).toBe(5000 + 9000 + (4001 - 552) + 4000 + 2000);
    expect(p.costoNetoCents).toBe(5000 + 9000 + (4001 - 552) + 4000 + 2 * 400 + 3 * 10);
    // del pedido entero: repartido por lo cobrado, la parte de accesorios queda fuera de filas
    expect(p.reembolsoFueraDeFilasCents).toBeGreaterThan(1501 - 207);
    // eslint-disable-next-line no-console
    console.log(`B-2 cuadre: ${JSON.stringify(p)} · ventas netSales ${ventas.totals.netSalesCents}, refunds ${ventas.totals.refunds.netCents} · finanzas income ${pnl.incomeCents}, cogs ${pnl.cogsCents} · Σ filas venta ${sum((r) => r.ventaNetaCents)}, reembolso ${sum((r) => r.reembolsoCents)}, costo ${sum((r) => r.costoNetoCents ?? 0)}`);
    // `periodo` ignora los filtros y los totales no
    const filtrado = await ok(`${q}&tipo=sellado`);
    expect(filtrado.periodo).toEqual(p);
    // sellado: la fila de su venta y la del reembolso del pedido entero cuatro días después (piezas 0)
    expect(filtrado.filas.map((r) => [r.tipo, r.dia, r.piezas])).toEqual([['sealed', '2023-08-05', 0], ['sealed', '2023-08-01', 1]]);
    expect(filtrado.totales.ventaNetaCents).toBe(ventas.mix.byProductType.sealed.netCents);
  });

  it('B-3: venta 23:30 CDMX cae en ese día; dos pedidos, mismo artículo y día ⇒ una fila', async () => {
    const set = await mkSet('dia');
    const card = await mkCard(set.id, 'Nocturna VD');
    await mkSale({ at: mx('2023-08-15', 23, 30), items: [{ card: card.id, unit: 1000, over: { acquisitionCostCents: 100 } }] });
    await mkSale({ at: mx('2023-08-15', 0, 5), items: [{ card: card.id, unit: 2500, over: { acquisitionCostCents: 200 } }] });
    await mkSale({ at: mx('2023-08-16', 0, 10), items: [{ card: card.id, unit: 4000 }] });
    const d15 = await ok(range('2023-08-15'));
    expect(d15.filas).toEqual([expect.objectContaining({ dia: '2023-08-15', piezas: 2, ventaNetaCents: 3500, costoNetoCents: 300, margenCents: 3200, nombre: 'Nocturna VD', set: 'VD-L2 dia' })]);
    const both = await ok(range('2023-08-15', '2023-08-16'));
    expect(both.filas.map((r) => [r.dia, r.piezas])).toEqual([['2023-08-16', 1], ['2023-08-15', 2]]);
  });

  it('B-4: reembolso de pieza, total y SPEI de una venta anterior: en SU día; el periodo de la venta queda intacto', async () => {
    const set = await mkSet('reemb');
    const a = await mkCard(set.id, 'Reembolso pieza');
    const b = await mkCard(set.id, 'Reembolso total');
    const c = await mkCard(set.id, 'Reembolso spei');
    const oa = await mkSale({ at: mx('2023-09-04', 12), items: [{ card: a.id, unit: 1000, over: { acquisitionCostCents: 300 } }] });
    const ob = await mkSale({ at: mx('2023-09-04', 12), items: [{ card: b.id, unit: 2000, over: { acquisitionCostCents: 500 } }] });
    const oc = await mkSale({ at: mx('2023-09-04', 12), items: [{ card: c.id, unit: 3000, over: { acquisitionCostCents: 700 } }] });
    const sale = range('2023-09-04', '2023-09-08');
    const before = await ok(sale);
    await mkRefund(mx('2023-09-11', 23, 30), { orderId: oa.id, orderItemId: oa.items[0].id, merchandiseCents: 1160, merchandiseIvaCents: 160 });
    await mkRefund(mx('2023-09-12', 9), { kind: 'order_full', orderId: ob.id, merchandiseCents: 2320, merchandiseIvaCents: 320 });
    await h.prisma.order.update({ where: { id: ob.id }, data: { status: 'refunded' } });
    await mkSpei(mx('2023-09-13', 9), oc.id, oc.items[0].pieceId, 1740, 240);
    const after = await ok(sale);
    expect([after.filas, after.totales, after.periodo]).toEqual([before.filas, before.totales, before.periodo]);
    const later = await ok(range('2023-09-11', '2023-09-15'));
    const pick = (r: Row) => [r.nombre, r.dia, r.piezas, r.ventaNetaCents, r.costoNetoCents, r.margenCents, r.reembolsoCents, r.margenTrasReembolsoCents];
    expect(later.filas.map(pick)).toEqual([
      ['Reembolso spei', '2023-09-13', 0, 0, 0, 0, 1500, -1500],
      ['Reembolso total', '2023-09-12', 0, 0, 0, 0, 2000, -2000],
      ['Reembolso pieza', '2023-09-11', 0, 0, 0, 0, 1000, -1000],
    ]);
    expect(later.totales).toMatchObject({ piezas: 0, ventaNetaCents: 0, costoNetoCents: 0, margenCents: 0, reembolsoCents: 4500, margenTrasReembolsoCents: -4500 });
    // el mismo día: el reembolso resta en la fila de la venta
    await mkRefund(mx('2023-09-04', 13), { orderId: oa.id, orderItemId: null, merchandiseCents: 116, merchandiseIvaCents: 16 });
    const same = (await ok(sale)).filas.find((r) => r.nombre === 'Reembolso pieza')!;
    expect(pick(same)).toEqual(['Reembolso pieza', '2023-09-04', 1, 1000, 300, 700, 100, 600]);
  });

  it('B-5: costo NULL, 0 sin marca y regalo en una fila ⇒ margen y contadores exactos; todo sin costo ⇒ null', async () => {
    const set = await mkSet('costo');
    const card = await mkCard(set.id, 'Costos VD');
    const blind = await mkCard(set.id, 'Ciega VD');
    const costs: Record<string, unknown>[] = [
      { acquisitionCostCents: 100 },
      { acquisitionCostCents: 101, acquisitionCostIvaCents: 14 },
      { acquisitionCostCents: null },
      { acquisitionCostCents: 0, costExplicit: false },
      { acquisitionCostCents: 0, costExplicit: true },
    ];
    await mkSale({ at: mx('2023-09-18', 12), items: costs.map((over) => ({ card: card.id, unit: 1000, over })) });
    const ob = await mkSale({ at: mx('2023-09-18', 13), items: [{ card: blind.id, unit: 700, over: { acquisitionCostCents: null } }] });
    const out = await ok(range('2023-09-18'));
    const row = (n: string) => out.filas.find((r) => r.nombre === n)!;
    expect(row('Costos VD')).toMatchObject({ piezas: 5, ventaNetaCents: 5000, costoNetoCents: 187, piezasSinCosto: 2, ventaNetaSinCostoCents: 2000, margenCents: 2813, reembolsoCents: 0, margenTrasReembolsoCents: 2813 });
    expect(row('Ciega VD')).toMatchObject({ piezas: 1, ventaNetaCents: 700, costoNetoCents: null, piezasSinCosto: 1, ventaNetaSinCostoCents: 700, margenCents: null, margenTrasReembolsoCents: null });
    expect(out.totales).toEqual({ piezas: 6, ventaNetaCents: 5700, costoNetoCents: 187, ventaNetaSinCostoCents: 2700, piezasSinCosto: 3, margenCents: 2813, reembolsoCents: 0, reembolsoSinCostoCents: 0, margenTrasReembolsoCents: 2813 });
    expect((await ok(range('2023-09-18', '2023-09-18', 'sinCosto=true&texto=ciega'))).totales).toMatchObject({ piezas: 1, costoNetoCents: null, margenCents: null, margenTrasReembolsoCents: null });
    expect((await ok(range('2023-09-18', '2023-09-18', 'sinCosto=true'))).totalFilas).toBe(2);
    // capturar el costo después corrige el día pasado
    await h.prisma.inventoryItem.update({ where: { id: ob.items[0].pieceId }, data: { acquisitionCostCents: 200 } });
    expect((await ok(range('2023-09-18', '2023-09-18', 'texto=ciega'))).filas[0]).toMatchObject({ costoNetoCents: 200, margenCents: 500, piezasSinCosto: 0 });
    expect((await ok(range('2023-09-18', '2023-09-18', 'sinCosto=true'))).totalFilas).toBe(1);
  });

  it('B-11: la devolución de una pieza sin costo no baja el margen (reembolsoSinCostoCents) y Σ filas = totales', async () => {
    const set = await mkSet('devsc');
    const [a, b, c, d] = await Promise.all(['Misma fecha', 'Otra fecha', 'Mixta', 'Cruzada'].map((n) => mkCard(set.id, `${n} VD`)));
    const sinCosto = { acquisitionCostCents: null };
    const conCosto = { acquisitionCostCents: 300 };
    const oa = await mkSale({ at: mx('2023-09-25', 12), items: [{ card: a.id, unit: 500, over: sinCosto }] });
    const ob = await mkSale({ at: mx('2023-09-25', 12), items: [{ card: b.id, unit: 500, over: sinCosto }] });
    const od = await mkSale({ at: mx('2023-09-25', 12), items: [{ card: d.id, unit: 1000, over: conCosto }] });
    const oc = await mkSale({ at: mx('2023-09-27', 12), items: [{ card: c.id, unit: 1000, over: conCosto }, { card: c.id, unit: 500, over: sinCosto }] });
    await mkSale({ at: mx('2023-09-28', 12), items: [{ card: d.id, unit: 500, over: sinCosto }] });
    await mkRefund(mx('2023-09-25', 13), { orderId: oa.id, orderItemId: oa.items[0].id, merchandiseCents: 580, merchandiseIvaCents: 80 });
    await mkRefund(mx('2023-09-26', 13), { orderId: ob.id, orderItemId: ob.items[0].id, merchandiseCents: 580, merchandiseIvaCents: 80 });
    // del pedido entero: repartido por lo cobrado (1000 a la pieza con costo, 500 a la otra)
    await mkRefund(mx('2023-09-27', 13), { kind: 'order_full', orderId: oc.id, merchandiseCents: 1740, merchandiseIvaCents: 240 });
    await mkRefund(mx('2023-09-28', 13), { orderId: od.id, orderItemId: od.items[0].id, merchandiseCents: 812, merchandiseIvaCents: 112 });

    const out = await ok(range('2023-09-25', '2023-09-28'));
    const pick = (r: Row) => [r.nombre, r.dia, r.piezas, r.margenCents, r.reembolsoCents, r.reembolsoSinCostoCents, r.margenTrasReembolsoCents];
    const rows = Object.fromEntries(out.filas.map((r) => [`${r.nombre} ${r.dia}`, pick(r).slice(2)]));
    expect(rows).toEqual({
      // [piezas, margen, reembolso, reembolso sin costo, margen tras reembolso]
      'Misma fecha VD 2023-09-25': [1, null, 500, 500, null],
      'Otra fecha VD 2023-09-25': [1, null, 0, 0, null],
      'Otra fecha VD 2023-09-26': [0, 0, 500, 500, 0],
      'Mixta VD 2023-09-27': [2, 700, 1500, 500, -300],
      'Cruzada VD 2023-09-25': [1, 700, 0, 0, 700],
      'Cruzada VD 2023-09-28': [1, null, 700, 0, -700],
    });
    expect(out.totales).toEqual({ piezas: 6, ventaNetaCents: 4000, costoNetoCents: 600, ventaNetaSinCostoCents: 2000, piezasSinCosto: 4, margenCents: 1400, reembolsoCents: 3200, reembolsoSinCostoCents: 1500, margenTrasReembolsoCents: -300 });
    for (const k of Object.keys(out.totales)) expect([k, out.filas.reduce((s, r) => s + (r[k] ?? 0), 0)]).toEqual([k, out.totales[k]]);
    // lo filtrado sin nada de costo ni resta: `null`, no `0`
    expect((await ok(range('2023-09-25', '2023-09-28', 'texto=misma+fecha'))).totales).toMatchObject({ margenCents: null, reembolsoCents: 500, reembolsoSinCostoCents: 500, margenTrasReembolsoCents: null });
  });

  it('B-6: quedan/apartadas = `inventario`; agotado 0; la pieza de cliente pagada no cuenta', async () => {
    const set = await mkSet('stock');
    const card = await mkCard(set.id, 'Quedan VD');
    const gone = await mkCard(set.id, 'Agotada VD');
    const box = await mkCard(set.id, 'Caja stock VD');
    const sealedOver = { productType: 'sealed', rawCondition: null, sealedSubtype: 'box', sealedProductName: 'Caja quedan', sealedCondition: 'mint' };
    await mkSale({ at: mx('2023-09-20', 12), items: [{ card: card.id, unit: 100 }, { card: gone.id, unit: 100 }, { card: box.id, unit: 100, over: sealedOver }] });
    await mkPiece(card.id, { status: 'listed' });
    await mkPiece(card.id, { status: 'listed' });
    await mkPiece(card.id, { status: 'in_stock' });
    await mkPiece(card.id, { status: 'reserved' });
    await mkPiece(card.id, { status: 'reserved', ownerType: 'customer', ownershipStatus: 'pending', ownerUserId: customerId });
    await mkPiece(card.id, { status: 'in_custody', ownerType: 'customer', ownershipStatus: 'settled', ownerUserId: customerId });
    await mkPiece(card.id, { status: 'listed', finish: 'reverse_holo' }); // otro artículo
    await mkPiece(box.id, { ...sealedOver, status: 'listed' });
    const out = await ok(range('2023-09-20'));
    const stock = Object.fromEntries(out.filas.map((r) => [r.nombre, [r.quedan, r.apartadas]]));
    expect(out.filas).toHaveLength(3);
    expect(stock['Quedan VD']).toEqual([3, 2]);
    expect(stock['Agotada VD']).toEqual([0, 0]);
    const inv = (await get('inventario', 'texto=VD-L2+stock&limit=100')).body.filas as Row[];
    const identity = (r: Row) => JSON.stringify([r.tipo, r.cardId, r.nombre, r.numero, r.set, r.acabado, r.condicion, r.gradeadora, r.grado, r.idioma, r.version]);
    const inStock = new Map(inv.map((r) => [identity(r), [r.disponibles, r.apartadas]]));
    for (const r of out.filas) expect([r.nombre, [r.quedan, r.apartadas]]).toEqual([r.nombre, inStock.get(identity(r)) ?? [0, 0]]);
    expect(out.filas.filter((r) => inStock.has(identity(r)))).toHaveLength(2);
  });

  it('B-7: en los 4 órdenes cada fila una vez; Σ filas = totales; limit 101 y cursor ajeno/alterado ⇒ 400', async () => {
    const set = await mkSet('pag');
    const days = ['2023-10-02', '2023-10-03', '2023-10-04'];
    const sales = new Map<string, Awaited<ReturnType<typeof mkSale>>>();
    for (let i = 0; i < 7; i++) {
      const card = await mkCard(set.id, `Pagé ${i}`, String(200 + i));
      for (const [d, day] of days.entries()) {
        if ((i + d) % 3 === 0) continue;
        const n = 1 + ((i + d) % 2);
        sales.set(`${i}-${d}`, await mkSale({ at: mx(day, 12), items: Array.from({ length: n }, () => ({ card: card.id, unit: 1000 + 100 * (i % 3), over: { acquisitionCostCents: i === 4 ? null : 100 * (i % 4), costExplicit: true } })) }));
      }
    }
    // una devolución de pieza sin costo (i=4) y otra con costo (i=1), el mismo día de su venta
    for (const sale of [sales.get('4-0')!, sales.get('1-0')!]) await mkRefund(mx(days[0], 13), { orderId: sale.id, orderItemId: sale.items[0].id, merchandiseCents: 1160, merchandiseIvaCents: 160 });
    const base = 'from=2023-10-02&to=2023-10-04&texto=vd-l2+pag';
    const all = await ok(`${base}&limit=100`);
    expect([all.totalFilas, all.filas.length, all.siguienteCursor]).toEqual([14, 14, null]);
    expect([all.totales.reembolsoCents, all.totales.reembolsoSinCostoCents]).toEqual([2000, 1000]);
    for (const orden of ['dia', 'venta', 'piezas', 'margen']) {
      const seen: Row[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: Awaited<ReturnType<typeof ok>> = await ok(`${base}&limit=4&orden=${orden}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        expect([page.totalFilas, page.orden, page.desde, page.hasta]).toEqual([14, orden, '2023-10-02', '2023-10-04']);
        if (pages === 0) expect([page.totales, page.periodo]).toEqual([all.totales, all.periodo]);
        else expect([page.totales, page.periodo]).toEqual([null, null]);
        seen.push(...page.filas);
        cursor = page.siguienteCursor;
        expect(cursor == null || cursor.length <= 500).toBe(true);
        pages += 1;
      } while (cursor && pages < 10);
      expect([orden, pages, seen.length, new Set(seen.map((r) => `${r.dia}|${r.numero}`)).size]).toEqual([orden, 4, 14, 14]);
      for (const k of ['piezas', 'ventaNetaCents', 'costoNetoCents', 'ventaNetaSinCostoCents', 'piezasSinCosto', 'margenCents', 'reembolsoCents', 'reembolsoSinCostoCents', 'margenTrasReembolsoCents']) {
        expect([k, seen.reduce((s, r) => s + (r[k] ?? 0), 0)]).toEqual([k, all.totales[k]]);
      }
      // orden y desempate: valor principal, y a igualdad el día más reciente primero
      const value = (r: Row): number => (orden === 'venta' ? -r.ventaNetaCents : orden === 'piezas' ? -r.piezas : orden === 'margen' ? (r.margenCents ?? Number.MAX_SAFE_INTEGER) : 0);
      const sorted = [...seen].sort((a, b) => value(a) - value(b) || b.dia.localeCompare(a.dia));
      expect(seen.map((r) => [value(r), r.dia])).toEqual(sorted.map((r) => [value(r), r.dia]));
      if (orden === 'margen') expect(seen[seen.length - 1].margenCents).toBeNull();
    }
    const c = (await ok(`${base}&limit=4`)).siguienteCursor!;
    const enc = encodeURIComponent(c);
    const invCursor = (await get('inventario', 'limit=1')).body.siguienteCursor as string;
    expect(invCursor).toBeTruthy();
    for (const bad of [
      'limit=101',
      'limit=0',
      `${base}&cursor=${encodeURIComponent((c[0] === 'e' ? 'f' : 'e') + c.slice(1))}`,
      `${base}&orden=venta&cursor=${enc}`,
      `${base}&tipo=cartas&cursor=${enc}`,
      `from=2023-10-02&to=2023-10-04&cursor=${enc}`,
      `from=2023-10-02&to=2023-10-05&texto=vd-l2+pag&cursor=${enc}`,
      `${base}&cursor=${encodeURIComponent(invCursor)}`,
      `${base}&cursor=basura`,
      `${base}&cursor=${'a'.repeat(501)}`,
      `texto=${'a'.repeat(81)}`,
    ]) {
      const res = await vd(bad);
      expect([bad, res.status, res.body.error?.code]).toEqual([bad, 400, 'VALIDATION_ERROR']);
    }
    const crossed = await get('inventario', `cursor=${enc}`);
    expect(crossed.status).toBe(400);
    for (const [qs, field] of [['tipo=accesorios', 'tipo'], ['sinCosto=si', 'sinCosto'], ['orden=hora', 'orden'], ['preset=ayer', 'preset']]) {
      const res = await vd(qs);
      expect([qs, res.status, res.body.error.details.field, Array.isArray(res.body.error.details.allowed)]).toEqual([qs, 400, field, true]);
    }
    // entradas hostiles en `texto`: ni error ni comodines
    for (const texto of ['%', "' OR 1=1 --", '.*', '_']) expect((await ok(`from=2023-10-02&to=2023-10-04&texto=${encodeURIComponent(texto)}`)).totalFilas).toBe(0);
    expect((await ok(`from=2023-10-02&to=2023-10-04&texto=PAGE`)).totalFilas).toBeGreaterThanOrEqual(14);
  });

  it('B-7: con `preset` relativo, el cursor deja de valer cuando cambia el día', async () => {
    const set = await mkSet('preset');
    const a = await mkCard(set.id, 'Preset A');
    const b = await mkCard(set.id, 'Preset B');
    await mkSale({ at: mx('2023-10-10', 12), items: [{ card: a.id, unit: 100 }, { card: b.id, unit: 100 }] });
    const service = h.app.get(LecturaVentasDetalleService);
    const raw = { preset: 'last7', texto: 'vd-l2 preset', limit: '1' };
    const first = await service.build(parseVentasDetalleQuery(raw, new Date('2023-10-11T18:00:00Z')), new Date('2023-10-11T18:00:00Z'));
    const cursor = first.siguienteCursor!;
    expect(parseVentasDetalleQuery({ ...raw, cursor }, new Date('2023-10-11T19:00:00Z')).cursor).toBe(cursor);
    await expect(service.build(parseVentasDetalleQuery({ ...raw, cursor }, new Date('2023-10-11T19:00:00Z')), new Date('2023-10-11T19:00:00Z'))).resolves.toBeDefined();
    await expect(
      (async () => service.build(parseVentasDetalleQuery({ ...raw, cursor }, new Date('2023-10-12T18:00:00Z')), new Date('2023-10-12T18:00:00Z')))(),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('B-8: claves ≡ lectura-keys.json y nada de lo prohibido en §6 (ni en la respuesta, el cursor, los errores o la auditoría)', async () => {
    const set = await mkSet('pii');
    const card = await mkCard(set.id, 'Privada VD');
    const other = await mkCard(set.id, 'Privada VD 2');
    const location = await h.prisma.vaultLocation.create({ data: { zone: 'platform_stock', box: 'VDBOX', row: 'VDROW', slot: randomUUID().slice(0, 8), label: 'UBIC-VD-SECRETA' } });
    const sale = await mkSale({
      at: mx('2023-10-20', 16, 47),
      guest: 'vd-invitado@example.test',
      conv: 'IVA_INCLUSIVE',
      discountCents: 4321,
      items: [
        { card: card.id, unit: 11_600, unitDiscount: 4321, over: { productType: 'graded', rawCondition: null, gradingCompany: 'PSA', gradeValue: '10', certNumber: 'CERT-VD-554433', locationId: location.id } },
        { card: other.id, unit: 900 },
      ],
      accessory: { unit: 500, quantity: 1, unitCost: 1 },
    });
    const own = await mkSale({ at: mx('2023-10-20', 17), items: [{ card: card.id, unit: 1000 }] });
    const refund = await mkRefund(mx('2023-10-20', 18), { orderId: sale.id, merchandiseCents: 116, merchandiseIvaCents: 16 });
    const spei = await mkSpei(mx('2023-10-20', 19), own.id, own.items[0].pieceId, 116, 16);
    const res = await vd(range('2023-10-20'));
    expect(res.status).toBe(200);
    const page = await vd('from=2023-10-20&to=2023-10-20&limit=1');
    const cursor = page.body.siguienteCursor as string;
    const decoded = Buffer.from(cursor.split('.')[0], 'base64url').toString('utf8');
    const forbidden = [
      E2E_USERS.customer.email, 'vd-invitado@example.test', E2E_USERS.customer.name, E2E_USERS.customer.firstName, E2E_USERS.customer.lastName, E2E_USERS.customer.phone,
      'Persona VD', 'Calle VD', '5577776666', 'nota privada VD', customerId, adminId, sale.id, sale.orderNumber, own.id, own.orderNumber, sale.accessoryLineId!, refund.id, refund.stripeRefundId!, spei.id,
      ...[...sale.items, ...own.items].flatMap((i) => [i.id, i.pieceId, i.folio]),
      'CERT-VD-554433', location.id, 'UBIC-VD-SECRETA', 'VDBOX', '4321', 'vault', 'direct_ship', 'guest',
    ];
    const audit = await h.prisma.auditLog.findMany({ where: { action: 'lectura.read', entityId: tokenIds[0] }, orderBy: { createdAt: 'desc' }, take: 1 });
    const bad = await vd(`from=2023-10-20&to=2023-10-20&cursor=${encodeURIComponent(sale.id)}`);
    expect(bad.status).toBe(400);
    for (const text of [res.text, page.text, decoded, bad.text, JSON.stringify(audit[0].after)]) expect(forbidden.filter((v) => text.includes(v))).toEqual([]);
    // ninguna hora: el único instante es `calculadoEn`
    expect(res.text.match(/\d{2}:\d{2}/g)).toHaveLength(1);
    expect(res.body.filas).toHaveLength(3); // control: lo sembrado sí está
    const got = [...keyPaths(res.body)].sort();
    if (process.env.LECTURA_KEYS_WRITE === '1' && !process.env.CI) {
      writeFileSync(KEYS_FIXTURE, JSON.stringify({ ...JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8')), ventasDetalle: got }, null, 2) + '\n');
    }
    expect(got).toEqual(JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8')).ventasDetalle);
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

  it('B-9: con 5 000 renglones la 1.ª página responde en < 10 s, sin N+1 y con 0 escrituras', async () => {
    const set = await mkSet('carga');
    const cards = Array.from({ length: 500 }, (_, i) => ({ id: randomUUID(), externalId: `${PREFIX}${randomUUID()}`, setId: set.id, name: `Carga ${String(i).padStart(3, '0')}`, number: String(i) }));
    await h.prisma.card.createMany({ data: cards });
    const orders = Array.from({ length: 2500 }, (_, i) => ({
      id: randomUUID(),
      orderNumber: `${ORDER_PREFIX}C-${i}-${Date.now()}`,
      userId: customerId,
      status: 'settled' as const,
      settledAt: mx(`2023-11-${String(1 + (i % 28)).padStart(2, '0')}`, 12),
      subtotalCents: 3000,
      processingFeeCents: 0,
      ivaCents: 0,
      totalCents: 3000,
      ivaRatePct: 16,
      priceConvention: 'IVA_INCLUSIVE' as const,
      feeConvention: 'FEE_ON_TOP' as const,
    }));
    await h.prisma.order.createMany({ data: orders });
    const pieces = Array.from({ length: 5000 }, (_, i) => ({
      id: randomUUID(), folio: `L2-VD-C-${i}-${Date.now()}`, cardId: cards[i % 500].id, productType: 'raw' as const, rawCondition: 'NM' as const, acquisitionType: 'compra' as const, acquisitionCostCents: 500 + (i % 7), status: 'delivered' as const,
    }));
    await h.prisma.inventoryItem.createMany({ data: pieces });
    await h.prisma.inventoryItem.createMany({
      data: Array.from({ length: 2000 }, (_, i) => ({ folio: `L2-VD-S-${i}-${Date.now()}`, cardId: cards[i % 500].id, productType: 'raw' as const, rawCondition: 'NM' as const, acquisitionType: 'compra' as const, acquisitionCostCents: 500, status: 'listed' as const })),
    });
    await h.prisma.orderItem.createMany({ data: pieces.map((p, i) => ({ orderId: orders[i >> 1].id, inventoryItemId: p.id, cardSnapshot: {}, unitPriceCents: 1500 })) });
    await h.prisma.paymentRefund.createMany({
      data: orders.slice(0, 250).map((o) => ({
        idempotencyKey: `l2-vd-${randomUUID()}`, stripeRefundId: `re_l2vd_${randomUUID()}`, kind: 'order_remaining' as const, status: 'submitted' as const, submittedAt: mx('2023-11-29', 12), requestedByUserId: adminId, requestedByRole: 'super_admin' as const,
        orderId: o.id, amountCents: 116, merchandiseCents: 116, merchandiseIvaCents: 16, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0,
      })),
    });
    let counting = false;
    let queries = 0;
    h.prisma.$use(async (params, next) => {
      if (counting) queries += 1;
      return next(params);
    });
    const before = await fingerprint();
    counting = true;
    const t0 = Date.now();
    const out = await ok('from=2023-11-01&to=2023-11-30&limit=100');
    const ms = Date.now() - t0;
    counting = false;
    // eslint-disable-next-line no-console
    console.log(`B-9: 2 500 pedidos, 5 000 renglones, 250 reembolsos: 1.ª página ${ms} ms, ${queries} operaciones Prisma, ${out.totalFilas} filas`);
    expect(await fingerprint()).toEqual(before);
    expect(out.totales.piezas).toBe(5000);
    expect(out.totales.reembolsoCents).toBe(25_000);
    expect(ms).toBeLessThan(10_000);
    expect(queries).toBeLessThan(80); // por lotes: una consulta por renglón daría ≥ 5 000
    const t1 = Date.now();
    await ok(`from=2023-11-01&to=2023-11-30&limit=100&cursor=${encodeURIComponent(out.siguienteCursor!)}`);
    // eslint-disable-next-line no-console
    console.log(`B-9: 2.ª página ${Date.now() - t1} ms`);
  });

  type Computes = { compute: (...a: unknown[]) => Promise<unknown> };

  it('B-10: 8 peticiones mezcladas con `inventario` ⇒ nunca 2 calculando; 200 o 429, 0 5xx; el turno queda libre tras un error', async () => {
    const set = await mkSet('turno');
    const card = await mkCard(set.id, 'Turno VD');
    await mkSale({ at: mx('2023-12-05', 12), items: [{ card: card.id, unit: 100 }, { card: (await mkCard(set.id, 'Turno VD 2')).id, unit: 100 }] });
    await mkPiece(card.id, { status: 'listed' });
    const detalle = h.app.get(LecturaVentasDetalleService);
    const stock = h.app.get(LecturaInventarioService);
    const inners = [detalle as unknown as Computes, stock as unknown as Computes];
    let running = 0;
    let peak = 0;
    let gate: Promise<void> | null = null;
    let entered: () => void = () => undefined;
    let open: () => void = () => undefined;
    const spies = inners.map((inner) => {
      const real = inner.compute.bind(inner);
      return jest.spyOn(inner, 'compute').mockImplementation(async (...a) => {
        running += 1;
        peak = Math.max(peak, running);
        try {
          await new Promise((r) => setTimeout(r, 30));
          if (gate) {
            entered();
            await gate;
          }
          return await real(...a);
        } finally {
          running -= 1;
        }
      });
    });
    const qs = 'from=2023-12-05&to=2023-12-05&limit=1';
    const detail = () => vd(qs);
    const inventory = () => get('inventario', 'limit=1');
    try {
      const cursor = (await ok(qs)).siguienteCursor!;
      const paged = () => vd(`${qs}&cursor=${encodeURIComponent(cursor)}`);
      const all = await Promise.all([detail(), inventory(), paged(), inventory(), detail(), inventory(), paged(), inventory()]);
      const codes = all.map((r) => r.status);
      expect(peak).toBe(1);
      expect(codes.filter((c) => c !== 200 && c !== 429)).toEqual([]);
      expect(codes).toContain(200);

      detalle.turnWaitMs = 0;
      stock.turnWaitMs = 0;
      const busy = ['429', '5', { retryAfterSeconds: 5 }];
      const shape = (r: { status: number; headers: Record<string, unknown>; body: any }) => [String(r.status), r.headers['retry-after'], r.body.error?.details];
      for (const [holder, others] of [[inventory, [detail, paged]], [detail, [inventory, paged]]] as const) {
        gate = new Promise<void>((r) => (open = r));
        const inside = new Promise<void>((r) => (entered = r));
        const held = holder().then((r) => r);
        await inside;
        gate = null;
        for (const other of others) expect(shape(await other())).toEqual(busy);
        const mcp = await mcpCall('ventas_detalle', { from: '2023-12-05', to: '2023-12-05' });
        expect([mcp.status, mcp.body.result.isError, JSON.parse(mcp.body.result.content[0].text).details]).toEqual([200, true, { retryAfterSeconds: 5 }]);
        // un cursor inválido no espera turno
        expect((await vd(`${qs}&cursor=basura`)).status).toBe(400);
        open();
        expect((await held).status).toBe(200);
      }
      spies[0].mockImplementationOnce(async () => {
        throw new Error('fallo forzado B-10');
      });
      expect((await detail()).status).toBe(500);
      expect((await detail()).status).toBe(200);
      expect((await inventory()).status).toBe(200);
    } finally {
      open();
      detalle.turnWaitMs = 10_000;
      stock.turnWaitMs = 10_000;
      spies.forEach((s) => s.mockRestore());
    }
  });
});
