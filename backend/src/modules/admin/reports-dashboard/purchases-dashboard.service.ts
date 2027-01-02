/**
 * purchases-dashboard.service.ts — 💰 §REPORTES-TABLERO-2 §1: `GET /admin/reports/purchases/dashboard` (`super_admin`). Solo
 * lectura. Pagado = `memo.inventoryPurchasesCents` (efectivo por `paidAt`), repartido por mayor residuo (`dashboard-scan.ts`).
 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { toMexicoCityDateKey } from '../../../common/business-days';
import { firstDataDay } from '../../sales-analytics/first-data-day';
import { mxRange } from '../../sales-analytics/sales-period';
import { bpsOf, LineKey, PNL_LINES } from '../pnl-allocation';
import { collectionsOf } from '../pnl-lines';
import { buildBuckets, chartOf, compareInfo, earliestDay, periodOf, readFilters } from './dashboard-common';
import { changeBpsOf, changeOf, countDelta, DashLimits, matrixMonths, moneyDelta, monthRange, Range, readFrame, SCREEN_LIMITS, scanRange } from './dashboard-period';
import { matches, readPnlCells, readPurchases, Selection, sumCells, sumPurchases, within } from './dashboard-scan';
import { buyTitle } from './dashboard-titles';
import type { DashboardQuery } from './finance-dashboard.service';
import type { DashLine, PurchasesDashboardResponse, PurchasesMetric, Unit } from './dashboard.types';

const METRICS: Record<PurchasesMetric, Unit> = { paid: 'cents', paidCredit: 'cents', pieces: 'count', replenishPer100: 'cents' };

@Injectable()
export class PurchasesDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(q: DashboardQuery, now: Date = new Date(), limits: DashLimits = SCREEN_LIMITS): Promise<PurchasesDashboardResponse> {
    const f = readFrame(q, now, limits);
    const filters = await readFilters(this.prisma, q);
    const sel: Selection = { line: filters.line, setId: filters.setId };
    const [firstSale, firstItem, firstPaid] = await Promise.all([
      firstDataDay(this.prisma),
      this.prisma.inventoryItem.findFirst({ orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
      this.prisma.sellRequest.findFirst({ where: { status: 'pagada', paidAt: { not: null } }, orderBy: { paidAt: 'asc' }, select: { paidAt: true } }),
    ]);
    const dataStart = earliestDay(firstSale, firstItem?.createdAt, firstPaid?.paidAt);
    const months = matrixMonths(f.to, dataStart);
    const scan = scanRange(f, months);
    const [purchases, cells, entered] = await Promise.all([
      readPurchases(this.prisma, scan),
      readPnlCells(this.prisma, scan),
      this.prisma.inventoryItem.findMany({
        where: { createdAt: mxRange(scan.from, scan.to) },
        select: { createdAt: true, productType: true, cardId: true, sealedProductId: true, acquisitionCostCents: true, acquisitionCostIvaCents: true },
      }),
    ]);
    const refs = entered.map((p) => ({ line: p.productType as LineKey, cardId: p.cardId, sealedProductId: p.sealedProductId }));
    const setOf = await collectionsOf(this.prisma, refs);
    const inflow = entered.map((p, i) => ({
      day: toMexicoCityDateKey(p.createdAt),
      line: refs[i].line,
      setId: setOf(refs[i]),
      cost: (p.acquisitionCostCents ?? 0) - p.acquisitionCostIvaCents,
      missing: p.acquisitionCostCents == null,
    }));

    /** «Por cada $100 de costo vendido entraron $N» (centavos = puntos base); `null` sin venta. Sin accesorios. */
    const replenish = (r: Range): number | null => {
      if (sel.line === 'accessory') return null;
      const sold = PNL_LINES.filter((l) => l !== 'accessory' && l !== 'unassigned' && (sel.line === 'all' || sel.line === l))
        .reduce((s, line) => s + sumCells(cells, r, { line, setId: sel.setId }).cogsCents, 0);
      if (sold <= 0) return null;
      let cost = 0;
      for (const x of inflow) if (within(x.day, r) && matches(sel, x)) cost += x.cost;
      return bpsOf(cost, sold);
    };
    const valuesOf = (r: Range): Record<PurchasesMetric, number | null> => {
      const t = sumPurchases(purchases, r, sel);
      return { paid: t.paidCents, paidCredit: t.creditCents, pieces: t.pieces, replenishPer100: replenish(r) };
    };

    const compare = compareInfo(f, dataStart);
    const none = compare.basis === 'none';
    const p = <T,>(v: T): T | null => (none ? null : v);
    const cur = valuesOf(f);
    const prev = valuesOf(f.cmp);
    const buckets = buildBuckets(f, dataStart, METRICS, valuesOf);

    const lines = PNL_LINES.filter((l) => sel.line === 'all' || sel.line === l);
    const byLine = lines
      .map((line: LineKey) => {
        const s: Selection = { line, setId: sel.setId };
        const paidCents = sumPurchases(purchases, f, s).paidCents;
        const previousPaidCents = p(sumPurchases(purchases, f.cmp, s).paidCents);
        return {
          line: line as DashLine,
          paidCents,
          previousPaidCents,
          changeBps: changeBpsOf(paidCents, previousPaidCents),
          series: f.buckets.map((b, i) => (buckets[i].beforeData ? null : sumPurchases(purchases, b, s).paidCents)),
        };
      })
      .filter((l) => l.paidCents !== 0 || !!l.previousPaidCents || l.series.some((x) => !!x));

    const rowOf = (key: DashLine | 'total', s: Selection) => ({
      key,
      values: months.map((m) => sumPurchases(purchases, monthRange(m, f.today), s).paidCents),
      change: changeOf(sumPurchases(purchases, f, s).paidCents, p(sumPurchases(purchases, f.cmp, s).paidCents), false),
    });
    const rows = [
      ...lines.map((line) => rowOf(line as DashLine, { line, setId: sel.setId })).filter((r) => r.key !== 'unassigned' || r.values.some((v) => !!v)),
      rowOf('total', sel),
    ];

    const chart = Object.fromEntries(
      (Object.keys(METRICS) as PurchasesMetric[]).map((m) => [m, chartOf(buckets, m, f.groupBy, METRICS[m], { neutral: true })]),
    ) as PurchasesDashboardResponse['titles']['chart'];

    return {
      period: periodOf(f),
      compare,
      filters,
      firstDataDay: dataStart,
      figures: {
        paidCents: moneyDelta(cur.paid, p(prev.paid)),
        paidCreditCents: moneyDelta(cur.paidCredit, p(prev.paidCredit)),
        pieces: countDelta(cur.pieces, p(prev.pieces)),
        replenishPer100Cents: moneyDelta(cur.replenishPer100, p(prev.replenishPer100)),
      },
      buckets,
      byLine,
      matrix: { months, rows },
      titles: { lead: buyTitle(cur.replenishPer100), chart },
      costMissingCount: inflow.filter((x) => x.missing && within(x.day, f) && matches(sel, x)).length,
    };
  }
}
