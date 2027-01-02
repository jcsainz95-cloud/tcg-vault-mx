/**
 * reports-a.e2e-spec.ts — 💰 §REPORTES-A (API_CONTRACT_REPORTES_A, RA-1..13) con Postgres REAL.
 *
 * Ventana propia (mayo–junio de 2022, ninguna otra suite escribe dinero ahí; se comprueba al sembrar). Fixture:
 *  - 6 solicitudes de compra (toda vendida, parcial, nada, sin costo, con descuento/IVA en la pieza, fuera de periodo) → RA-6 al centavo;
 *  - pedidos de junio con tres líneas (raw, sellado, gradeada) → participaciones, acumulado y resultado después de gastos fijos;
 *  - 24 piezas con antigüedad en las fronteras 30/31, 60/61, 90/91, 180/181 → RA-7 (Σ cubos = total = inventory-value);
 *  - 50 000 piezas por SQL → `EXPLAIN` del predicado de antigüedad sin `Seq Scan`;
 *  - RA-3 (roles: operador/cliente/anónimo en CADA ruta nueva, 0 `*Cents` ≠ null del operador), RA-4 (ajustes), RA-8 (series), RA-9 (gastos fijos).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { E2EHarness } from './helpers/e2e-app';
import { cleanupSales, mx, SID, seedSales } from './helpers/sales-db';
import { AdminService } from '../../src/modules/admin/admin.service';
import { ReportsFinanceService } from '../../src/modules/admin/reports-finance.service';
import { ReportsAService } from '../../src/modules/admin/reports-a/reports-a.service';
import { dayCostCents } from '../../src/modules/admin/reports-a/proration';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

const P = 'ra-';
const UID = SID.userC;
const addDay = (ymd: string, n: number) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n)).toISOString().slice(0, 10);
const NOW = new Date('2022-07-01T18:00:00Z'); // 2022-07-01 12:00 MX

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Toda clave `*Cents`/`daysOfInventory` con valor ≠ null (lo que NO puede ver el operador). */
function moneyLeaks(x: unknown, path = '$'): string[] {
  const out: string[] = [];
  if (Array.isArray(x)) x.forEach((v, i) => out.push(...moneyLeaks(v, `${path}[${i}]`)));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      if ((/Cents$/.test(k) || k === 'daysOfInventory') && v !== null) out.push(`${path}.${k}`);
      else out.push(...moneyLeaks(v, `${path}.${k}`));
    }
  }
  return out;
}

describe('§REPORTES-A — informe de una página: titular, ajustes, 4 datos nuevos y gastos fijos (Postgres)', () => {
  let h: E2EHarness;
  let fin: ReportsFinanceService;
  let aggr: ReportsAService;
  let adm: AdminService;
  let adminToken: string;
  let operatorToken: string;
  let customerToken: string;
  let adminId: string;
  let operatorId: string;
  let orderN = 0;

  async function wipeMine() {
    const db = h.prisma;
    await db.replacementCase.deleteMany({ where: { originalInventoryItemId: { startsWith: P } } });
    await db.shipmentItem.deleteMany({ where: { inventoryItemId: { startsWith: P } } });
    await db.orderItem.deleteMany({ where: { orderId: { startsWith: P } } });
    await db.order.deleteMany({ where: { id: { startsWith: P } } });
    await db.inventoryItem.deleteMany({ where: { id: { startsWith: P } } });
    await db.sellRequestItem.deleteMany({ where: { sellRequestId: { startsWith: P } } });
    await db.sellRequest.deleteMany({ where: { id: { startsWith: P } } });
    await db.shipmentRequest.deleteMany({ where: { id: { startsWith: P } } });
    await db.fixedCostAmount.deleteMany({});
    await db.fixedCostConcept.deleteMany({ where: { presetKey: null } });
    await db.fixedCostConcept.updateMany({ data: { archivedAt: null } });
    await db.configSetting.deleteMany({ where: { key: { startsWith: 'reports_' } } });
  }

  async function mkPiece(id: string, o: { cost: number | null; ivaCost?: number; status?: string; createdAt?: Date; type?: 'raw' | 'sealed' | 'graded'; srItem?: string; card?: string }) {
    const type = o.type ?? 'raw';
    return h.prisma.inventoryItem.create({
      data: {
        id: `${P}${id}`,
        folio: `RA-${id}`,
        cardId: o.card ?? SID.cardX,
        productType: type,
        acquisitionType: 'compra',
        acquisitionCostCents: o.cost,
        acquisitionCostIvaCents: o.ivaCost ?? 0,
        status: (o.status ?? 'in_stock') as never,
        ...(type === 'raw' ? { rawCondition: 'NM' } : {}),
        ...(type === 'graded' ? { gradingCompany: 'PSA', gradeValue: '10' } : {}),
        ...(type === 'sealed' ? { sealedSubtype: 'box', sealedProductId: SID.sealed } : {}),
        ...(o.srItem ? { sourceSellRequestItemId: o.srItem } : {}),
        ...(o.createdAt ? { createdAt: o.createdAt } : {}),
      } as never,
    });
  }

  async function mkOrder(id: string, o: { settledAt: Date | null; status?: string; subtotal: number; items: { piece: string; unit: number; discount?: number }[] }) {
    orderN += 1;
    await h.prisma.order.create({
      data: {
        id: `${P}${id}`,
        userId: SID.userA,
        orderNumber: `RA-ORD-${orderN}`,
        status: (o.status ?? 'settled') as never,
        settledAt: o.settledAt,
        createdAt: o.settledAt ?? mx('2022-06-01', 9),
        priceConvention: 'IVA_EXCLUSIVE',
        feeConvention: 'FEE_ON_TOP',
        fulfillmentMode: 'vault',
        subtotalCents: o.subtotal,
        shippingFeeCents: 0,
        ivaCents: Math.round(o.subtotal * 0.16),
        processingFeeCents: 0,
        totalCents: Math.round(o.subtotal * 1.16),
        ivaRatePct: 16,
      } as never,
    });
    for (const it of o.items) {
      await h.prisma.orderItem.create({
        data: { orderId: `${P}${id}`, inventoryItemId: `${P}${it.piece}`, cardSnapshot: { name: 'snapshot-con-nombre' }, unitPriceCents: it.unit, unitDiscountCents: it.discount ?? 0 } as never,
      });
    }
  }

  async function mkRequest(id: string, o: { status?: string; paidAt: Date | null; approved: number; payout: number; guideCost?: number; items: string[] }) {
    await h.prisma.sellRequest.create({
      data: {
        id: `${P}${id}`,
        userId: UID,
        status: (o.status ?? 'pagada') as never,
        paidAt: o.paidAt,
        approvedTotalCents: o.approved,
        offerGrossCents: o.approved,
        quotedTotalCents: o.approved,
        payoutNetCents: o.payout,
        ...(o.guideCost !== undefined ? { guideSentAt: mx('2022-05-02', 10), guideActualCostCents: o.guideCost } : {}),
      } as never,
    });
    for (const it of o.items) {
      await h.prisma.sellRequestItem.create({ data: { id: `${P}${it}`, sellRequestId: `${P}${id}`, cardId: SID.cardX, productType: 'raw', rawCondition: 'NM' } as never });
    }
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await wipeMine();
    await seedSales(h.prisma);
    const win = { gte: new Date('2022-03-01T00:00:00Z'), lt: new Date('2022-08-01T00:00:00Z') };
    const dirty = await Promise.all([
      h.prisma.order.count({ where: { settledAt: win, NOT: { id: { startsWith: P } } } }),
      h.prisma.sellRequest.count({ where: { OR: [{ paidAt: win }, { guideSentAt: win }, { shipmentConfirmedAt: win }], NOT: { id: { startsWith: P } } } }),
      h.prisma.shipmentRequest.count({ where: { OR: [{ requestedAt: win }, { shippedAt: win }, { pickingAt: win }], NOT: { id: { startsWith: P } } } }),
    ]);
    if (dirty.some((n) => n > 0)) throw new Error(`reports-a: la ventana 2022-03..07 no está vacía (${dirty.join(',')})`);
    fin = h.app.get(ReportsFinanceService);
    aggr = h.app.get(ReportsAService);
    adm = h.app.get(AdminService);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operatorToken = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customerToken = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })).id;
    operatorId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.operator.email }, select: { id: true } })).id;

    // ── Compras a vendedores (mayo 2022) ──
    // R0 (abril, tramo anterior): pagó 1 000, tarifa 500, una pieza sin vender.
    await mkRequest('sr0', { paidAt: mx('2022-04-15', 12), approved: 1500, payout: 1000, items: ['sri0'] });
    await mkPiece('p0', { cost: 500, srItem: `${P}sri0` });
    // R1 toda vendida: costos 1 000 + 2 000; vendidas 3 000 + 2 000 (pedido de JUNIO: «a la fecha de consulta»); tarifa 500; guía 300.
    await mkRequest('sr1', { paidAt: mx('2022-05-03', 12), approved: 3000, payout: 2500, guideCost: 300, items: ['sri11', 'sri12'] });
    await mkPiece('p11', { cost: 1000, status: 'in_custody', srItem: `${P}sri11` });
    await mkPiece('p12', { cost: 2000, status: 'in_custody', srItem: `${P}sri12` });
    await mkOrder('o1', { settledAt: mx('2022-06-10', 12), subtotal: 5000, items: [{ piece: 'p11', unit: 3000 }, { piece: 'p12', unit: 2000 }] });
    // R2 parcial: una vendida a 4 000 (costo 1 500), otra sin vender (costo 1 500); tarifa 500; sin guía.
    await mkRequest('sr2', { paidAt: mx('2022-05-10', 12), approved: 4000, payout: 3500, items: ['sri21', 'sri22'] });
    await mkPiece('p21', { cost: 1500, status: 'in_custody', srItem: `${P}sri21` });
    await mkPiece('p22', { cost: 1500, srItem: `${P}sri22` });
    await mkOrder('o2', { settledAt: mx('2022-06-11', 12), subtotal: 4000, items: [{ piece: 'p21', unit: 4000 }] });
    // R3 nada vendida (su pieza está en un pedido PENDIENTE: no es una venta); pagada el 31 a las 23:30 MX (frontera del día); tarifa 200; guía 150.
    await mkRequest('sr3', { paidAt: mx('2022-05-31', 23, 30), approved: 2000, payout: 1800, guideCost: 150, items: ['sri31'] });
    await mkPiece('p31', { cost: 2000, srItem: `${P}sri31` });
    await mkOrder('o-pend', { settledAt: null, status: 'pending', subtotal: 2500, items: [{ piece: 'p31', unit: 2500 }] });
    // R4 sin costo (acquisitionCostCents nulo ⇒ 0 y suma a costMissingCount): vendida a 2 000; tarifa 200.
    await mkRequest('sr4', { paidAt: mx('2022-05-15', 12), approved: 2200, payout: 2000, items: ['sri41'] });
    await mkPiece('p41', { cost: null, status: 'in_custody', srItem: `${P}sri41` });
    await mkOrder('o3', { settledAt: mx('2022-06-12', 12), subtotal: 2000, items: [{ piece: 'p41', unit: 2000 }] });
    // R5 con descuento y con IVA de costo: cobrado 3 500 (ya descontado 500), costo 2 000 − IVA 200 = 1 800; tarifa 300.
    await mkRequest('sr5', { paidAt: mx('2022-05-20', 12), approved: 5000, payout: 4700, items: ['sri51'] });
    await mkPiece('p51', { cost: 2000, ivaCost: 200, status: 'in_custody', srItem: `${P}sri51` });
    await mkOrder('o4', { settledAt: mx('2022-06-12', 15), subtotal: 3500, items: [{ piece: 'p51', unit: 3500, discount: 500 }] });
    // R6 fuera de periodo (junio) y R7 no pagada: no cuentan en mayo.
    await mkRequest('sr6', { paidAt: mx('2022-06-02', 12), approved: 900, payout: 800, items: ['sri61'] });
    await mkPiece('p61', { cost: 100, srItem: `${P}sri61` });
    await mkRequest('sr7', { status: 'aceptada', paidAt: null, approved: 900, payout: 800, items: [] });
    // Pedidos de junio con las tres líneas (participaciones) y uno de marzo (primer dato ⇒ basis complete).
    await mkPiece('ps', { cost: 600, status: 'in_custody', type: 'sealed', card: SID.cardS });
    await mkPiece('pg', { cost: 900, status: 'in_custody', type: 'graded', card: SID.cardZ });
    await mkOrder('o5', { settledAt: mx('2022-06-13', 12), subtotal: 2000, items: [{ piece: 'ps', unit: 1000 }, { piece: 'pg', unit: 1000 }] });
    await mkPiece('pm', { cost: 40, status: 'in_custody' });
    await mkOrder('o-mar', { settledAt: mx('2022-03-01', 12), subtotal: 100, items: [{ piece: 'pm', unit: 100 }] });
    // Envíos (flujo): 3 solicitados y 2 enviados en días MX, uno a las 23:30.
    const addr = { street: 'Calle Fixture 1', city: 'CDMX', postalCode: '01000' };
    const ship = (n: string, requestedAt: Date, shippedAt: Date | null) =>
      h.prisma.shipmentRequest.create({ data: { id: `${P}${n}`, userId: SID.userA, addressSnapshot: addr, status: shippedAt ? 'enviado' : 'solicitado', shippingFeeCents: 0, requestedAt, shippedAt, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP' } as never });
    await ship('s1', mx('2022-06-05', 10), mx('2022-06-06', 10));
    await ship('s2', mx('2022-06-05', 23, 30), mx('2022-06-05', 23, 45));
    await ship('s3', mx('2022-06-07', 9), null);
  }, 180000);

  afterAll(async () => {
    await h.prisma.$executeRawUnsafe(`DELETE FROM "InventoryItem" WHERE id LIKE 'ra-bulk-%'`);
    await wipeMine();
    await cleanupSales(h.prisma);
    await h.close();
  }, 120000);

  const api = (method: string, url: string, token?: string, json?: unknown) => h.api(method, url, { token, json });
  const get = (url: string, token = adminToken) => api('GET', url, token);

  // ─────────────────────────────── migraciones ───────────────────────────────
  describe('RA-9 / RA-13 migraciones', () => {
    it('lista precargada: 13 conceptos SIN montos; correr el INSERT de la migración otra vez deja las MISMAS filas', async () => {
      const before = await h.prisma.fixedCostConcept.findMany({ where: { presetKey: { not: null } }, orderBy: { presetKey: 'asc' } });
      expect(before).toHaveLength(13);
      expect(await h.prisma.fixedCostAmount.count()).toBe(0);
      const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261228100000_reports_a_fixed_costs/migration.sql'), 'utf8');
      const insert = sql.slice(sql.indexOf('INSERT INTO "FixedCostConcept"'));
      await h.prisma.$executeRawUnsafe(insert);
      await h.prisma.$executeRawUnsafe(insert);
      const after = await h.prisma.fixedCostConcept.findMany({ where: { presetKey: { not: null } }, orderBy: { presetKey: 'asc' } });
      expect(after.map((c) => [c.id, c.presetKey])).toEqual(before.map((c) => [c.id, c.presetKey]));
    });
    it('CHECK: monto negativo y mes que no es día 1 los rechaza la base', async () => {
      const c = await h.prisma.fixedCostConcept.findFirstOrThrow({ where: { presetKey: 'domain' } });
      await expect(h.prisma.fixedCostAmount.create({ data: { conceptId: c.id, effectiveMonth: new Date('2022-01-01'), monthlyCents: -1 } })).rejects.toThrow();
      await expect(h.prisma.fixedCostAmount.create({ data: { conceptId: c.id, effectiveMonth: new Date('2022-01-15'), monthlyCents: 5 } })).rejects.toThrow();
    });
    it('los 4 índices existen (reports_a_indexes) y la BD no tiene deriva en las tablas nuevas', async () => {
      const rows = await h.prisma.$queryRawUnsafe<{ indexname: string }[]>(`SELECT indexname FROM pg_indexes WHERE indexname IN ('OrderItem_inventoryItemId_idx','SellRequest_paidAt_idx','ShipmentRequest_requestedAt_idx','ShipmentRequest_shippedAt_idx','FixedCostAmount_effectiveMonth_idx','FixedCostAmount_conceptId_effectiveMonth_key','FixedCostConcept_nameKey_key','FixedCostConcept_presetKey_key')`);
      expect(rows).toHaveLength(8);
    });
  });

  // ─────────────────────────────── RA-4 ajustes ───────────────────────────────
  describe('RA-4 ajustes GET/PUT /admin/reports/settings', () => {
    const URL = '/admin/reports/settings';
    const put = (json: unknown, token = adminToken) => api('PUT', URL, token, json);
    const auditCount = () => h.prisma.auditLog.count({ where: { action: 'report_settings.updated' } });

    it('GET: defectos, `defaults` y `updatedAt` null; el operador solo ve juntaSections (goals|queues) y rankingSize', async () => {
      const r = await get(URL);
      expect(r.status).toBe(200);
      expect(r.body.settings).toEqual({ attentionBps: 500, marginDropBps: 100, minMarginBps: null, monthlyGoalCents: null, idleDays: 90, juntaSections: ['trend', 'byLine', 'topSets', 'goals', 'toDate', 'queues'], rankingSize: 5 });
      expect(r.body.defaults).toEqual(r.body.settings);
      expect(Object.values(r.body.updatedAt).every((v) => v === null)).toBe(true);
      const op = await get(URL, operatorToken);
      expect(op.status).toBe(200);
      expect(op.body.settings).toEqual({ juntaSections: ['goals', 'queues'], rankingSize: 5 });
      expect(Object.keys(op.body.defaults)).toEqual(['juntaSections', 'rankingSize']);
      expect(JSON.stringify(op.body)).not.toMatch(/attentionBps|monthlyGoalCents|minMarginBps/);
    });

    const edges: [string, unknown[], unknown[]][] = [
      ['attentionBps', [1, 5000], [0, 5001, 1.5, 'x', '500']],
      ['marginDropBps', [1, 2000], [0, 2001, 0.5, 'x']],
      ['minMarginBps', [0, 10000, null], [-1, 10001, 2.5, 'x']],
      ['monthlyGoalCents', [1, 10_000_000_000, null], [0, 10_000_000_001, 1.5, 'x']],
      ['idleDays', [7, 730], [6, 731, 7.5, 'x']],
      ['rankingSize', [3, 20], [2, 21, 3.5, 'x']],
    ];
    for (const [field, good, bad] of edges) {
      it(`${field}: acepta ${JSON.stringify(good)} y rechaza ${JSON.stringify(bad)} con 422 VALIDATION_ERROR details.field`, async () => {
        for (const v of good) expect((await put({ [field]: v })).status).toBe(200);
        for (const v of bad) {
          const r = await put({ [field]: v });
          expect(r.status).toBe(422);
          expect(r.body.error.code).toBe('VALIDATION_ERROR');
          expect(r.body.error.details.field).toBe(field);
        }
        await put({ [field]: null });
      });
    }
    it('juntaSections: [] válido, orden libre, id desconocido/repetido 422; clave desconocida 400', async () => {
      expect((await put({ juntaSections: [] })).status).toBe(200);
      expect((await get(URL)).body.settings.juntaSections).toEqual([]);
      expect((await put({ juntaSections: ['queues', 'trend'] })).status).toBe(200);
      expect((await get(URL)).body.settings.juntaSections).toEqual(['queues', 'trend']);
      expect((await get(URL, operatorToken)).body.settings.juntaSections).toEqual(['queues']);
      for (const bad of [['nope'], ['trend', 'trend'], 'trend', null === 1 ? 1 : 7]) {
        const r = await put({ juntaSections: bad });
        expect(r.status).toBe(422);
        expect(r.body.error.details.field).toBe('juntaSections');
      }
      const unk = await put({ nope: 1 });
      expect(unk.status).toBe(400);
      expect(unk.body.error.code).toBe('VALIDATION_ERROR');
      await put({ juntaSections: null });
    });
    it('PUT parcial no toca el resto; mismos valores ⇒ 0 filas de auditoría; un cambio ⇒ 1 fila con before/after de lo cambiado; null ⇒ defecto (borra la fila)', async () => {
      await put({ attentionBps: null, rankingSize: null, idleDays: null });
      const a0 = await auditCount();
      expect((await put({ rankingSize: 8, idleDays: 120 })).status).toBe(200);
      expect(await auditCount()).toBe(a0 + 1);
      const row = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'report_settings.updated' }, orderBy: { createdAt: 'desc' } });
      expect(row).toMatchObject({ entityType: 'report_settings', actorUserId: adminId, before: { rankingSize: 5, idleDays: 90 }, after: { rankingSize: 8, idleDays: 120 } });
      // el resto no cambió
      const s = (await get(URL)).body;
      expect(s.settings).toMatchObject({ attentionBps: 500, rankingSize: 8, idleDays: 120 });
      expect(s.updatedAt.rankingSize).not.toBeNull();
      expect(s.updatedAt.attentionBps).toBeNull();
      // mismos valores ⇒ 200 sin auditoría
      expect((await put({ rankingSize: 8, idleDays: 120 })).status).toBe(200);
      expect(await auditCount()).toBe(a0 + 1);
      // solo cambia UNO de dos ⇒ before/after solo de ese
      expect((await put({ rankingSize: 8, idleDays: 200 })).status).toBe(200);
      const row2 = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'report_settings.updated' }, orderBy: { createdAt: 'desc' } });
      expect(row2.before).toEqual({ idleDays: 120 });
      expect(row2.after).toEqual({ idleDays: 200 });
      // null ⇒ defecto
      expect((await put({ rankingSize: null, idleDays: null })).status).toBe(200);
      expect(await h.prisma.configSetting.count({ where: { key: { in: ['reports_ranking_size', 'reports_idle_days'] } } })).toBe(0);
      expect((await get(URL)).body.settings).toMatchObject({ rankingSize: 5, idleDays: 90 });
    });
    it('un PUT con un campo inválido no deja el resto a medias', async () => {
      const r = await put({ rankingSize: 9, idleDays: 3 });
      expect(r.status).toBe(422);
      expect((await get(URL)).body.settings.rankingSize).toBe(5);
    });
    it('PUT /admin/settings con estas claves ⇒ 422 y GET /admin/settings no las lista', async () => {
      for (const body of [{ attentionBps: 600 }, { reports_attention_bps: 600 }, { idleDays: 30 }, { rankingSize: 9 }]) {
        const r = await api('PUT', '/admin/settings', adminToken, body);
        expect(r.status).toBe(422);
      }
      const g = await get('/admin/settings');
      expect(g.status).toBe(200);
      expect(JSON.stringify(g.body)).not.toMatch(/attentionBps|reports_|marginDropBps|juntaSections|rankingSize|idleDays/);
    });
    it('operador PUT ⇒ 403 con fila user.admin_action_denied; cliente 403; anónimo 401', async () => {
      const n = () => h.prisma.auditLog.count({ where: { action: 'user.admin_action_denied', actorUserId: operatorId } });
      const a = await n();
      expect((await put({ rankingSize: 9 }, operatorToken)).status).toBe(403);
      expect(await n()).toBe(a + 1);
      expect((await put({ rankingSize: 9 }, customerToken)).status).toBe(403);
      expect((await api('PUT', URL, undefined, { rankingSize: 9 })).status).toBe(401);
      expect((await get(URL)).body.settings.rankingSize).toBe(5);
    });
  });

  // ─────────────────────────────── RA-9 gastos fijos ───────────────────────────────
  describe('RA-9 gastos fijos (CRUD, periodos, resultado)', () => {
    const FC = '/admin/fixed-costs';
    let conceptId = '';
    it('GET lista los 13 precargados «por capturar» (monthTotal 0, missingCount 13)', async () => {
      const r = await get(FC);
      expect(r.status).toBe(200);
      expect(r.body.data).toHaveLength(13);
      expect(r.body.monthTotalCents).toBe(0);
      expect(r.body.missingCount).toBe(13);
      expect(r.body.configured).toBe(0);
      expect(r.body.data.map((d: { currentMonthlyCents: unknown }) => d.currentMonthlyCents)).toEqual(Array(13).fill(null));
    });
    it('POST crea concepto con su monto; mismo nombre con otras mayúsculas/espacios ⇒ 409 FIXED_COST_NAME_TAKEN; datos inválidos 422', async () => {
      const r = await api('POST', FC, adminToken, { name: '  Bodega  chica ', monthlyCents: 3100, effectiveMonth: '2022-01' });
      expect(r.status).toBe(201);
      expect(r.body.name).toBe('Bodega chica');
      expect(r.body.history).toMatchObject([{ effectiveMonth: '2022-01', monthlyCents: 3100 }]);
      conceptId = r.body.id;
      for (const name of ['bodega chica', 'BODEGA   CHICA', 'Dominio']) {
        const d = await api('POST', FC, adminToken, { name, monthlyCents: 1 });
        expect(d.status).toBe(409);
        expect(d.body.error.code).toBe('FIXED_COST_NAME_TAKEN');
      }
      expect((await api('POST', FC, adminToken, { name: '', monthlyCents: 1 })).status).toBe(422);
      for (const monthlyCents of [-1, 1.5, '10', null, 2_000_000_001]) {
        const d = await api('POST', FC, adminToken, { name: 'Otro', monthlyCents });
        expect(d.status).toBe(422);
        expect(d.body.error.code).toBe('FIXED_COST_AMOUNT_INVALID');
      }
      expect((await api('POST', FC, adminToken, { name: 'Otro', monthlyCents: 1, effectiveMonth: '2022-13' })).status).toBe(422);
    });
    it('amounts: mismo mes y mismo monto ⇒ 200 idempotente; otro monto ⇒ 409 MONTH_TAKEN; antes de la última fila o del mes en curso ⇒ 422 MONTH_LOCKED; nuevo mes ⇒ 201', async () => {
      const url = `${FC}/${conceptId}/amounts`;
      expect((await api('POST', url, adminToken, { monthlyCents: 3100, effectiveMonth: '2022-01' })).status).toBe(200);
      const t = await api('POST', url, adminToken, { monthlyCents: 3200, effectiveMonth: '2022-01' });
      expect(t.status).toBe(409);
      expect(t.body.error.code).toBe('FIXED_COST_MONTH_TAKEN');
      const locked = await api('POST', url, adminToken, { monthlyCents: 3200, effectiveMonth: '2022-02' });
      expect(locked.status).toBe(422); // el mes en curso real es posterior a 2022-02
      expect(locked.body.error.code).toBe('FIXED_COST_MONTH_LOCKED');
      const cur = new Date().toISOString().slice(0, 7);
      const ok = await api('POST', url, adminToken, { monthlyCents: 9900, effectiveMonth: cur });
      expect(ok.status).toBe(201);
      expect(ok.body.history.map((x: { effectiveMonth: string }) => x.effectiveMonth)).toEqual(['2022-01', cur]);
      expect((await api('POST', url, adminToken, { monthlyCents: 9901, effectiveMonth: '2022-01' })).status).toBe(409);
      expect((await api('POST', url, adminToken, { monthlyCents: -5, effectiveMonth: cur })).body.error.code).toBe('FIXED_COST_AMOUNT_INVALID');
      expect((await api('POST', `${FC}/no-existe/amounts`, adminToken, { monthlyCents: 1, effectiveMonth: cur })).status).toBe(404);
      // la PRIMERA fila de un preset puede ser de un mes pasado
      const dom = (await get(FC)).body.data.find((c: { presetKey: string }) => c.presetKey === 'domain');
      expect((await api('POST', `${FC}/${dom.id}/amounts`, adminToken, { monthlyCents: 1000, effectiveMonth: '2022-01' })).status).toBe(201);
    });
    it('el P&L de un periodo pasado usa el monto de SU mes; un cambio posterior no lo altera (CR-21)', async () => {
      const r = await fin.report({ from: '2022-06-01', to: '2022-06-30', kind: 'month' });
      // 3 100 (Bodega chica) + 1 000 (Dominio) = mes completo EXACTO (la fila nueva rige desde el mes en curso real)
      expect(r.total.fixedCostsCents).toBe(4100);
      expect(r.total.resultCents).toBe(r.total.contributionCents - 4100);
      expect(r.own.total.fixedCostsCents).toBe(4100);
      expect(r.previous?.total.fixedCostsCents).toBe(4100); // mayo
      expect(r.fixedCosts).toMatchObject({ configured: 2, missingCount: 12, concepts: 14, labelKey: 'partial', label: 'Resultado (parcial: faltan 12 gastos fijos por capturar)' });
      expect(r.comparison?.total.fixedCostsCents).toMatchObject({ cents: 4100, previousCents: 4100, deltaCents: 0, deltaBps: 0 });
      expect(r.comparison?.total.resultCents.cents).toBe(r.total.resultCents);
      expect(Object.keys(r.comparison!.byLine.sealed)).not.toContain('fixedCostsCents');
    });
    it('resultCents = contributionCents − fixedCostsCents y fijos = Σ por día del prorrateo, en N = 200 rangos al azar; contribution == profitCents intacto', async () => {
      const r = rng(2022);
      const monthly = (ym: string) => (ym >= '2022-01' ? [3100, 1000] : []);
      for (let i = 0; i < 200; i++) {
        const from = addDay('2022-02-01', Math.floor(r() * 150));
        const to = addDay(from, Math.floor(r() * 60));
        const rep = await fin.report({ from, to });
        let exp = 0;
        for (let d = from; d <= to; d = addDay(d, 1)) {
          const n = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate();
          for (const m of monthly(d.slice(0, 7))) exp += dayCostCents(m, +d.slice(8, 10), n); // por concepto: floor de CADA uno
        }
        expect(rep.total.fixedCostsCents).toBe(exp);
        expect(rep.total.resultCents).toBe(rep.total.contributionCents - exp);
        const flat = (await adm.pnl(from, to)) as { profitCents: number };
        expect(rep.total.contributionCents).toBe(flat.profitCents);
      }
    }, 240000);
    it('Σ de cualquier partición de periodos = el rango (series por día: total.fixedCostsCents, 0 centavos)', async () => {
      const whole = await fin.report({ from: '2022-06-03', to: '2022-07-20' });
      const a = await fin.report({ from: '2022-06-03', to: '2022-06-30' });
      const b = await fin.report({ from: '2022-07-01', to: '2022-07-20' });
      expect(a.total.fixedCostsCents! + b.total.fixedCostsCents!).toBe(whole.total.fixedCostsCents);
      const s = (await get('/admin/reports/finance/pnl/series?from=2022-06-03&to=2022-07-20&groupBy=week')).body;
      expect(s.total.fixedCostsCents).toBe(whole.total.fixedCostsCents);
      expect(s.fixedCosts.concepts).toBe(14);
    });
    it('consolidados de calendario: el bucket suma fixedCosts y `fixedCosts` del bloque; mes completo = monto exacto', async () => {
      const r = (await get('/admin/reports/finance/pnl/series?groupBy=month&count=2&asOf=2022-06-30')).body;
      const jun = r.buckets[r.buckets.length - 1];
      expect(jun).toMatchObject({ from: '2022-06-01', to: '2022-06-30' });
      expect(jun.total.fixedCostsCents).toBe(4100);
      expect(jun.fixedCosts).toMatchObject({ configured: 2, missingCount: 12, concepts: 14 });
      expect(jun.comparison.total.resultCents).toBeDefined();
    });
    it('desglose por concepto GET /admin/reports/finance/fixed-costs suma al total del P&L', async () => {
      const d = (await get('/admin/reports/finance/fixed-costs?from=2022-06-01&to=2022-06-30')).body;
      expect(d.totalCents).toBe(4100);
      expect(d.concepts.map((c: { cents: number }) => c.cents).sort()).toEqual([1000, 3100]);
      expect((await get('/admin/reports/finance/fixed-costs?from=2022-06-01', adminToken)).status).toBe(400);
    });
    it('sin captura el rótulo es «antes de gastos fijos» y con todo capturado «Resultado»; archivar deja de contar desde su mes', async () => {
      const list = (await get(FC)).body.data as { id: string; presetKey: string | null; name: string }[];
      // Archivar los 11 sin monto ⇒ missingCount 0 ⇒ «Resultado»
      for (const c of list.filter((x) => x.presetKey && x.presetKey !== 'domain')) expect((await api('DELETE', `${FC}/${c.id}`, adminToken)).status).toBe(200);
      // Archivado desde el mes en curso: los periodos PASADOS conservan los 14 conceptos; desde el mes en curso solo cuentan los vigentes.
      const past = await fin.report({ from: '2022-06-01', to: '2022-06-30', kind: 'month' });
      expect(past.fixedCosts).toMatchObject({ concepts: 14, missingCount: 12, labelKey: 'partial' });
      const curMonth = new Date().toISOString().slice(0, 7);
      const done = await fin.report({ from: `${curMonth}-01`, to: `${curMonth}-28`, kind: 'month' });
      expect(done.fixedCosts).toMatchObject({ configured: 2, missingCount: 0, concepts: 2, labelKey: 'result', label: 'Resultado' });
      // archivado idempotente y deja fila de auditoría una vez
      const one = list.find((x) => x.presetKey === 'claude')!;
      const n = () => h.prisma.auditLog.count({ where: { action: 'fixed_cost.archived', entityId: one.id } });
      const before = await n();
      expect((await api('DELETE', `${FC}/${one.id}`, adminToken)).status).toBe(200);
      expect(await n()).toBe(before);
      expect((await api('POST', `${FC}/${one.id}/amounts`, adminToken, { monthlyCents: 5, effectiveMonth: '2030-01' })).body.error.code).toBe('FIXED_COST_ARCHIVED');
      expect((await get(`${FC}?includeArchived=1`)).body.data).toHaveLength(14);
      expect((await get(FC)).body.data).toHaveLength(2);
      // Quitar las dos capturas ⇒ «antes de gastos fijos»
      await h.prisma.fixedCostAmount.deleteMany({});
      const none = await fin.report({ from: '2022-06-01', to: '2022-06-30' });
      expect(none.fixedCosts).toMatchObject({ configured: 0, labelKey: 'beforeFixed', label: 'Resultado antes de gastos fijos' });
      expect(none.total.fixedCostsCents).toBe(0);
      expect(none.total.resultCents).toBe(none.total.contributionCents);
      await h.prisma.fixedCostConcept.updateMany({ data: { archivedAt: null } });
    });
    it('auditoría fixed_cost.created / amount_set con actor, antes y después', async () => {
      const created = await h.prisma.auditLog.findFirst({ where: { action: 'fixed_cost.created', entityId: conceptId } });
      expect(created).toMatchObject({ actorUserId: adminId, after: { name: 'Bodega chica', monthlyCents: 3100, effectiveMonth: '2022-01' } });
      const set = await h.prisma.auditLog.findFirst({ where: { action: 'fixed_cost.amount_set', entityId: conceptId }, orderBy: { createdAt: 'desc' } });
      expect(set).toMatchObject({ actorUserId: adminId, before: { monthlyCents: 3100 }, after: { monthlyCents: 9900 } });
    });
    it('roles: operador 403 con fila, cliente 403, anónimo 401 en todas las rutas de gastos fijos', async () => {
      const calls: [string, string, unknown?][] = [['GET', FC], ['POST', FC, { name: 'X', monthlyCents: 1 }], ['POST', `${FC}/${conceptId}/amounts`, { monthlyCents: 1, effectiveMonth: '2030-01' }], ['DELETE', `${FC}/${conceptId}`], ['GET', '/admin/reports/finance/fixed-costs?from=2022-06-01&to=2022-06-30']];
      for (const [m, u, b] of calls) {
        const n0 = await h.prisma.auditLog.count({ where: { action: 'user.admin_action_denied', actorUserId: operatorId } });
        const op = await api(m, u, operatorToken, b);
        expect([m, u, op.status]).toEqual([m, u, 403]);
        expect(op.text).not.toMatch(/Cents/);
        expect(await h.prisma.auditLog.count({ where: { action: 'user.admin_action_denied', actorUserId: operatorId } })).toBe(n0 + 1);
        expect((await api(m, u, customerToken, b)).status).toBe(403);
        expect((await api(m, u, undefined, b)).status).toBe(401);
      }
      expect(await h.prisma.fixedCostConcept.count({ where: { name: 'X' } })).toBe(0);
    });
  });

  // ─────────────────────────────── participaciones y acumulado ───────────────────────────────
  describe('RA-10 participaciones por línea y `cumulative=1`', () => {
    it('netSalesShareBps/contributionShareBps = round_half_away(columna·10000/total propio) en las 5 líneas (N ≥ 100 rangos); `null` con total ≤ 0', async () => {
      const r = rng(11);
      let checked = 0;
      for (let i = 0; i < 110; i++) {
        const from = addDay('2022-03-01', Math.floor(r() * 120));
        const to = addDay(from, Math.floor(r() * 40));
        const rep = await fin.report({ from, to });
        for (const l of ['sealed', 'raw', 'graded', 'accessory', 'unassigned'] as const) {
          const c = rep.own[l];
          const tot = rep.own.total;
          const half = (a: number, b: number) => Math.sign(a) * Math.round((Math.abs(a) * 10000) / b);
          expect(c.netSalesShareBps).toBe(tot.netSalesCents > 0 ? half(c.netSalesCents, tot.netSalesCents) : null);
          expect(c.contributionShareBps).toBe(tot.contributionCents > 0 ? half(c.contributionCents, tot.contributionCents) : null);
          checked += 1;
        }
        expect(rep.own.total).not.toHaveProperty('netSalesShareBps');
      }
      expect(checked).toBe(550);
    }, 120000);
    it('junio: raw 14 500 / sellado 1 000 / gradeada 1 000 de 16 500 netos, y un productType se suma sin código nuevo', async () => {
      const rep = await fin.report({ from: '2022-06-01', to: '2022-06-30' });
      expect(rep.own.total.netSalesCents).toBe(16500);
      expect([rep.own.raw, rep.own.sealed, rep.own.graded].map((c) => c.netSalesCents)).toEqual([14500, 1000, 1000]);
      expect([rep.own.raw, rep.own.sealed, rep.own.graded].map((c) => c.netSalesShareBps)).toEqual([8788, 606, 606]);
      expect(rep.own.accessory.netSalesShareBps).toBe(0);
    });
    it('cumulative=1 en día y semana: el último cubo = total; sin la bandera no viaja; bandera inválida 400; en 366+ días día ⇒ 400', async () => {
      for (const groupBy of ['day', 'week']) {
        const r = (await get(`/admin/reports/finance/pnl/series?from=2022-06-01&to=2022-06-30&groupBy=${groupBy}&cumulative=1`)).body;
        const last = r.buckets[r.buckets.length - 1];
        expect(last.cumulative).toEqual({ netSalesCents: r.total.netSalesCents, grossProfitCents: r.total.grossProfitCents, contributionCents: r.total.contributionCents });
        let acc = 0;
        for (const b of r.buckets) {
          acc += b.column.netSalesCents;
          expect(b.cumulative.netSalesCents).toBe(acc);
        }
        const plain = (await get(`/admin/reports/finance/pnl/series?from=2022-06-01&to=2022-06-30&groupBy=${groupBy}`)).body;
        expect(plain.buckets[0]).not.toHaveProperty('cumulative');
      }
      expect((await get('/admin/reports/finance/pnl/series?from=2022-06-01&to=2022-06-30&groupBy=day&cumulative=x')).status).toBe(400);
      expect((await get('/admin/reports/finance/pnl/series?from=2021-01-01&to=2022-06-30&groupBy=day&cumulative=1')).status).toBe(400);
    });
    it('fronteras §5: sin ventas ⇒ marginBps y participaciones null (sin NaN ni 500); antes de 2020 ⇒ ceros; tienda sin base ⇒ basis none', async () => {
      const empty = await fin.report({ from: '2022-09-01', to: '2022-09-30', kind: 'month' });
      expect(empty.total.marginBps).toBeNull();
      expect(empty.own.raw.netSalesShareBps).toBeNull();
      expect(JSON.stringify(empty)).not.toMatch(/NaN|Infinity|undefined/);
      const old = await fin.report({ from: '2020-01-01', to: '2020-01-31', kind: 'month' });
      expect(old.comparison?.basis).toBe('none');
      expect(old.previous?.total.netSalesCents).toBe(0);
      const r = await get('/admin/reports/finance/pnl?from=2020-01-01&to=2020-01-31&kind=month');
      expect(r.status).toBe(200);
    });
  });

  // ─────────────────────────────── RA-6 buylist/profit ───────────────────────────────
  describe('RA-6 GET /admin/reports/buylist/profit', () => {
    const URL = '/admin/reports/buylist/profit?from=2022-05-01&to=2022-05-31&kind=month';
    it('profitCents al centavo con 6 solicitudes sembradas; lo no vendido va aparte en `potential`', async () => {
      const r = await get(URL);
      expect(r.status).toBe(200);
      expect(r.body.totals).toEqual({
        requestsPaid: 5,
        paidCents: 14500,
        piecesBought: 7,
        piecesSold: 5,
        piecesUnsold: 2,
        soldRevenueNetCents: 14500,
        soldCostCents: 6300,
        retainedFeeCents: 1700,
        guideCostCents: 450,
        profitCents: 9450,
        marginBps: 6517,
        recoveredBps: 10000,
      });
      expect(r.body.totals.profitCents).toBe(r.body.totals.soldRevenueNetCents - r.body.totals.soldCostCents - r.body.totals.guideCostCents + r.body.totals.retainedFeeCents);
      expect(r.body.costMissingCount).toBe(1);
      // `potential` (p22 + p31) FUERA de la suma: sin precio de referencia en la fixture ⇒ lista 0
      expect(r.body.potential).toMatchObject({ pieces: 2, costCents: 3500 });
      expect(r.body.potential.potentialCents).toBe(r.body.potential.listCents - 3500);
      // por solicitud, `profitCents` asc, 50 máx.
      expect(r.body.requests.map((x: { requestId: string; profitCents: number }) => [x.requestId, x.profitCents])).toEqual([
        [`${P}sr3`, 50],
        [`${P}sr5`, 2000],
        [`${P}sr1`, 2200],
        [`${P}sr4`, 2200],
        [`${P}sr2`, 3000],
      ]);
      const sr1 = r.body.requests.find((x: { requestId: string }) => x.requestId === `${P}sr1`);
      expect(sr1).toMatchObject({ folio: `${P}sr1`, paidCents: 2500, piecesBought: 2, piecesSold: 2 });
      expect(r.body.requests.reduce((s: number, x: { profitCents: number }) => s + x.profitCents, 0)).toBe(r.body.totals.profitCents);
    });
    it('periodo anterior, Delta y basis; la frontera 31-may 23:30 MX cuenta en mayo; el tramo anterior (abril) trae su cohorte', async () => {
      const r = (await get(URL)).body;
      expect(r.period).toMatchObject({ from: '2022-05-01', to: '2022-05-31', kind: 'month', days: 31, toDate: false });
      expect(r.previousPeriod).toEqual({ from: '2022-04-01', to: '2022-04-30', clamped: false });
      expect(r.previousTotals).toMatchObject({ requestsPaid: 1, paidCents: 1000, retainedFeeCents: 500, profitCents: 500 });
      expect(r.comparison.basis).toBe('complete');
      expect(r.comparison.paidCents).toEqual({ cents: 14500, previousCents: 1000, deltaCents: 13500, deltaBps: 135000 });
      expect(r.comparison.profitCents).toMatchObject({ cents: 9450, previousCents: 500 });
      // junio: solo sr6 (paidAt 2022-06-02)
      const jun = (await get('/admin/reports/buylist/profit?from=2022-06-01&to=2022-06-30&kind=month')).body;
      expect(jun.totals).toMatchObject({ requestsPaid: 1, paidCents: 800, piecesBought: 1, piecesSold: 0 });
      expect(jun.totals.marginBps).toBeNull();
      expect(jun.totals.recoveredBps).toBe(0);
      // sin datos
      const none = (await get('/admin/reports/buylist/profit?from=2022-09-01&to=2022-09-30')).body;
      expect(none.totals).toMatchObject({ requestsPaid: 0, paidCents: 0, profitCents: 0, marginBps: null, recoveredBps: null });
      expect(none.requests).toEqual([]);
      expect(none.comparison.paidCents.deltaBps).toBeNull();
    });
    it('errores: from sin to 400; fecha inexistente 422; from > to 422; kind inválido 400 con allowed', async () => {
      expect((await get('/admin/reports/buylist/profit?from=2022-05-01')).status).toBe(400);
      expect((await get('/admin/reports/buylist/profit')).status).toBe(400);
      expect((await get('/admin/reports/buylist/profit?from=2022-02-30&to=2022-03-01')).status).toBe(422);
      expect((await get('/admin/reports/buylist/profit?from=2022-06-02&to=2022-06-01')).status).toBe(422);
      const k = await get('/admin/reports/buylist/profit?from=2022-05-01&to=2022-05-31&kind=zzz');
      expect(k.status).toBe(400);
      expect(k.body.error.details.allowed).toContain('month');
    });
  });

  // ─────────────────────────────── RA-7 inventory/aging ───────────────────────────────
  describe('RA-7 GET /admin/reports/inventory/aging', () => {
    // asOf = 2022-07-01 (NOW). Edad = días MX desde createdAt. Fronteras: 0,29,30,31,59,60,61,89,90,91,179,180,181 + extras (24 piezas).
    const ages = [0, 29, 30, 31, 59, 60, 61, 89, 90, 91, 179, 180, 181, 200, 365, 5, 45, 70, 100, 150, 250, 15, 33, 95];
    const expectKey = (a: number) => (a <= 30 ? '0-30' : a <= 60 ? '31-60' : a <= 90 ? '61-90' : a <= 180 ? '91-180' : '181+');
    let base: Awaited<ReturnType<ReportsAService['aging']>>;
    let after: Awaited<ReturnType<ReportsAService['aging']>>;

    it('Σ cubos = total = lo que suma inventory-value (N ≥ 20 piezas en BD); fronteras 30/31, 60/61, 90/91, 180/181', async () => {
      base = await aggr.aging('super_admin' as never, NOW);
      for (let i = 0; i < ages.length; i++) {
        // createdAt = mediodía MX del día (asOf − edad): la edad es EXACTA en días MX.
        await mkPiece(`ag${i}`, { cost: 100 + i, createdAt: mx(addDay('2022-07-01', -ages[i]), 12), type: i % 3 === 0 ? 'sealed' : i % 3 === 1 ? 'raw' : 'graded', card: i % 3 === 0 ? SID.cardS : i % 3 === 1 ? SID.cardX : SID.cardZ });
      }
      after = await aggr.aging('super_admin' as never, NOW);
      const a = after as any;
      const b = base as any;
      expect(a.total.pieces - b.total.pieces).toBe(24); // `base` ya incluye p0/p22/p31/p61 (en stock, sembradas en beforeAll)
    });
    it('cubos de las 24 piezas sembradas: cada pieza cae en su cubeta exacta', async () => {
      const a = after as any;
      const b = base as any;
      const keys = ['0-30', '31-60', '61-90', '91-180', '181+'];
      const exp: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
      for (const age of ages) exp[expectKey(age)] += 1;
      for (const k of keys) {
        const x = a.buckets.find((c: any) => c.key === k).pieces - b.buckets.find((c: any) => c.key === k).pieces;
        expect([k, x]).toEqual([k, exp[k]]);
      }
      // Σ cubos = total, y por línea
      const sum = (arr: any[], f: string) => arr.reduce((s, c) => s + c[f], 0);
      for (const f of ['pieces', 'costCents', 'listCents']) {
        expect(sum(a.buckets, f)).toBe(a.total[f]);
        for (const line of ['sealed', 'raw', 'graded']) expect(a.byLine[line].length).toBe(5);
        expect(['sealed', 'raw', 'graded'].reduce((s, l) => s + sum(a.byLine[l], f), 0)).toBe(a.total[f]);
      }
      expect(a.buckets.map((c: any) => c.key)).toEqual(keys);
      expect(a.excluded).toEqual(['accessory']);
    });
    it('el total = inventory-value (piezas, costo, referencia) y los contadores de dato dudoso salen de la misma lectura', async () => {
      const iv = await adm.inventoryValue();
      const a = (await aggr.aging('super_admin' as never)) as any; // «hoy» real: los totales no dependen de la fecha
      expect(a.total.costCents).toBe(iv.atCostCents);
      expect(a.total.listCents).toBe(iv.atReferenceCents);
      expect(a.total.pieces).toBe(iv.breakdown.raw.pieceCount + iv.breakdown.sealed.pieceCount + iv.breakdown.graded.pieceCount);
      expect(a.priceMissingCount).toBe(iv.pendingPriceCount);
      // §REPORTES-TABLERO-2 §6: solo resta el costo de las piezas CON precio (el fixture trae piezas sin él).
      const priced = (await adm.valuedInventoryItems()).filter((v) => v.referenceCents !== null);
      const expected = iv.atReferenceCents - priced.reduce((s, v) => s + (v.acquisitionCostCents ?? 0), 0);
      expect(expected).toBeGreaterThan(iv.atReferenceCents - iv.atCostCents);
      expect(iv.potentialCents).toBe(expected);
      const http = (await get('/admin/finance/inventory-value')).body;
      expect(http.potentialCents).toBe(expected);
    });
    it('idle = piezas con antigüedad > idleDays (defecto 90 y ajuste 60); shareBps sobre el costo; cogs90Cents/daysOfInventory', async () => {
      const a = (await aggr.aging('super_admin' as never, NOW)) as any;
      const b = base as any;
      const idleExp = (d: number) => ages.filter((x) => x > d).length;
      expect(a.idleDays).toBe(90);
      expect(a.idle.pieces - b.idle.pieces).toBe(idleExp(90));
      await h.prisma.configSetting.upsert({ where: { key: 'reports_idle_days' }, create: { key: 'reports_idle_days', valueJson: 60 }, update: { valueJson: 60 } });
      const c = (await aggr.aging('super_admin' as never, NOW)) as any;
      expect(c.idleDays).toBe(60);
      expect(c.idle.days).toBe(60);
      expect(c.idle.pieces - b.idle.pieces).toBe(idleExp(60));
      expect(c.idle.shareBps).toBe(Math.round((c.idle.costCents * 10000) / c.total.costCents));
      // cogs de los 90 días MX hasta ayer (2022-04-02..2022-06-30): costos de lo vendido de la fixture = 3000+1500+0+1800+600+900
      expect(c.cogs90Cents).toBe(7800);
      expect(c.daysOfInventory).toBe(Math.round((c.total.costCents * 900) / 7800) / 10);
      // sin ventas en la ventana ⇒ null
      const far = (await aggr.aging('super_admin' as never, new Date('2023-06-01T18:00:00Z'))) as any;
      expect(far.cogs90Cents).toBe(0);
      expect(far.daysOfInventory).toBeNull();
      await h.prisma.configSetting.deleteMany({ where: { key: 'reports_idle_days' } });
    });
    it('operador por HTTP: solo piezas y shareBps; todo *Cents y daysOfInventory null; la forma se conserva', async () => {
      const op = await get('/admin/reports/inventory/aging', operatorToken);
      expect(op.status).toBe(200);
      expect(moneyLeaks(op.body)).toEqual([]);
      expect(op.body.total.pieces).toBeGreaterThan(0);
      expect(op.body.daysOfInventory).toBeNull();
      expect(op.body.buckets.map((c: any) => Object.keys(c))).toEqual(Array(5).fill(['key', 'pieces', 'costCents', 'listCents']));
      const owner = (await get('/admin/reports/inventory/aging')).body;
      expect(owner.total.pieces).toBe(op.body.total.pieces);
      expect(op.body.idle.shareBps).toBe(owner.idle.shareBps);
      expect(Object.keys(op.body)).toEqual(Object.keys(owner));
    });
    it('EXPLAIN: con 50 000 piezas el predicado (platform + en venta) no hace Seq Scan', async () => {
      await h.prisma.$executeRawUnsafe(
        `INSERT INTO "InventoryItem" (id, folio, "cardId", "productType", "acquisitionType", "updatedAt", status, "rawCondition", "createdAt")
         SELECT 'ra-bulk-' || g, 'RA-BULK-' || g, '${SID.cardX}', 'raw', 'compra', now(), 'delivered', 'NM', now() - (g % 400) * interval '1 day' FROM generate_series(1, 50000) g`,
      );
      await h.prisma.$executeRawUnsafe(`ANALYZE "InventoryItem"`);
      const plan = await h.prisma.$queryRawUnsafe<{ 'QUERY PLAN': string }[]>(
        `EXPLAIN SELECT id, "createdAt", "acquisitionCostCents" FROM "InventoryItem" WHERE "ownerType" = 'platform' AND status IN ('in_stock','listed','reserved')`,
      );
      const text = plan.map((p) => p['QUERY PLAN']).join('\n');
      expect(text).not.toMatch(/Seq Scan/);
      expect(text).toMatch(/Index/);
      // y la ruta responde con 50 000 piezas en la tabla
      const t0 = Date.now();
      expect((await get('/admin/reports/inventory/aging')).status).toBe(200);
      expect(Date.now() - t0).toBeLessThan(20000);
      await h.prisma.$executeRawUnsafe(`DELETE FROM "InventoryItem" WHERE id LIKE 'ra-bulk-%'`);
    }, 120000);
  });

  // ─────────────────────────────── RA-8 series y flujo ───────────────────────────────
  describe('RA-8 buylist/series y operations/flow', () => {
    it('Σ paidCents = memo.inventoryPurchasesCents y Σ tarifa y guías = memo.buylist en 200/200 rangos al azar (día y semana)', async () => {
      const r = rng(88);
      let ok = 0;
      for (let i = 0; i < 200; i++) {
        const from = addDay('2022-04-01', Math.floor(r() * 90));
        const to = addDay(from, Math.floor(r() * 45));
        const groupBy = i % 2 === 0 ? 'day' : 'week';
        const s = await aggr.buylistSeries({ from, to, groupBy });
        const m = await fin.report({ from, to });
        const bad: string[] = [];
        if (s.total.paidCents !== m.memo.inventoryPurchasesCents) bad.push('paid');
        if (s.total.retainedFeeCents !== m.memo.buylist.retainedFeeCents) bad.push('fee');
        if (s.total.guideCostCents !== m.memo.buylist.guideCostCents) bad.push('guide');
        if (s.buckets.reduce((a, b) => a + b.paidCents, 0) !== s.total.paidCents) bad.push('sum');
        if (bad.length === 0) ok += 1;
        else throw new Error(`rango ${from}..${to} ${groupBy}: ${bad.join(',')}`);
      }
      expect(ok).toBe(200);
    }, 240000);
    it('HTTP: la compra de las 23:30 MX cae en SU día; la tarifa y la guía en el suyo; todos los días presentes', async () => {
      const r = (await get('/admin/reports/buylist/series?from=2022-05-01&to=2022-05-31&groupBy=day')).body;
      expect(r.buckets).toHaveLength(31);
      const day = (d: string) => r.buckets.find((b: any) => b.from === d);
      expect(day('2022-05-31')).toMatchObject({ requestsPaid: 1, paidCents: 1800, retainedFeeCents: 200 });
      expect(day('2022-05-01')).toMatchObject({ requestsPaid: 0, paidCents: 0 });
      expect(r.total).toEqual({ requestsPaid: 5, paidCents: 14500, retainedFeeCents: 1700, guideCostCents: 450 });
      // las guías: sr1 y sr3 con guideSentAt 2022-05-02
      expect(day('2022-05-02').guideCostCents).toBe(450);
      const wk = (await get('/admin/reports/buylist/series?from=2022-05-01&to=2022-05-31&groupBy=week')).body;
      expect(wk.total).toEqual(r.total);
    });
    it('día > 366 ⇒ 400; semana permitida; groupBy inválido 400 con allowed; from>to 422', async () => {
      expect((await get('/admin/reports/buylist/series?from=2021-01-01&to=2022-06-30&groupBy=day')).status).toBe(400);
      expect((await get('/admin/reports/buylist/series?from=2021-01-01&to=2022-06-30&groupBy=week')).status).toBe(200);
      const g = await get('/admin/reports/buylist/series?from=2022-05-01&to=2022-05-31&groupBy=month');
      expect(g.status).toBe(400);
      expect(g.body.error.details.allowed).toEqual(['day', 'week']);
      expect((await get('/admin/reports/buylist/series?from=2022-05-31&to=2022-05-01')).status).toBe(422);
    });
    it('operations/flow = conteo directo de la base por día MX (23:30 en su día); > 366 días ⇒ 400; staff', async () => {
      const f = (await get('/admin/reports/operations/flow?from=2022-06-04&to=2022-06-14', operatorToken)).body;
      expect(f.days).toHaveLength(11);
      const d = (x: string) => f.days.find((y: any) => y.day === x);
      expect(d('2022-06-05')).toEqual({ day: '2022-06-05', ordersIn: 0, shipmentsIn: 2, shipmentsOut: 1 }); // s2 pedido y enviado el 5 a las 23:30
      expect(d('2022-06-06')).toMatchObject({ shipmentsOut: 1, shipmentsIn: 0 });
      expect(d('2022-06-07')).toMatchObject({ shipmentsIn: 1, shipmentsOut: 0 });
      expect(d('2022-06-10').ordersIn).toBe(1);
      expect(d('2022-06-12').ordersIn).toBe(2);
      // conteo directo
      const direct = await h.prisma.order.count({ where: { settledAt: { gte: mx('2022-06-04', 0), lt: mx('2022-06-15', 0) } } });
      expect(f.total.ordersIn).toBe(direct);
      expect(f.total).toEqual({ ordersIn: 5, shipmentsIn: 3, shipmentsOut: 2 });
      expect(moneyLeaks(f)).toEqual([]);
      expect((await get('/admin/reports/operations/flow?from=2021-01-01&to=2022-06-30')).status).toBe(400);
      expect((await get('/admin/reports/operations/flow?from=2021-06-30&to=2022-06-29')).status).toBe(200); // 365 días
    });
  });

  // ─────────────────────────────── RA-1/RA-3 titular ───────────────────────────────
  describe('titular GET /admin/reports/headline y roles (RA-3)', () => {
    const H = (q: string, token = adminToken) => get(`/admin/reports/headline?${q}`, token);
    it('Junta (dueño): forma exacta, cifra principal = ventas netas del pnl; etiquetas y apoyos salen del servidor', async () => {
      const r = await H('area=junta&from=2022-06-01&to=2022-06-30&kind=month');
      expect(r.status).toBe(200);
      expect(Object.keys(r.body)).toEqual(['period', 'previousPeriod', 'basis', 'dataSince', 'area', 'headline', 'supporting', 'figures', 'goal']);
      expect(r.body.area).toBe('junta');
      expect(r.body.headline.vars.value).toBe(16500);
      expect(r.body.basis).toBe('complete');
      // mayo no tuvo ventas ⇒ Δ null ⇒ noBase
      expect(r.body.headline.ruleId).toBe('noBase');
      expect(Object.keys(r.body.figures)).toEqual(['netSalesCents', 'grossProfitCents', 'marginBps', 'resultCents']);
      expect(r.body.figures.netSalesCents).toEqual({ valueKind: 'cents', label: 'noCompare' });
      expect(r.body.goal).toBeNull();
      expect(r.body.supporting.map((x: any) => x.ruleId)).toContain('topLine');
    });
    it('un periodo con tramo anterior con ventas: reglas up/down por U ajustable; la meta prorrateada y la etiqueta aboveGoal/belowGoal', async () => {
      // 2022-06-10..06-20 vs el tramo anterior (span: 05-30..06-09 sin ventas) ⇒ noBase; usar julio vs junio no hay ventas ⇒ down
      const down = await H('area=junta&from=2022-07-01&to=2022-07-30&kind=month');
      expect(down.body.headline.ruleId).toBe('down');
      expect(down.body.headline.vars).toMatchObject({ value: 0, deltaBps: -10000, previousKind: 'month' });
      expect(down.body.figures.netSalesCents.label).toBe('attention');
      // con U = 10001 no se puede (máx. 5000): U=5000 sigue down (−10000 ≤ −5000)
      await api('PUT', '/admin/reports/settings', adminToken, { attentionBps: 5000, monthlyGoalCents: 30000 });
      const g = await H('area=junta&from=2022-06-01&to=2022-06-30&kind=month');
      expect(g.body.goal).toEqual({ monthlyCents: 30000, targetCents: 30000, progressCents: 16500, progressBps: 5500 });
      expect(g.body.figures.netSalesCents.label).toBe('belowGoal');
      const part = await H('area=junta&from=2022-06-10&to=2022-06-20');
      expect(part.body.goal.targetCents).toBe(Math.floor((30000 * 20) / 30) - Math.floor((30000 * 9) / 30));
      await api('PUT', '/admin/reports/settings', adminToken, { monthlyGoalCents: 10000 });
      expect((await H('area=junta&from=2022-06-01&to=2022-06-30&kind=month')).body.figures.netSalesCents.label).toBe('aboveGoal');
      // cambiar el margen mínimo cambia la etiqueta del margen del mismo periodo
      const m0 = (await H('area=finanzas&from=2022-06-01&to=2022-06-30&kind=month')).body;
      expect(m0.figures.marginBps.label).not.toBe('belowMinMargin');
      await api('PUT', '/admin/reports/settings', adminToken, { minMarginBps: 10000 });
      expect((await H('area=finanzas&from=2022-06-01&to=2022-06-30&kind=month')).body.figures.marginBps.label).toBe('belowMinMargin');
      await api('PUT', '/admin/reports/settings', adminToken, { attentionBps: null, monthlyGoalCents: null, minMarginBps: null });
    });
    it('finanzas: perHundred con el resultado; ventas: cifras de reports/sales; compras: paid info + guides', async () => {
      const f = (await H('area=finanzas&from=2022-06-01&to=2022-06-30&kind=month')).body;
      const pnl = await fin.report({ from: '2022-06-01', to: '2022-06-30', kind: 'month' });
      expect(f.supporting[0]).toMatchObject({ ruleId: 'perHundred' });
      expect(f.supporting[0].vars.x).toBe(Math.round(Math.round((pnl.total.resultCents! * 10000) / pnl.total.netSalesCents) / 100));
      const v = (await H('area=ventas&from=2022-06-01&to=2022-06-30&kind=month')).body;
      expect(Object.keys(v.figures)).toEqual(['netSalesCents', 'orders', 'avgTicketCents', 'refundsCents']);
      expect(v.headline.vars.value).toBeGreaterThan(0);
      const c = (await H('area=compras&from=2022-05-01&to=2022-05-31&kind=month')).body;
      expect(c.figures.paidCents).toEqual({ valueKind: 'cents', label: 'info' });
      expect(c.headline).toMatchObject({ ruleId: 'up', vars: { value: 14500, deltaBps: 135000 } });
      expect(c.supporting.map((x: any) => x.ruleId)).toEqual(['guidesPay']); // tarifa 1 700 − guías 450 ≥ 0
    });
    it('inventario y operación (dueño): foto de hoy, sin periodo ni noBase; etiquetas snapshot', async () => {
      const i = (await H('area=inventario')).body;
      expect(i).toMatchObject({ period: null, previousPeriod: null, area: 'inventario' });
      expect(i.headline.ruleId).toBe('stock');
      expect(Object.values(i.figures).every((x: any) => x.label === 'snapshot')).toBe(true);
      const o = (await H('area=operacion')).body;
      expect(['opsClear', 'opsOverdue']).toContain(o.headline.ruleId);
      expect(Object.keys(o.figures)).toEqual(['toReplaceOverdue', 'ship', 'vault', 'stuckRefunds', 'oldestOverdueDays']);
    });
    it('marketing: dueño 200 (semana cerrada del panel, `weekStart`); sin GA4 ⇒ noBase; fechas from/to NO son parámetro del panel', async () => {
      const m = await H('area=marketing');
      expect(m.status).toBe(200);
      expect(m.body.area).toBe('marketing');
      expect(m.body.period).toMatchObject({ kind: 'week', timezone: 'America/Mexico_City' });
      expect(['noBase', 'notMeasured', 'up', 'down', 'flat']).toContain(m.body.headline.ruleId);
      if (m.body.headline.ruleId === 'notMeasured') {
        expect(m.body.basis).toBe('none');
        expect(m.body.supporting).toEqual([]);
        expect(Object.values(m.body.figures)).toEqual([null, null, null, null]);
      }
      for (const bad of ['from=2022-06-01', 'to=2022-06-30', 'kind=month']) expect((await H(`area=marketing&${bad}`)).status).toBe(400);
      expect(Object.keys(m.body.figures)).toEqual(['visitors', 'igSessions', 'carts', 'orders']);
      const w = await H(`area=marketing&weekStart=${m.body.period.from}`);
      expect(w.body.period.from).toBe(m.body.period.from);
      expect((await H('area=marketing&weekStart=2022-06-08')).status).toBe(400); // no es lunes ⇒ el mismo 400 del panel
    });
    it('operador: operacion/inventario solo conteos; junta ⇒ 200 vacío; finanzas/ventas/compras ⇒ 403 con fila; marketing 403 sin permiso y 200 con él', async () => {
      const n = () => h.prisma.auditLog.count({ where: { action: 'user.admin_action_denied', actorUserId: operatorId } });
      for (const q of ['area=operacion', 'area=inventario']) {
        const r = await H(q, operatorToken);
        expect(r.status).toBe(200);
        expect(moneyLeaks(r.body)).toEqual([]);
        expect(r.text).not.toMatch(/Cents"?:\s*[1-9]/);
      }
      const inv = (await H('area=inventario', operatorToken)).body;
      expect(inv.headline.ruleId).toBe('restock');
      expect(Number.isInteger(inv.headline.vars.toRestockCount) && inv.headline.vars.toRestockCount >= 0).toBe(true);
      expect(inv.supporting).toEqual([]);
      expect(Object.keys(inv.figures)).toEqual(['toRestockCount']);
      const j = await H('area=junta&from=2022-06-01&to=2022-06-30', operatorToken);
      expect(j.status).toBe(200);
      expect(j.body).toMatchObject({ headline: null, supporting: [], figures: {}, goal: null });
      for (const area of ['finanzas', 'ventas', 'compras']) {
        const a = await n();
        const r = await H(`area=${area}&from=2022-06-01&to=2022-06-30`, operatorToken);
        expect(r.status).toBe(403);
        expect(r.body.error.code).toBe('FORBIDDEN');
        expect(r.text).not.toMatch(/Cents/);
        expect(await n()).toBe(a + 1);
      }
      expect((await H('area=marketing', operatorToken)).status).toBe(403);
      expect((await H('area=marketing&from=2022-06-01', operatorToken)).status).toBe(403); // autoriza antes de validar parámetros
      await h.prisma.userPermission.create({ data: { userId: operatorId, permission: 'marketing_read' } as never });
      try {
        expect((await H('area=marketing', operatorToken)).status).toBe(200);
        expect((await H('area=marketing&from=2022-06-01', operatorToken)).status).toBe(400); // con permiso, el 400 se conserva
      } finally {
        await h.prisma.userPermission.deleteMany({ where: { userId: operatorId, permission: 'marketing_read' } });
      }
    });
    it('operador: el titular de inventario (toRestockCount) = casos «Por reponer» abiertos = picking-list/summary.toReplace (0, 2, y 1 tras cerrar uno)', async () => {
      const mkCase = async (n: string) => {
        await mkPiece(`rc${n}`, { cost: 100 });
        const si = await h.prisma.shipmentItem.create({ data: { shipmentRequestId: `${P}s3`, inventoryItemId: `${P}rc${n}` } as never });
        return h.prisma.replacementCase.create({
          data: { source: 'withdrawal', shipmentItemId: si.id, shipmentRequestId: `${P}s3`, customerUserId: SID.userA, originalInventoryItemId: `${P}rc${n}`, missingReason: 'not_found', openedAt: new Date(), openedByUserId: operatorId, status: 'open' } as never,
        });
      };
      const check = async () => {
        const summary = (await H_summary()).body.toReplace as number;
        const inv = (await get('/admin/reports/headline?area=inventario', operatorToken)).body;
        expect(inv.headline.vars.toRestockCount).toBe(summary);
        return summary;
      };
      const H_summary = () => get('/admin/shipments/picking-list/summary', operatorToken);
      const base = await check();
      const c1 = await mkCase('1');
      await mkCase('2');
      expect(await check()).toBe(base + 2);
      await h.prisma.replacementCase.update({ where: { id: c1.id }, data: { status: 'voided', resolvedAt: new Date(), resolvedByUserId: operatorId, voidNote: 'prueba' } as never });
      expect(await check()).toBe(base + 1);
    });
    it('area inválida ⇒ 400 con allowed; ausente ⇒ junta; periodo requerido en áreas con periodo; cliente 403; anónimo 401', async () => {
      const bad = await H('area=zzz');
      expect(bad.status).toBe(400);
      expect(bad.body.error.details.allowed).toEqual(['junta', 'finanzas', 'ventas', 'compras', 'inventario', 'operacion', 'marketing']);
      expect((await H('from=2022-06-01&to=2022-06-30')).body.area).toBe('junta');
      expect((await H('area=junta')).status).toBe(400);
      expect((await H('area=junta&from=2022-02-30&to=2022-03-01')).status).toBe(422);
      expect((await api('GET', '/admin/reports/headline?area=operacion', customerToken)).status).toBe(403);
      expect((await api('GET', '/admin/reports/headline?area=operacion')).status).toBe(401);
    });
  });

  describe('RA-3 roles en TODAS las rutas nuevas (operador/cliente/anónimo)', () => {
    const MONEY: [string, string][] = [
      ['GET', '/admin/reports/buylist/profit?from=2022-05-01&to=2022-05-31'],
      ['GET', '/admin/reports/buylist/series?from=2022-05-01&to=2022-05-31&groupBy=day'],
      ['PUT', '/admin/reports/settings'],
    ];
    const STAFF: [string, string][] = [
      ['GET', '/admin/reports/settings'],
      ['GET', '/admin/reports/inventory/aging'],
      ['GET', '/admin/reports/operations/flow?from=2022-06-01&to=2022-06-30'],
      ['GET', '/admin/reports/headline?area=operacion'],
      ['GET', '/admin/reports/launch-metrics?from=2022-06-01&to=2022-06-30'],
    ];
    it.each(MONEY)('%s %s — operador 403 con fila user.admin_action_denied, cliente 403, anónimo 401, sin *Cents en el 403', async (m, u) => {
      const n0 = await h.prisma.auditLog.count({ where: { action: 'user.admin_action_denied', actorUserId: operatorId } });
      const op = await api(m, u, operatorToken, m === 'PUT' ? { rankingSize: 9 } : undefined);
      expect(op.status).toBe(403);
      expect(op.text).not.toMatch(/Cents/);
      expect(await h.prisma.auditLog.count({ where: { action: 'user.admin_action_denied', actorUserId: operatorId } })).toBe(n0 + 1);
      expect((await api(m, u, customerToken, m === 'PUT' ? { rankingSize: 9 } : undefined)).status).toBe(403);
      expect((await api(m, u, undefined, m === 'PUT' ? { rankingSize: 9 } : undefined)).status).toBe(401);
    });
    it.each(STAFF)('%s %s — operador 200 SIN dinero (0 *Cents ≠ null), cliente 403, anónimo 401', async (m, u) => {
      const op = await api(m, u, operatorToken);
      expect(op.status).toBe(200);
      expect(moneyLeaks(op.body)).toEqual([]);
      expect((await api(m, u, customerToken)).status).toBe(403);
      expect((await api(m, u)).status).toBe(401);
      expect((await api(m, u, adminToken)).status).toBe(200);
    });
  });
});
