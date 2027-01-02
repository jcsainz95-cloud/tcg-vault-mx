/**
 * marketing-dashboard.service.ts — §REPORTES-TABLERO-2 §4: `GET /admin/reports/marketing/dashboard` (SOLO `super_admin`: cifras
 * exactas, como su panel). GA4 sale de DOS consultas por fecha sobre todo el tramo (día, semana y mes se suman aquí), con el
 * mismo filtro de tráfico propio del panel (`MarketingExternalSources.ga4Report`). Sin GA4 ⇒ `measured:false` y `null`, nunca 0.
 * ⛔ No toca exportaciones, tokens, correo ni `aggregates`.
 */
import { Injectable, Logger } from '@nestjs/common';
import { parseEnumFilter } from '../../common/enum-filter';
import { toMexicoCityDateKey } from '../../common/business-days';
import { PrismaService } from '../../prisma/prisma.service';
import { firstDataDay } from '../sales-analytics/first-data-day';
import { addDays, mxRange, type Ymd } from '../sales-analytics/sales-period';
import { buildBuckets, chartOf, compareInfo, earliestDay, periodOf } from '../admin/reports-dashboard/dashboard-common';
import { bpsDelta, changeBpsOf, changeOf, countDelta, DashLimits, FrameQuery, matrixMonths, monthRange, Range, readFrame, SCREEN_LIMITS, scanRange } from '../admin/reports-dashboard/dashboard-period';
import { marketingLead } from '../admin/reports-dashboard/dashboard-titles';
import type { DashOrigin, FunnelStep, MarketingDashboardResponse, MarketingMetric, Unit } from '../admin/reports-dashboard/dashboard.types';
import { bpsOf } from '../admin/pnl-allocation';
import { isInternalUtm } from './internal-traffic';
import { effectiveOrigin, MarketingAnalyticsService, ORIGIN_SELECT } from './marketing-analytics.service';
import { MarketingExternalSources, type Ga4ReportSpec, type Ga4Row } from './marketing-external-sources';
import { A4_GROUPS, a4Group } from './marketing-ga4';

export const DASH_ORIGINS: readonly DashOrigin[] = ['instagram_organic', 'instagram_paid', 'google', 'ai', 'direct_other'];
/** Mismo orden que `A4_GROUPS` (los cinco del panel). */
const originOfGroup = (g: (typeof A4_GROUPS)[number]): DashOrigin => DASH_ORIGINS[A4_GROUPS.indexOf(g)];

const METRICS: Record<MarketingMetric, Unit> = { visits: 'count', conversion: 'bps', paidOrders: 'count' };
const FUNNEL: readonly Exclude<FunnelStep, 'sessions'>[] = ['view_item', 'add_to_cart', 'begin_checkout', 'purchase'];
export const GA4_DASH_TIMEOUT_MS = 5000;
const SESSIONS_BY_DATE: Ga4ReportSpec = { dimensions: ['date', 'sessionSource', 'sessionMedium', 'sessionDefaultChannelGroup'], metrics: ['sessions'], limit: 100_000 };
const EVENTS_BY_DATE: Ga4ReportSpec = { dimensions: ['date', 'eventName'], metrics: ['eventCount'], inList: { dimension: 'eventName', values: FUNNEL }, limit: 100_000 };

interface Ga4Data {
  sessions: { day: Ymd; origin: DashOrigin; n: number }[];
  events: { day: Ymd; event: string; n: number }[];
}

const ymdOfGa4 = (d: string): Ymd => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

export interface MarketingDashboardQuery extends FrameQuery {
  origin?: unknown;
}

@Injectable()
export class MarketingDashboardService {
  private readonly logger = new Logger(MarketingDashboardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly external: MarketingExternalSources,
    private readonly analytics: MarketingAnalyticsService,
  ) {}

  /** `null` = GA4 apagado, caído, lento (> 5 s) o fuera de huso. Un fallo no se cachea: se reintenta al volver a abrir. */
  async readGa4(range: Range, now: Date, timeoutMs = GA4_DASH_TIMEOUT_MS): Promise<Ga4Data | null> {
    if (!this.analytics.ga4Live()) return null;
    let timer: NodeJS.Timeout | undefined;
    const slow = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    try {
      const read = Promise.all([this.external.ga4Report(SESSIONS_BY_DATE, range.from, range.to, now), this.external.ga4Report(EVENTS_BY_DATE, range.from, range.to, now)]);
      const got = await Promise.race([read, slow]);
      if (!got) {
        this.logger.warn('marketing dashboard: GA4 tardó más del tope');
        return null;
      }
      const [s, e] = got;
      if (!s.ok || !e.ok) return null;
      if ([s, e].some((r) => r.timeZone !== undefined && r.timeZone !== 'America/Mexico_City')) return null;
      return {
        sessions: s.rows.map((r: Ga4Row) => ({ day: ymdOfGa4(r.dimensions[0]), origin: originOfGroup(a4Group(r.dimensions[1], r.dimensions[2], r.dimensions[3])), n: r.metrics[0] ?? 0 })),
        events: e.rows.map((r: Ga4Row) => ({ day: ymdOfGa4(r.dimensions[0]), event: r.dimensions[1], n: r.metrics[0] ?? 0 })),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async dashboard(q: MarketingDashboardQuery, now: Date = new Date(), limits: DashLimits = SCREEN_LIMITS, timeoutMs = GA4_DASH_TIMEOUT_MS): Promise<MarketingDashboardResponse> {
    const f = readFrame(q, now, limits);
    const origin = parseEnumFilter('origin', q.origin, [...DASH_ORIGINS, 'all'] as const) ?? 'all';
    const firstSale = await firstDataDay(this.prisma);
    const guessMonths = matrixMonths(f.to, firstSale ?? f.from);
    const guess = scanRange(f, guessMonths);
    const ga4 = await this.readGa4(guess, now, timeoutMs);
    let measuredSince: Ymd | null = null;
    for (const r of ga4?.sessions ?? []) if (measuredSince === null || r.day < measuredSince) measuredSince = r.day;
    const dataStart = earliestDay(firstSale, measuredSince);
    const months = matrixMonths(f.to, dataStart);

    const orders = await this.prisma.order.findMany({
      where: { status: { in: ['settled', 'refunded', 'chargeback'] }, settledAt: mxRange(guess.from, guess.to) },
      select: { settledAt: true, measurementConsentAnalytics: true, ...ORIGIN_SELECT },
    });
    const paid = orders.map((o) => {
      const eff = effectiveOrigin(o);
      // Tráfico propio (por la fuente ganadora) fuera de «por origen»; sin origen pero con permiso = directo.
      const known = eff ? !isInternalUtm(eff.source) : o.measurementConsentAnalytics === true;
      return { day: toMexicoCityDateKey(o.settledAt as Date), origin: known ? originOfOrder(eff?.source ?? '', eff?.medium ?? '') : null };
    });

    const measuredIn = (r: Range) => measuredSince !== null && r.to >= measuredSince;
    const inR = (day: Ymd, r: Range) => day >= r.from && day <= r.to;
    const sessionsOf = (r: Range, o: DashOrigin | 'all') => (measuredIn(r) ? ga4!.sessions.reduce((s, x) => (inR(x.day, r) && (o === 'all' || x.origin === o) ? s + x.n : s), 0) : null);
    const eventsOf = (r: Range, event: string) => (measuredIn(r) ? ga4!.events.reduce((s, x) => (inR(x.day, r) && x.event === event ? s + x.n : s), 0) : null);
    const ordersOf = (r: Range, o: DashOrigin | 'all') => paid.filter((x) => inR(x.day, r) && (o === 'all' || x.origin === o)).length;
    const conversionOf = (r: Range): number | null => {
      if (origin !== 'all') return null;
      const s = sessionsOf(r, 'all');
      const buys = eventsOf(r, 'purchase');
      return s && buys !== null ? bpsOf(buys, s) : null;
    };
    const valuesOf = (r: Range): Record<MarketingMetric, number | null> => ({ visits: sessionsOf(r, origin), conversion: conversionOf(r), paidOrders: ordersOf(r, origin) });

    const compare = compareInfo(f, dataStart);
    const none = compare.basis === 'none';
    const p = <T,>(v: T): T | null => (none ? null : v);
    const cur = valuesOf(f);
    const prev = valuesOf(f.cmp);
    const buckets = buildBuckets(f, dataStart, METRICS, valuesOf);
    const monthValues = months.map((m) => valuesOf(monthRange(m, f.today)));
    const keys = Object.keys(METRICS) as MarketingMetric[];

    return {
      period: periodOf(f),
      compare,
      filters: { origin },
      firstDataDay: dataStart,
      measured: ga4 !== null,
      measuredSince,
      processingFrom: addDays(f.today, -2),
      figures: {
        visits: countDelta(cur.visits, p(prev.visits)),
        conversionBps: bpsDelta(cur.conversion, p(prev.conversion)),
        paidOrders: countDelta(cur.paidOrders, p(prev.paidOrders)),
      },
      buckets,
      funnel: funnelOf(
        (['sessions', ...FUNNEL] as FunnelStep[]).map((step) => {
          const of = (r: Range) => (step === 'sessions' ? sessionsOf(r, 'all') : eventsOf(r, step));
          return { step, count: of(f), previous: p(of(f.cmp)) };
        }),
      ),
      byOrigin: DASH_ORIGINS.map((o) => {
        const visits = sessionsOf(f, o);
        const previousVisits = p(sessionsOf(f.cmp, o));
        const paidOrders = ordersOf(f, o);
        const previousPaidOrders = p(ordersOf(f.cmp, o));
        return {
          origin: o,
          visits,
          previousVisits,
          paidOrders,
          previousPaidOrders,
          series: f.buckets.map((b) => sessionsOf(b, o)),
          changeBps: changeBpsOf(visits, previousVisits),
          paidOrdersChangeBps: changeBpsOf(paidOrders, previousPaidOrders),
        };
      }),
      matrix: { months, rows: keys.map((key) => ({ key, values: monthValues.map((v) => v[key]), change: changeOf(cur[key], p(prev[key]), key === 'conversion') })) },
      titles: {
        lead: marketingLead({ measured: ga4 !== null, visits: cur.visits, previous: p(prev.visits), compare: f.mode, basis: compare.basis }),
        chart: {
          visits: chartOf(buckets, 'visits', f.groupBy, 'count'),
          conversion: chartOf(buckets, 'conversion', f.groupBy, 'bps'),
          paidOrders: chartOf(buckets, 'paidOrders', f.groupBy, 'count'),
        },
      },
    };
  }
}

/** §8: variación contra la comparación y `passBps` = paso ÷ el anterior (`null` en el primero o si el anterior es 0). */
export function funnelOf(steps: { step: FunnelStep; count: number | null; previous: number | null }[]): MarketingDashboardResponse['funnel'] {
  return steps.map((s, i) => {
    const before = i === 0 ? null : steps[i - 1].count;
    return { ...s, changeBps: changeBpsOf(s.count, s.previous), passBps: before && s.count !== null ? bpsOf(s.count, before) : null };
  });
}

/** El referente de la visita se guarda sin dominio (`VisitReferrer`): esos asistentes también son «IA». */
const AI_REFERRERS = ['chatgpt', 'perplexity', 'gemini'];

/** Origen de un PEDIDO (la BD no trae canal de GA4): los mismos cinco grupos del panel. */
export function originOfOrder(source: string, medium: string): DashOrigin {
  if (medium.toLowerCase() !== 'paid' && AI_REFERRERS.includes(source.toLowerCase())) return 'ai';
  return originOfGroup(a4Group(source, medium, /(^|\.)google(\.|$)/i.test(source) ? 'Organic Search' : ''));
}
