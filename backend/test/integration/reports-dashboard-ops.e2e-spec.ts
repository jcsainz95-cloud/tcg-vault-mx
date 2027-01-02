/**
 * reports-dashboard-ops.e2e-spec.ts — §REPORTES-TABLERO-2 §5 (TB-17, TB-18, TB-20, TB-9/26 roles) con Postgres REAL.
 * Compras, Inventario y Operación contra sus fuentes de hoy (`finance/pnl.memo`, `inventory-value`, conteo directo).
 * La historia de inventario vive en una colección PROPIA (`setId`) para no depender de otras suites.
 */
import { InventoryStatus, Role } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { cleanupSales, mx, SID, seedSales } from './helpers/sales-db';
import { InventoryDashboardService } from '../../src/modules/admin/reports-dashboard/inventory-dashboard.service';
import { OperationsDashboardService } from '../../src/modules/admin/reports-dashboard/operations-dashboard.service';
import { PurchasesDashboardService } from '../../src/modules/admin/reports-dashboard/purchases-dashboard.service';
import { AdminService } from '../../src/modules/admin/admin.service';
import { ReportsFinanceService } from '../../src/modules/admin/reports-finance.service';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

const P = 'dasho-';
const NOW = new Date('2021-12-15T18:00:00Z');
const ymdAdd = (ymd: string, n: number) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n)).toISOString().slice(0, 10);

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function moneyLeaks(x: unknown, path = '$'): string[] {
  const out: string[] = [];
  if (Array.isArray(x)) x.forEach((v, i) => out.push(...moneyLeaks(v, `${path}[${i}]`)));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      if (/cents$/i.test(k) && v !== null && typeof v !== 'object') out.push(`${path}.${k}`);
      else out.push(...moneyLeaks(v, `${path}.${k}`));
    }
  }
  return out;
}

/** Lo que de verdad le pasó a cada pieza sembrada (el oráculo). */
interface Truth {
  createdDay: string;
  cost: number;
  /** Cambios de condición «en existencia», en orden. */
  changes: { day: string; stock: boolean }[];
}
const stockOn = (t: Truth, day: string) => day >= t.createdDay && t.changes.reduce((s, c) => (c.day <= day ? c.stock : s), true);

describe('§REPORTES-TABLERO-2 — Compras, Inventario y Operación (Postgres)', () => {
  let h: E2EHarness;
  let inv: InventoryDashboardService;
  let ops: OperationsDashboardService;
  let buy: PurchasesDashboardService;
  let admin: AdminService;
  let fin: ReportsFinanceService;
  let tokens: Record<'admin' | 'operator' | 'customer', string>;
  const SET = `${P}set`;
  const CARD = `${P}card`;
  const truth: Truth[] = [];
  let folio = 0;

  async function piece(id: string, createdAt: Date, cost: number | null, status: InventoryStatus, ownerType: 'platform' | 'customer' = 'platform', extra: Record<string, unknown> = {}) {
    folio += 1;
    await h.prisma.inventoryItem.create({
      data: { id, folio: `DASHO-${folio}`, cardId: CARD, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', acquisitionCostCents: cost, status, ownerType, createdAt, ...(ownerType === 'customer' ? { ownerUserId: SID.userA } : {}), ...extra } as never,
    });
  }
  async function move(itemId: string, at: Date, fromStatus: InventoryStatus | null, toStatus: InventoryStatus, reason = 'adjustment') {
    await h.prisma.inventoryMovement.create({ data: { itemId, fromStatus, toStatus, reason: reason as never, createdAt: at } });
  }

  async function wipeMine() {
    const db = h.prisma;
    await db.inventoryItem.deleteMany({ where: { cardId: CARD } });
    await db.shipmentRequest.deleteMany({ where: { id: { startsWith: P } } });
    await db.sellRequest.deleteMany({ where: { id: { startsWith: P } } });
    await db.card.deleteMany({ where: { id: CARD } });
    await db.cardSet.deleteMany({ where: { id: SET } });
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedSales(h.prisma);
    await wipeMine();
    inv = h.app.get(InventoryDashboardService);
    ops = h.app.get(OperationsDashboardService);
    buy = h.app.get(PurchasesDashboardService);
    admin = h.app.get(AdminService);
    fin = h.app.get(ReportsFinanceService);
    tokens = {
      admin: await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password),
      operator: await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password),
      customer: await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password),
    };
    const db = h.prisma;
    const set = await db.cardSet.findUniqueOrThrow({ where: { id: SID.set1 } });
    await db.cardSet.create({ data: { ...set, id: SET, externalId: SET } as never });
    const card = await db.card.findUniqueOrThrow({ where: { id: SID.cardX } });
    await db.card.create({ data: { ...card, id: CARD, externalId: CARD, setId: SET } as never });

    // Historia: 210 piezas con venta, baja, ajuste, contracargo y reembolso entre ene y nov de 2021.
    const r = rng(11);
    for (let i = 0; i < 210; i++) {
      const id = `${P}h${i}`;
      const createdDay = ymdAdd('2021-01-05', Math.floor(r() * 200));
      const cost = 100 + Math.floor(r() * 900);
      const t: Truth = { createdDay, cost, changes: [] };
      const moves: [string, InventoryStatus, InventoryStatus, string][] = [];
      const kind = i % 6;
      const d1 = ymdAdd(createdDay, 1 + Math.floor(r() * 80));
      const d2 = ymdAdd(d1, 1 + Math.floor(r() * 60));
      let status: InventoryStatus = 'listed';
      let owner: 'platform' | 'customer' = 'platform';
      if (kind === 1) { moves.push([d1, 'reserved', 'in_custody', 'sale']); status = 'in_custody'; owner = 'customer'; t.changes.push({ day: d1, stock: false }); }
      if (kind === 2) { moves.push([d1, 'listed', 'lost', 'lost']); status = 'lost'; t.changes.push({ day: d1, stock: false }); }
      if (kind === 3) { moves.push([d1, 'listed', 'damaged', 'adjustment'], [d2, 'damaged', 'in_stock', 'adjustment']); status = 'in_stock'; t.changes.push({ day: d1, stock: false }, { day: d2, stock: true }); }
      if (kind === 4) { moves.push([d1, 'reserved', 'in_custody', 'sale'], [d2, 'in_custody', 'in_stock', 'chargeback_return']); status = 'in_stock'; t.changes.push({ day: d1, stock: false }, { day: d2, stock: true }); }
      if (kind === 5) { moves.push([d1, 'reserved', 'picking', 'sale'], [d2, 'picking', 'listed', 'return_to_stock']); status = 'listed'; t.changes.push({ day: d1, stock: false }, { day: d2, stock: true }); }
      await piece(id, mx(createdDay, 12), cost, status, owner);
      for (const [day, from, to, reason] of moves) await move(id, mx(day, 12), from, to, reason === 'return_to_stock' ? 'adjustment' : reason);
      truth.push(t);
    }

    // Operación: retiro de bóveda y envío directo con pago 23:30 MX.
    const addr = {} as never;
    const base = { shippingFeeCents: 0, ivaCents: 0, processingFeeCents: 0, totalCents: 0, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP' };
    await db.shipmentRequest.create({ data: { id: `${P}s1`, userId: SID.userA, addressSnapshot: addr, ...base, status: 'enviado', requestedAt: mx('2021-08-02', 8), pickingAt: mx('2021-08-02', 10), shippedAt: mx('2021-08-03', 10) } as never });
    await db.shipmentRequest.create({ data: { id: `${P}s2`, userId: SID.userA, addressSnapshot: addr, ...base, status: 'solicitado', requestedAt: mx('2021-08-31', 23) } as never });

    // Compras: una solicitud pagada con dos cartas (y una rechazada) y sus piezas.
    await db.sellRequest.create({
      data: {
        id: `${P}sr1`, userId: SID.userC, status: 'pagada', paidAt: mx('2021-09-10', 12), payoutNetCents: 10001, payoutCreditNetCents: 500,
        items: {
          create: [
            { id: `${P}it1`, cardId: CARD, productType: 'raw', approvedPriceCents: 7000, itemStatus: 'pagada' },
            { id: `${P}it2`, cardId: SID.cardZ, productType: 'graded', quotedPriceCents: 3000, itemStatus: 'pagada' },
            { id: `${P}it3`, cardId: CARD, productType: 'raw', approvedPriceCents: 9999, itemStatus: 'rechazada' },
          ],
        },
      } as never,
    });
    await piece(`${P}b1`, mx('2021-09-11', 12), 7000, 'listed', 'platform', { sourceSellRequestItemId: `${P}it1`, acquisitionCostIvaCents: 0 });
    truth.push({ createdDay: '2021-09-11', cost: 7000, changes: [] });
    await piece(`${P}manual`, mx('2021-09-12', 12), 1160, 'listed', 'platform', { acquisitionCostIvaCents: 160 });
    truth.push({ createdDay: '2021-09-12', cost: 1160, changes: [] });
  }, 180000);

  afterAll(async () => {
    if (h) {
      await wipeMine();
      await cleanupSales(h.prisma);
    }
    await h?.close();
  });

  const owner = Role.super_admin;

  it('TB-18: cierres exactos de la historia reconstruida (N ≥ 100) y hoy = inventory-value', async () => {
    let n = 0;
    for (const [from, to] of [['2021-02-01', '2021-03-31'], ['2021-05-01', '2021-06-30'], ['2021-09-01', '2021-10-15']]) {
      const d = await inv.dashboard(owner, { from, to, groupBy: 'day', setId: SET }, NOW);
      expect(d.unexplainedPieces).toBe(0);
      for (const b of d.buckets) {
        if (b.beforeData) continue;
        const live = truth.filter((t) => stockOn(t, b.to));
        expect([b.to, b.values.pieces, b.values.cost]).toEqual([b.to, live.length, live.reduce((s, t) => s + t.cost, 0)]);
        const stale = live.filter((t) => (Date.parse(b.to) - Date.parse(t.createdDay)) / 86400000 > d.idleDays);
        expect(b.values.stalePieces).toBe(stale.length);
        n += 1;
      }
    }
    expect(n).toBeGreaterThanOrEqual(100);
    const today = await inv.dashboard(owner, { from: '2021-12-01', to: '2021-12-15' }, NOW);
    const value = await admin.inventoryValue();
    expect(today.figures.costCents!.cents).toBe(value.atCostCents);
    expect(today.figures.saleValueCents).toBe(value.atReferenceCents);
    expect(today.figures.potentialProfitCents).toBe(value.potentialCents);
    expect(today.buckets[today.buckets.length - 1].values.cost).toBe(value.atCostCents);
    expect(today.accessoryUnits).toBeGreaterThanOrEqual(0);
  }, 60000);

  it('TB-18: pieza sin movimiento que explique su estado ⇒ contada; > 1 % ⇒ mes «no disponible», hoy sigue vivo', async () => {
    await piece(`${P}ghost`, mx('2021-03-01', 12), 500, 'lost');
    try {
      const d = await inv.dashboard(owner, { from: '2021-07-01', to: '2021-07-31', setId: SET }, NOW);
      expect(d.unexplainedPieces).toBe(1);
      const inStock = truth.filter((t) => stockOn(t, '2021-07-31')).length;
      expect(1 * 100 > inStock + 1).toBe(false); // con ~100 piezas, 1 sin explicar = 1 % o menos
      expect(d.unavailableMonths).not.toContain('2021-07');
      await piece(`${P}ghost2`, mx('2021-03-01', 12), 500, 'damaged');
      await piece(`${P}ghost3`, mx('2021-03-01', 12), 500, 'damaged');
      const e = await inv.dashboard(owner, { from: '2021-07-01', to: '2021-07-31', setId: SET }, NOW);
      expect(e.unexplainedPieces).toBe(3);
      expect(e.unavailableMonths).toContain('2021-07');
      expect(e.figures.pieces.value).toBeNull();
      expect(e.buckets.every((b) => b.values.pieces === null && b.values.cost === null)).toBe(true);
      const live = await inv.dashboard(owner, { from: '2021-12-01', to: '2021-12-15', setId: SET }, NOW);
      expect(live.figures.pieces.value).toBe(truth.filter((t) => stockOn(t, '2021-12-15')).length);
      // QA-TB-7: el mes en curso se dibuja (foto viva) ⇒ no se anuncia como «no disponible».
      expect(live.unavailableMonths).toContain('2021-07');
      expect(live.unavailableMonths).not.toContain('2021-12');
    } finally {
      await h.prisma.inventoryItem.deleteMany({ where: { id: { startsWith: `${P}ghost` } } });
    }
  }, 60000);

  it('TB-17: Σ pagado por línea = total = memo del P&L; Σ cubos = total; razón por $100 exacta', async () => {
    const q = { from: '2021-03-01', to: '2021-09-30' };
    const d = await buy.dashboard(q, NOW);
    const pnl = await fin.report(q);
    expect(d.figures.paidCents.cents).toBe(pnl.memo.inventoryPurchasesCents);
    expect(d.byLine.reduce((s, l) => s + l.paidCents, 0)).toBe(d.figures.paidCents.cents);
    expect(d.buckets.reduce((s, b) => s + (b.values.paid ?? 0), 0)).toBe(d.figures.paidCents.cents);
    const sep = await buy.dashboard({ from: '2021-09-01', to: '2021-09-30', setId: SET }, NOW);
    // 10001 repartido 7000:3000 entre las dos no rechazadas; la de mi colección se lleva 7001.
    expect([sep.figures.paidCents.cents, sep.figures.paidCreditCents.cents, sep.figures.pieces.value]).toEqual([7001, 350, 1]);
    // Sin venta de mi colección ⇒ `null`, nunca 0.
    expect(sep.figures.replenishPer100Cents.cents).toBeNull();
    expect(sep.titles.lead.ruleId).toBe('buy.empty');
    // Con venta (marzo, fixture): razón = costo neto que entró ÷ costo neto vendido sin accesorios.
    const mar = await buy.dashboard({ from: '2021-03-01', to: '2021-03-31' }, NOW);
    const p = await fin.report({ from: '2021-03-01', to: '2021-03-31' });
    const entered = await h.prisma.inventoryItem.findMany({ where: { createdAt: { gte: mx('2021-03-01', 0), lt: mx('2021-04-01', 0) } }, select: { acquisitionCostCents: true, acquisitionCostIvaCents: true } });
    const inCost = entered.reduce((s, x) => s + (x.acquisitionCostCents ?? 0) - x.acquisitionCostIvaCents, 0);
    const sold = p.own.sealed.cogsCents + p.own.raw.cogsCents + p.own.graded.cogsCents;
    expect(mar.figures.replenishPer100Cents.cents).toBe(Math.round((inCost * 10000) / sold));
  }, 60000);

  it('TB-20: entran/salen = conteo directo; horas desde el pago (23:30 MX) y retiro de bóveda incluido', async () => {
    const q = { from: '2021-03-01', to: '2021-09-30' };
    const d = await ops.dashboard(owner, q, NOW);
    const range = { gte: mx('2021-03-01', 0), lt: mx('2021-10-01', 0) };
    expect(d.figures.shipmentsIn.value).toBe(await h.prisma.shipmentRequest.count({ where: { kind: 'outbound', requestedAt: range } }));
    expect(d.figures.shipmentsOut.value).toBe(await h.prisma.shipmentRequest.count({ where: { kind: 'outbound', shippedAt: range } }));
    const aug = await ops.dashboard(owner, { from: '2021-08-01', to: '2021-08-31', groupBy: 'day' }, NOW);
    expect(aug.figures.shipmentsOut.value).toBe(1);
    expect(aug.figures.hoursToShip.value).toBe(24);
    // s2: 23:00 MX del 31-ago cae en agosto.
    expect(aug.buckets.find((b) => b.from === '2021-08-31')!.values.shipmentsIn).toBe(1);
    // Envío directo: desde `Order.settledAt` 23:30 MX, no desde `pickingAt`.
    await h.prisma.shipmentRequest.update({ where: { id: SID.s2 }, data: { shippedAt: mx('2021-03-02', 23), status: 'enviado' } });
    const mar = await ops.dashboard(owner, { from: '2021-03-02', to: '2021-03-02' }, NOW);
    const o2 = await h.prisma.order.findUniqueOrThrow({ where: { id: SID.o2 } });
    const hours = (mx('2021-03-02', 23).getTime() - o2.settledAt!.getTime()) / 3_600_000;
    expect(mar.figures.hoursToShip.value).toBe(Math.round(hours * 10) / 10);
    const p = await fin.report(q);
    expect(d.figures.shippingResultCents!.cents).toBe(p.total.sellingCosts.shippingResultCents);
  }, 60000);

  it('TB-9/TB-21: operador sin un solo importe; cliente y anónimo fuera', async () => {
    const op = Role.vault_operator;
    const q = { from: '2021-03-01', to: '2021-09-30' };
    for (const res of [await inv.dashboard(op, q, NOW), await ops.dashboard(op, q, NOW)]) expect(moneyLeaks(res)).toEqual([]);
    const i = await inv.dashboard(op, q, NOW);
    expect([i.demand, i.matrixUnit, i.figures.monthsOfInventory, i.titles.chart.cost]).toEqual([null, 'count', null, null]);
    for (const [path, expected] of [
      ['purchases', [200, 403, 403, 401]],
      ['inventory', [200, 200, 403, 401]],
      ['operations', [200, 200, 403, 401]],
    ] as const) {
      const url = `/admin/reports/${path}/dashboard?from=2021-03-01&to=2021-03-31`;
      const got = [];
      for (const token of [tokens.admin, tokens.operator, tokens.customer, undefined]) got.push((await h.api('GET', url, token ? { token } : {})).status);
      expect([path, got]).toEqual([path, expected]);
    }
  }, 60000);
});
