/**
 * marketing-paid-orders.service.ts — `GET /admin/marketing/paid-orders` (API_CONTRACT §MKT.G; `DECISIONES.md` §MKT-PAGADOS;
 * PROJECT.md §6 criterio 27). ÚNICA excepción a «< 5»: pedidos pagados y centavos cobrados EXACTOS por anuncio
 * (`utm_medium=paid`, por `utm_content`). Sin nombres, correos, folios ni productos.
 *
 * Tipo propio, a propósito fuera del régimen de celdas del panel: no es una tabla de `aggregates`, `panel`, exports ni correo.
 * La población es la de g1 (`paidAdOrders`), así que `totals` = g1 exacto. Lo que aquí se publica, el planificador de familia
 * lo trata como conocido (`FamilyCell.known`). Dinero en centavos enteros.
 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { parseFirstUtm } from '../../common/first-utm';
import { MarketingAnalyticsService, paidAdOrders } from './marketing-analytics.service';
import type { MarketingPeriod, MarketingPeriodKind } from './marketing-period';
import { maskUtmContent } from './marketing-utm-content';

export interface PaidOrdersTotals {
  paidOrders: number;
  collectedCents: number;
}
export interface PaidOrdersRow extends PaidOrdersTotals {
  utmContent: string | null;
}
export interface PaidOrdersResponse {
  period: { kind: MarketingPeriodKind; from: string; to: string; label: string };
  timezone: 'America/Mexico_City';
  utmMedium: 'paid';
  measured: boolean;
  rows: PaidOrdersRow[];
  totals: PaidOrdersTotals;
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

  async report(period: MarketingPeriod): Promise<PaidOrdersResponse> {
    // Misma compuerta que g1: sin origen medido en el periodo no hay cifras (ni ceros que afirmen algo).
    const measured = await this.analytics.originMeasured(period);
    const orders = measured ? await paidAdOrders(this.prisma, period) : [];
    const byContent = new Map<string | null, PaidOrdersRow>();
    for (const o of orders) {
      const utmContent = maskUtmContent(parseFirstUtm({ utm_content: o.content }).content ?? null);
      const row = byContent.get(utmContent) ?? { utmContent, paidOrders: 0, collectedCents: 0 };
      row.paidOrders += 1;
      row.collectedCents += o.totalCents;
      byContent.set(utmContent, row);
    }
    return {
      period: { kind: period.kind, from: period.from, to: period.to, label: period.label },
      timezone: 'America/Mexico_City',
      utmMedium: 'paid',
      measured,
      rows: [...byContent.values()].sort(byOrders),
      totals: { paidOrders: orders.length, collectedCents: orders.reduce((n, o) => n + o.totalCents, 0) },
    };
  }
}
