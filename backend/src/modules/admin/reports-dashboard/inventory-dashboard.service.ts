/**
 * inventory-dashboard.service.ts — 💰 §REPORTES-TABLERO-2 §2: `GET /admin/reports/inventory/dashboard` (`staff`). Solo lectura.
 * La historia se RECONSTRUYE (`inventory-history.ts`); hoy es la foto viva (la misma que `inventory-value`). Accesorios fuera del
 * valor. Operador: piezas, porcentaje parado y unidades; sin importes, meses de inventario ni demanda.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { toMexicoCityDateKey } from '../../../common/business-days';
import { firstDataDay } from '../../sales-analytics/first-data-day';
import { addDays, daysBetween, type Ymd } from '../../sales-analytics/sales-period';
import { DemandGapsService } from '../../demand/demand-gaps.service';
import { AdminService } from '../admin.service';
import { bpsOf, LineKey, PNL_LINES } from '../pnl-allocation';
import { collectionsOf } from '../pnl-lines';
import { ReportSettingsService } from '../reports-a/report-settings.service';
import { ReportsAService } from '../reports-a/reports-a.service';
import { buildBuckets, chartOf, compareInfo, earliestDay, periodOf, readFilters } from './dashboard-common';
import { bpsDelta, changeBpsOf, changeOf, countDelta, DashLimits, matrixMonths, moneyDelta, monthRange, Range, readFrame, round1, SCREEN_LIMITS, scanRange } from './dashboard-period';
import { matches, PnlCell, readPnlCells, Selection, sumCells } from './dashboard-scan';
import { inventoryLead } from './dashboard-titles';
import { inStockAt, isStock, MovementFact, PieceHistory, pieceHistory, unavailableAt, type MovementRow, withRecoveries } from './inventory-history';
import type { DashboardQuery } from './finance-dashboard.service';
import type { DashDemandRow, DashLine, InventoryDashboardResponse, InventoryMetric, Unit } from './dashboard.types';

const METRICS: Record<InventoryMetric, Unit> = { cost: 'cents', pieces: 'count', stalePieces: 'count', monthsOfInventory: 'months' };
/** Las líneas de PIEZA (de `ProductType`, sin lista a mano). */
const PIECE_LINES = PNL_LINES.filter((l): l is Exclude<LineKey, 'accessory' | 'unassigned'> => l !== 'accessory' && l !== 'unassigned');
const DAYS_OF_SALES = 90;

interface Piece extends PieceHistory {
  id: string;
  line: LineKey;
  setId: string | null;
  cost: number;
  costMissing: boolean;
  /** De la plataforma y en existencia HOY. */
  live: boolean;
}
interface Snapshot {
  pieces: number;
  cost: number;
  stale: number;
  staleCost: number;
}

@Injectable()
export class InventoryDashboardService {
  private readonly logger = new Logger(InventoryDashboardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly admin: AdminService,
    private readonly settings: ReportSettingsService,
    private readonly demand: DemandGapsService,
  ) {}

  private async readPieces(): Promise<Piece[]> {
    const [items, movements, recoveries] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        select: { id: true, createdAt: true, status: true, ownerType: true, productType: true, cardId: true, sealedProductId: true, acquisitionCostCents: true },
      }),
      this.prisma.inventoryMovement.findMany({
        where: { OR: [{ fromStatus: { not: null } }, { toStatus: { not: null } }] },
        select: { itemId: true, fromStatus: true, toStatus: true, createdAt: true, reason: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.auditLog.findMany({
        where: { action: 'order.chargeback_inventory', after: { path: ['outcome'], equals: 'recuperada' } },
        select: { after: true, createdAt: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const recoveredAt = new Map<string, Date[]>();
    for (const log of recoveries) {
      const ids = (log.after as { inventoryItemIds?: unknown } | null)?.inventoryItemIds;
      for (const id of Array.isArray(ids) ? ids : []) {
        if (typeof id !== 'string') continue;
        recoveredAt.set(id, [...(recoveredAt.get(id) ?? []), log.createdAt]);
      }
    }
    const rawByItem = new Map<string, MovementRow[]>();
    for (const m of movements) {
      const list = rawByItem.get(m.itemId) ?? [];
      list.push(m);
      rawByItem.set(m.itemId, list);
    }
    const byItem = new Map<string, MovementFact[]>();
    for (const [itemId, rows] of rawByItem) {
      byItem.set(
        itemId,
        withRecoveries(rows, recoveredAt.get(itemId) ?? []).map((m) => ({ day: toMexicoCityDateKey(m.createdAt), fromStatus: m.fromStatus, toStatus: m.toStatus })),
      );
    }
    const refs = items.map((i) => ({ line: i.productType as LineKey, cardId: i.cardId, sealedProductId: i.sealedProductId }));
    const setOf = await collectionsOf(this.prisma, refs);
    return items.map((it, i) => {
      const live = it.ownerType === 'platform' && isStock(it.status);
      return {
        ...pieceHistory(toMexicoCityDateKey(it.createdAt), live, byItem.get(it.id) ?? []),
        id: it.id,
        line: refs[i].line,
        setId: setOf(refs[i]),
        cost: it.acquisitionCostCents ?? 0,
        costMissing: it.acquisitionCostCents == null,
        live,
      };
    });
  }

  async dashboard(role: Role, q: DashboardQuery, now: Date = new Date(), limits: DashLimits = SCREEN_LIMITS): Promise<InventoryDashboardResponse> {
    const owner = role === Role.super_admin;
    const f = readFrame(q, now, limits);
    const filters = await readFilters(this.prisma, q);
    const sel: Selection = { line: filters.line, setId: filters.setId };
    const [all, { settings }, firstSale] = await Promise.all([this.readPieces(), this.settings.effective(), firstDataDay(this.prisma)]);
    const idleDays = settings.idleDays;
    let firstItem: Ymd | null = null;
    for (const p of all) if (firstItem === null || p.createdDay < firstItem) firstItem = p.createdDay;
    const dataStart = earliestDay(firstItem);
    const months = matrixMonths(f.to, dataStart);
    const scan = scanRange(f, months);
    const cells: PnlCell[] = owner ? await readPnlCells(this.prisma, { from: addDays(scan.from, -DAYS_OF_SALES), to: scan.to }) : [];

    // Disponibilidad por mes y selección (la cifra que se muestra es la de la selección).
    const explained = all.filter((p) => p.explained);
    const unexplained = all.filter((p) => !p.explained);
    const monthOk = new Map<string, boolean>();
    const available = (ym: string, s: Selection): boolean => {
      const key = `${ym}|${s.line}|${s.setId ?? ''}`;
      let ok = monthOk.get(key);
      if (ok === undefined) {
        const end = monthRange(ym, f.today).to;
        const u = unexplained.filter((p) => matches(s, p) && p.createdDay <= end).length;
        ok = u === 0 || !unavailableAt(explained.filter((p) => matches(s, p) && inStockAt(p, end)).length, u);
        monthOk.set(key, ok);
      }
      return ok;
    };

    const cache = new Map<string, Snapshot | null>();
    /** Existencia al cierre de `day` de la selección; `null` = antes de la primera alta o mes «no disponible». Hoy: foto viva. */
    const at = (day: Ymd, s: Selection = sel): Snapshot | null => {
      const key = `${day}|${s.line}|${s.setId ?? ''}`;
      let v = cache.get(key);
      if (v !== undefined) return v;
      const isToday = day === f.today;
      if (dataStart === null || day < dataStart || (!isToday && !available(day.slice(0, 7), s))) v = null;
      else {
        v = { pieces: 0, cost: 0, stale: 0, staleCost: 0 };
        for (const p of isToday ? all : explained) {
          if (!matches(s, p) || !(isToday ? p.live : inStockAt(p, day))) continue;
          v.pieces += 1;
          v.cost += p.cost;
          if (daysBetween(p.createdDay, day) > idleDays) {
            v.stale += 1;
            v.staleCost += p.cost;
          }
        }
      }
      cache.set(key, v);
      return v;
    };
    /** `costo / (costo vendido de los 90 días previos / 3)`; `null` sin ventas. */
    const monthsOfInventory = (day: Ymd, s: Selection = sel): number | null => {
      const snap = at(day, s);
      if (!owner || !snap) return null;
      const window: Range = { from: addDays(day, -DAYS_OF_SALES), to: addDays(day, -1) };
      const sold = PIECE_LINES.filter((l) => s.line === 'all' || s.line === l).reduce((t, line) => t + sumCells(cells, window, { line, setId: s.setId }).cogsCents, 0);
      return sold > 0 ? round1((snap.cost * 3) / sold) : null;
    };
    const valuesOf = (r: Range): Record<InventoryMetric, number | null> => {
      const snap = at(r.to);
      return {
        cost: owner && snap ? snap.cost : null,
        pieces: snap ? snap.pieces : null,
        stalePieces: snap ? snap.stale : null,
        monthsOfInventory: monthsOfInventory(r.to),
      };
    };

    const compare = compareInfo(f, dataStart);
    const none = compare.basis === 'none';
    const p = <T,>(v: T): T | null => (none ? null : v);
    const cur = at(f.to);
    const prev = p(at(f.cmp.to));
    const staleBps = (s: Snapshot | null) => (s && s.pieces > 0 ? bpsOf(s.stale, s.pieces) : null);
    const moi = monthsOfInventory(f.to);
    const prevMoi = p(monthsOfInventory(f.cmp.to));
    const buckets = buildBuckets(f, dataStart, METRICS, valuesOf);

    // Solo hoy: la MISMA valuación de `inventory-value`.
    const valued = await this.admin.valuedInventoryItems();
    const pieceById = new Map(all.map((x) => [x.id, x]));
    const ageing = ReportsAService.AGING_KEYS.map((key) => ({ key, pieces: 0, costCents: 0, valueCents: 0 }));
    let saleValue = 0;
    let pricedCost = 0;
    let priced = 0;
    let pendingPriceCount = 0;
    for (const v of valued) {
      const piece = pieceById.get(v.id);
      if (!piece || !matches(sel, piece)) continue;
      saleValue += v.referenceCents ?? 0;
      if (v.referenceCents === null) pendingPriceCount += 1;
      else {
        priced += 1;
        pricedCost += piece.cost;
      }
      const age = Math.max(0, daysBetween(piece.createdDay, f.today));
      const bucket = ageing[ReportsAService.AGING_KEYS.indexOf(ReportsAService.bucketKeyOfAge(age))];
      bucket.pieces += 1;
      bucket.costCents += piece.cost;
      bucket.valueCents += v.referenceCents ?? 0;
    }

    const lines = PIECE_LINES.filter((l) => sel.line === 'all' || sel.line === l);
    const byLine = lines.map((line) => {
      const s: Selection = { line, setId: sel.setId };
      const a = at(f.to, s);
      const b = p(at(f.cmp.to, s));
      return {
        line: line as DashLine,
        costCents: owner && a ? a.cost : null,
        previousCostCents: owner && b ? b.cost : null,
        pieces: a?.pieces ?? 0,
        previousPieces: b?.pieces ?? null,
        stalePieces: a?.stale ?? 0,
        monthsOfInventory: monthsOfInventory(f.to, s),
        costSeries: f.buckets.map((bk) => (owner ? (at(bk.to, s)?.cost ?? null) : null)),
        pieceSeries: f.buckets.map((bk) => at(bk.to, s)?.pieces ?? null),
        costChangeBps: owner ? changeBpsOf(a?.cost ?? null, b?.cost ?? null) : null,
        piecesChangeBps: changeBpsOf(a?.pieces ?? null, b?.pieces ?? null),
      };
    });

    const unit = owner ? ('cents' as const) : ('count' as const);
    const valueOfSnap = (s: Snapshot | null) => (s ? (owner ? s.cost : s.pieces) : null);
    const rowOf = (key: DashLine | 'total', s: Selection) => ({
      key,
      values: months.map((m) => valueOfSnap(at(monthRange(m, f.today).to, s))),
      change: changeOf(valueOfSnap(at(f.to, s)), p(valueOfSnap(at(f.cmp.to, s))), false),
    });
    const rows = [...lines.map((line) => rowOf(line, { line, setId: sel.setId })), rowOf('total', sel)];

    const accessories = await this.prisma.accessory.aggregate({ _sum: { stockQty: true } });
    let demand: DashDemandRow[] | null = null;
    if (owner) {
      try {
        demand = (await this.demand.report({}, now)).rows.slice(0, settings.rankingSize) as DashDemandRow[];
      } catch (e) {
        this.logger.warn(`inventory dashboard: demanda no disponible (${e instanceof Error ? e.constructor.name : 'error'})`);
      }
    }

    return {
      period: periodOf(f),
      compare,
      filters,
      firstDataDay: dataStart,
      idleDays,
      figures: {
        costCents: owner ? moneyDelta(cur?.cost ?? null, prev?.cost ?? null) : null,
        pieces: countDelta(cur?.pieces ?? null, prev?.pieces ?? null),
        stalePieces: countDelta(cur?.stale ?? null, prev?.stale ?? null),
        staleCostCents: owner ? moneyDelta(cur?.staleCost ?? null, prev?.staleCost ?? null) : null,
        staleBps: bpsDelta(staleBps(cur), staleBps(prev)),
        monthsOfInventory: owner ? { value: moi, previous: prevMoi, diff: moi === null || prevMoi === null ? null : round1(moi - prevMoi) } : null,
        saleValueCents: owner ? saleValue : null,
        potentialProfitCents: owner && priced > 0 ? saleValue - pricedCost : null,
        pendingPriceCount,
      },
      fewData: firstSale === null || daysBetween(firstSale, f.to) < DAYS_OF_SALES,
      buckets,
      byLine,
      aging: { buckets: ageing.map((b) => ({ ...b, costCents: owner ? b.costCents : null, valueCents: owner ? b.valueCents : null })) },
      accessoryUnits: accessories._sum.stockQty ?? 0,
      excluded: ['accessory'],
      demand,
      matrix: { months, rows },
      matrixUnit: unit,
      titles: {
        lead: inventoryLead({ unit, value: valueOfSnap(cur), previous: valueOfSnap(prev), compare: f.mode, basis: compare.basis }),
        chart: {
          cost: owner ? chartOf(buckets, 'cost', f.groupBy, 'cents', { neutral: true }) : null,
          pieces: chartOf(buckets, 'pieces', f.groupBy, 'count', { neutral: true }),
          stalePieces: chartOf(buckets, 'stalePieces', f.groupBy, 'count', { lowerIsBetter: true }),
          monthsOfInventory: owner ? chartOf(buckets, 'monthsOfInventory', f.groupBy, 'months', { neutral: true }) : null,
        },
      },
      unexplainedPieces: unexplained.filter((x) => matches(sel, x)).length,
      // El mes en curso se dibuja con la foto viva de hoy: no se anuncia como «no disponible» (QA-TB-7).
      unavailableMonths: months.filter((m) => monthRange(m, f.today).to !== f.today && !available(m, sel)),
      costMissingCount: all.filter((x) => x.live && x.costMissing && matches(sel, x)).length,
    };
  }
}
