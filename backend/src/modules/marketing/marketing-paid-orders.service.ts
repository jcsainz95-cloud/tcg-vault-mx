/**
 * marketing-paid-orders.service.ts — `GET /admin/marketing/paid-orders` (API_CONTRACT §MKT.G; `DECISIONES.md` §MKT-PAGADOS;
 * PROJECT.md §6 criterio 27). ÚNICA excepción a «< 5»: pedidos pagados y centavos de valor vendido EXACTOS por anuncio
 * (`utm_medium=paid`, por `utm_content`). Sin nombres, correos, folios ni productos.
 *
 * Periodo: semana o mes cerrados, o un día CDMX (`day`; el día en curso solo hasta el último corte de 6 h).
 *
 * Tipo propio, a propósito fuera del régimen de celdas del panel: no es una tabla de `aggregates`, `panel`, exports ni correo.
 * La población es la de g1 (`paidAdOrders`), así que `totals` = g1 exacto. Lo que aquí se publica, el planificador de familia
 * lo trata como conocido (`FamilyCell.known`). Dinero en centavos enteros.
 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { parseFirstUtm } from '../../common/first-utm';
import { addDays, isoWeekday } from '../sales-analytics/sales-period';
import { MarketingAnalyticsService, paidAdOrders } from './marketing-analytics.service';
import type { MarketingPeriodKind, PaidOrdersPeriod } from './marketing-period';
import { maskUtmContent } from './marketing-utm-content';

export interface PaidOrdersTotals {
  paidOrders: number;
  collectedCents: number;
}
export interface PaidOrdersRow extends PaidOrdersTotals {
  utmContent: string | null;
}
export interface PaidOrdersResponse {
  period:
    | { kind: MarketingPeriodKind; from: string; to: string; label: string }
    | { kind: 'day'; from: string; to: string; complete: boolean };
  timezone: 'America/Mexico_City';
  utmMedium: 'paid';
  measured: boolean;
  rows: PaidOrdersRow[];
  totals: PaidOrdersTotals;
  /** §CREDITO-TIENDA §14.3: `collectedCents` es valor de venta (Σ`totalCents`, incluye lo pagado con crédito), no dinero recibido. */
  amountBasis: 'sale_value';
}

/** Pedidos desc, clave asc, `null` al final. */
const byOrders = (a: PaidOrdersRow, b: PaidOrdersRow): number => {
  if (a.utmContent === null) return 1;
  if (b.utmContent === null) return -1;
  return b.paidOrders - a.paidOrders || (a.utmContent < b.utmContent ? -1 : 1);
};

@Injectable()
export class MarketingPaidOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analytics: MarketingAnalyticsService,
  ) {}

  async report(period: PaidOrdersPeriod): Promise<PaidOrdersResponse> {
    const before = period.kind === 'day' ? period.before : undefined;
    // Misma compuerta que g1: sin origen medido en el periodo no hay cifras (ni ceros que afirmen algo). Con `day` se
    // mira del lunes de su semana a ese día (un día sin ventas no es un día sin medición), con el mismo corte.
    const gate = period.kind === 'day' ? { from: addDays(period.from, 1 - isoWeekday(period.from)), to: period.to } : period;
    const measured = await this.analytics.originMeasured(gate, before);
    const orders = measured ? await paidAdOrders(this.prisma, period, before) : [];
    const byContent = new Map<string | null, PaidOrdersRow>();
    for (const o of orders) {
      const utmContent = maskUtmContent(parseFirstUtm({ utm_content: o.content }).content ?? null);
      const row = byContent.get(utmContent) ?? { utmContent, paidOrders: 0, collectedCents: 0 };
      row.paidOrders += 1;
      row.collectedCents += o.totalCents;
      byContent.set(utmContent, row);
    }
    return {
      period:
        period.kind === 'day'
          ? { kind: period.kind, from: period.from, to: period.to, complete: period.complete }
          : { kind: period.kind, from: period.from, to: period.to, label: period.label },
      timezone: 'America/Mexico_City',
      utmMedium: 'paid',
      measured,
      rows: [...byContent.values()].sort(byOrders),
      totals: { paidOrders: orders.length, collectedCents: orders.reduce((n, o) => n + o.totalCents, 0) },
      amountBasis: 'sale_value',
    };
  }
}
