/**
 * operations-dashboard.service.ts — §REPORTES-TABLERO-2 §3: `GET /admin/reports/operations/dashboard` (`staff`). Envíos de
 * salida (`OUTBOUND_ONLY`): entran por `requestedAt`, salen por `shippedAt` (como `operations/flow`). Operador: sin importes.
 *
 * Horas para enviar = `shippedAt` − momento de pago: envío directo (`orderId`) ⇒ `Order.settledAt`; retiro ⇒
 * `pickingAt ?? requestedAt`. `pickingAt` es la entrada a «por preparar»: la escribe la confirmación del pago (webhook/settle)
 * o, sin cobro (retiro gratis, recoger en tienda, paso manual del admin), ese mismo acto.
 */
import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { toMexicoCityDateKey } from '../../../common/business-days';
import { firstDataDay } from '../../sales-analytics/first-data-day';
import { mxRange } from '../../sales-analytics/sales-period';
import { OUTBOUND_ONLY } from '../../shipments/label-subject';
import { buildBuckets, chartOf, compareInfo, earliestDay, periodOf } from './dashboard-common';
import { changeOf, countDelta, DashLimits, matrixMonths, moneyDelta, monthRange, Range, readFrame, round1, SCREEN_LIMITS, scanRange } from './dashboard-period';
import { ALL, readPnlCells, sumCells, within } from './dashboard-scan';
import { opsTitle, shipTitle } from './dashboard-titles';
import type { DashboardQuery } from './finance-dashboard.service';
import { deltaOf } from '../pnl-core';
import type { OperationsDashboardResponse, OperationsMetric, Unit } from './dashboard.types';

const METRICS: Record<OperationsMetric, Unit> = { shipmentsIn: 'count', shipmentsOut: 'count', hoursToShip: 'hours', shippingResult: 'cents' };

@Injectable()
export class OperationsDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(role: Role, q: DashboardQuery, now: Date = new Date(), limits: DashLimits = SCREEN_LIMITS): Promise<OperationsDashboardResponse> {
    const owner = role === Role.super_admin;
    const f = readFrame(q, now, limits);
    const [firstSale, firstShipment] = await Promise.all([
      firstDataDay(this.prisma),
      this.prisma.shipmentRequest.findFirst({ where: { ...OUTBOUND_ONLY }, orderBy: { requestedAt: 'asc' }, select: { requestedAt: true } }),
    ]);
    const dataStart = earliestDay(firstSale, firstShipment?.requestedAt);
    const months = matrixMonths(f.to, dataStart);
    const scan = scanRange(f, months);
    const range = mxRange(scan.from, scan.to);
    const [requested, shipped, cells] = await Promise.all([
      this.prisma.shipmentRequest.findMany({ where: { ...OUTBOUND_ONLY, requestedAt: range }, select: { requestedAt: true } }),
      this.prisma.shipmentRequest.findMany({
        where: { ...OUTBOUND_ONLY, shippedAt: range },
        select: { shippedAt: true, requestedAt: true, pickingAt: true, orderId: true, order: { select: { settledAt: true } } },
      }),
      owner ? readPnlCells(this.prisma, scan) : Promise.resolve(null),
    ]);
    const inDays = requested.map((s) => toMexicoCityDateKey(s.requestedAt));
    const outs = shipped.map((s) => {
      const paid = (s.orderId ? s.order?.settledAt : null) ?? s.pickingAt ?? s.requestedAt;
      return { day: toMexicoCityDateKey(s.shippedAt as Date), hours: ((s.shippedAt as Date).getTime() - paid.getTime()) / 3_600_000 };
    });
    const valuesOf = (r: Range): Record<OperationsMetric, number | null> => {
      const out = outs.filter((o) => within(o.day, r));
      return {
        shipmentsIn: inDays.filter((d) => within(d, r)).length,
        shipmentsOut: out.length,
        hoursToShip: out.length ? round1(out.reduce((s, o) => s + o.hours, 0) / out.length) : null,
        shippingResult: cells ? sumCells(cells, r, ALL).shippingResultCents : null,
      };
    };

    const compare = compareInfo(f, dataStart);
    const none = compare.basis === 'none';
    const p = <T,>(v: T): T | null => (none ? null : v);
    const cur = valuesOf(f);
    const prev = valuesOf(f.cmp);
    const buckets = buildBuckets(f, dataStart, METRICS, valuesOf);
    const monthValues = months.map((m) => valuesOf(monthRange(m, f.today)));
    const keys = Object.keys(METRICS) as OperationsMetric[];
    const hours = cur.hoursToShip;
    const prevHours = p(prev.hoursToShip);
    return {
      period: periodOf(f),
      compare,
      firstDataDay: dataStart,
      figures: {
        shipmentsIn: countDelta(cur.shipmentsIn, p(prev.shipmentsIn)),
        shipmentsOut: countDelta(cur.shipmentsOut, p(prev.shipmentsOut)),
        hoursToShip: {
          value: hours,
          previous: prevHours,
          diff: hours === null || prevHours === null ? null : round1(hours - prevHours),
          deltaBps: hours === null || prevHours === null ? null : deltaOf(Math.round(hours * 10), Math.round(prevHours * 10)).deltaBps,
        },
        shippingResultCents: owner ? moneyDelta(cur.shippingResult, p(prev.shippingResult)) : null,
      },
      buckets,
      matrix: { months, rows: keys.map((key) => ({ key, values: monthValues.map((v) => v[key]), change: changeOf(cur[key], p(prev[key]), false) })) },
      titles: {
        lead: opsTitle(cur.shipmentsIn as number, cur.shipmentsOut as number),
        sub: shipTitle(cur.shippingResult),
        chart: {
          shipmentsIn: chartOf(buckets, 'shipmentsIn', f.groupBy, 'count', { neutral: true }),
          shipmentsOut: chartOf(buckets, 'shipmentsOut', f.groupBy, 'count', { neutral: true }),
          hoursToShip: chartOf(buckets, 'hoursToShip', f.groupBy, 'hours', { lowerIsBetter: true }),
          shippingResult: owner ? chartOf(buckets, 'shippingResult', f.groupBy, 'cents') : null,
        },
      },
    };
  }
}
