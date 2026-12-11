/**
 * headline.service.ts — 💰 §REPORTES-A (API_CONTRACT_REPORTES_A §2 y §7): `GET /admin/reports/headline`. Junta las MISMAS lecturas que
 * pinta cada pantalla (`pnl`, `reports/sales`, `picking-list/summary`, `inventory-value`, `aging`, `buylist/profit`, `r1`), las normaliza
 * y se las da a `buildHeadline` (puro). El servidor decide qué ve cada rol: el operador nunca recibe un `*Cents` ni el dinero de otra área.
 */
import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { BusinessException } from '../../../common/business.exception';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { MarketingAnalyticsService } from '../../marketing/marketing-analytics.service';
import type { ExactPrivacy } from '../../marketing/small-cells';
import { resolvePanelPeriod } from '../../marketing/marketing-period';
import { SalesAnalyticsService } from '../../sales-analytics/sales-analytics.service';
import { type PeriodKind } from '../../sales-analytics/sales-period';
import { ShipmentPrepService } from '../../shipments/shipment-prep.service';
import { AdminService } from '../admin.service';
import { deltaOf } from '../pnl-core';
import { PNL_LINES } from '../pnl-allocation';
import { PnlColumn } from '../pnl-lines';
import { ReportsFinanceService } from '../reports-finance.service';
import {
  buildHeadline,
  HEADLINE_AREAS,
  type ComprasHeadlineIn,
  type DeltaIn,
  type HeadlineArea,
  type HeadlineOut,
  type LineIn,
  type MarketingHeadlineIn,
  type OpsIn,
  type PeriodIn,
  type PnlHeadlineIn,
  type VentasHeadlineIn,
} from './headline';
import { readRequiredPeriod } from './period';
import { prorateRange } from './proration';
import { ReportSettingsService } from './report-settings.service';
import { ReportsAService } from './reports-a.service';

export { HEADLINE_AREAS };
const DAY_MS = 86_400_000;
const dl = (value: number, previous: number | null | undefined): DeltaIn => {
  if (previous === null || previous === undefined) return { value, previous: null, deltaBps: null };
  return { value, previous, deltaBps: deltaOf(value, previous).deltaBps };
};
const noDelta = (value: number): DeltaIn => ({ value, previous: null, deltaBps: null });

type Actor = { id: string; role: Role };

@Injectable()
export class HeadlineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: ReportSettingsService,
    private readonly finance: ReportsFinanceService,
    private readonly sales: SalesAnalyticsService,
    private readonly reportsA: ReportsAService,
    private readonly admin: AdminService,
    private readonly marketing: MarketingAnalyticsService,
    private readonly prep: ShipmentPrepService,
  ) {}

  private async denyOperator(actor: Actor): Promise<never> {
    try {
      await this.audit.log({ actorUserId: actor.id, actorRole: actor.role, action: 'user.admin_action_denied', entityType: 'Report', after: { attempted: 'finance_report' } });
    } catch {
      /* el rechazo no depende de la bitácora */
    }
    throw BusinessException.forbidden('FORBIDDEN', 'Insufficient role for this action');
  }

  async headline(
    actor: Actor,
    q: { area: HeadlineArea; from?: unknown; to?: unknown; kind?: PeriodKind; week?: unknown; weekStart?: unknown; month?: unknown },
    now: Date = new Date(),
  ) {
    const isOwner = actor.role === Role.super_admin;
    const area = q.area;
    // Rol (§2 «Rol» y §7): el operador solo ve conteos de operación e inventario; la Junta es 200 vacío; el resto 403 con fila.
    if (!isOwner && (area === 'finanzas' || area === 'ventas' || area === 'compras')) await this.denyOperator(actor);
    if (!isOwner && area === 'junta') {
      return { period: null, previousPeriod: null, basis: 'none' as const, dataSince: null, area, headline: null, supporting: [], figures: {}, goal: null };
    }
    const { settings } = await this.settings.effective();
    const hs = { attentionBps: settings.attentionBps, marginDropBps: settings.marginDropBps, minMarginBps: settings.minMarginBps, idleDays: settings.idleDays };

    if (area === 'operacion') {
      const s = await this.prep.summary(actor.role, now);
      const oldestDays = s.oldestOpenCaseAt && s.toReplaceOverdue > 0 ? Math.max(0, Math.floor((now.getTime() - new Date(s.oldestOpenCaseAt).getTime()) / DAY_MS)) : null;
      const out = buildHeadline('operacion', { toReplaceOverdue: s.toReplaceOverdue, ship: s.ship, vault: s.vault, stuckRefunds: s.stuckRefunds, oldestOverdueDays: oldestDays }, hs);
      return this.wrap(area, null, null, 'none', null, out);
    }
    if (area === 'inventario') {
      const [val, custody, aging] = await Promise.all([this.admin.inventoryValue(), this.admin.custodyValue(), this.reportsA.aging(Role.super_admin, now)]);
      const inp = {
        atReferenceCents: val.atReferenceCents,
        atCostCents: val.atCostCents,
        pendingPriceCount: val.pendingPriceCount,
        potentialCents: val.potentialCents,
        custodyCents: custody.totalCustodyValueCents,
        idle: { days: aging.idle.days, pieces: aging.idle.pieces, costCents: aging.idle.costCents, shareBps: aging.idle.shareBps },
      };
      let out = buildHeadline('inventario', inp, hs);
      if (!isOwner) {
        // Operador: solo «Por reponer» (contrato §2.1: `restock`). `toRestockCount` = casos «Por reponer» abiertos (`prep.summary().toReplace`), entero ≥ 0.
        const toRestockCount = (await this.prep.summary(actor.role, now)).toReplace;
        out = {
          headline: { ruleId: 'restock', vars: { toRestockCount } },
          supporting: [],
          figures: { toRestockCount: { valueKind: 'count', label: 'snapshot' } },
          goal: null,
        };
      }
      return this.wrap(area, null, null, 'none', null, out);
    }
    if (area === 'marketing') return this.marketingHeadline(actor, q, hs, now);

    // Áreas con periodo (super_admin): junta, finanzas, ventas, compras.
    const per = readRequiredPeriod(q.from, q.to);
    const pnl = await this.finance.report({ from: per.from, to: per.to, kind: q.kind });
    const period: PeriodIn | null = pnl.period && pnl.previousPeriod && pnl.comparison
      ? { basis: pnl.comparison.basis, dataSince: pnl.comparison.dataSince, kind: pnl.period.kind, clamped: pnl.previousPeriod.clamped, toDate: pnl.period.toDate }
      : null;

    if (area === 'compras') {
      const profit = await this.reportsA.profit({ from: per.from, to: per.to, kind: q.kind });
      const t = profit.totals;
      const p = profit.previousTotals;
      const inp: ComprasHeadlineIn = {
        period,
        paid: dl(t.paidCents, p ? p.paidCents : null),
        profit: dl(t.profitCents, p ? p.profitCents : null),
        recoveredBps: t.recoveredBps !== null && p && p.recoveredBps !== null ? dl(t.recoveredBps, p.recoveredBps) : noDelta(t.recoveredBps ?? 0),
        retainedFee: dl(t.retainedFeeCents, p ? p.retainedFeeCents : null),
        guideMarginCents: pnl.memo.buylist.retainedFeeCents - pnl.memo.buylist.guideCostCents,
      };
      return this.wrap(area, pnl.period, pnl.previousPeriod, period?.basis ?? 'none', period?.dataSince ?? null, buildHeadline('compras', inp, hs));
    }

    const summary = await this.prep.summary(actor.role, now);
    const ops: OpsIn = { toReplaceOverdue: summary.toReplaceOverdue, stuckRefunds: summary.stuckRefunds, oldestOverdueDays: null };
    const cmp = pnl.comparison;
    const tot = pnl.total as PnlColumn;
    const prevTot = (pnl.previous?.total ?? null) as PnlColumn | null;
    const d = (key: 'netSalesCents' | 'grossProfitCents' | 'resultCents'): DeltaIn => (cmp ? dl(cmp.total[key].cents, cmp.total[key].previousCents) : noDelta(tot[key] ?? 0));
    const lines: LineIn[] = PNL_LINES.map((line) => {
      const c = pnl.own[line] as PnlColumn;
      const pc = pnl.previous ? (pnl.previous.own[line] as PnlColumn) : null;
      return {
        line,
        netSalesCents: c.netSalesCents,
        contributionCents: c.contributionCents,
        marginBps: c.marginBps,
        contributionDeltaCents: pc && period && period.basis !== 'none' ? c.contributionCents - pc.contributionCents : null,
      };
    });
    const goal = settings.monthlyGoalCents !== null ? { monthlyCents: settings.monthlyGoalCents, targetCents: prorateRange(per.from, per.to, () => settings.monthlyGoalCents as number) } : null;
    const base: PnlHeadlineIn = {
      period,
      netSales: d('netSalesCents'),
      grossProfit: d('grossProfitCents'),
      result: d('resultCents'),
      resultAfterFixed: pnl.fixedCosts.configured > 0,
      marginBps: tot.marginBps,
      previousMarginBps: prevTot ? prevTot.marginBps : null,
      lines,
      ops,
      goal,
    };
    let out: HeadlineOut;
    if (area === 'ventas') {
      const sr = await this.sales.report({ preset: 'custom', from: per.from, to: per.to, kind: q.kind }, now);
      const ct = sr.totals;
      const pt = sr.previousTotals;
      const none = sr.comparison.basis === 'none';
      const v: VentasHeadlineIn = {
        ...base,
        netSales: dl(ct.netSalesCents, none ? null : pt.netSalesCents),
        orders: dl(ct.orders, none ? null : pt.orders),
        avgTicket: ct.avgTicketCents === null ? noDelta(0) : dl(ct.avgTicketCents, none || pt.avgTicketCents === null ? null : pt.avgTicketCents),
        refunds: dl(ct.refunds.amountCents, none ? null : pt.refunds.amountCents),
      };
      out = buildHeadline('ventas', v, hs);
    } else {
      out = buildHeadline(area, base, hs);
    }
    return this.wrap(area, pnl.period, pnl.previousPeriod, period?.basis ?? 'none', period?.dataSince ?? null, out);
  }

  private wrap(area: HeadlineArea, period: unknown, previousPeriod: unknown, basis: 'complete' | 'partial' | 'none', dataSince: string | null, out: HeadlineOut) {
    return { period, previousPeriod, basis, dataSince, area, headline: out.headline, supporting: out.supporting, figures: out.figures, goal: out.goal };
  }

  // ─────────────────────────────── Marketing (rol del panel) ───────────────────────────────

  private async marketingHeadline(
    actor: Actor,
    q: { week?: unknown; weekStart?: unknown; month?: unknown; from?: unknown; to?: unknown; kind?: unknown },
    hs: { attentionBps: number; marginDropBps: number; minMarginBps: number | null; idleDays: number },
    now: Date,
  ) {
    // Autoriza ANTES de validar parámetros (sin permiso ⇒ 403 aunque mande `from`).
    // Mismo permiso que `GET /admin/marketing/panel`: el dueño lo tiene implícito; el operador solo con fila `marketing_read`.
    if (actor.role !== Role.super_admin) {
      const granted = await this.prisma.userPermission.findUnique({ where: { userId_permission: { userId: actor.id, permission: 'marketing_read' } }, select: { id: true } });
      if (!granted) throw BusinessException.forbidden('FORBIDDEN', 'Missing required permission for this action');
    }
    // §2: marketing NO acepta `from/to/kind` (usa weekStart|week|month).
    if (q.from !== undefined || q.to !== undefined || q.kind !== undefined) throw BusinessException.badRequest('VALIDATION_ERROR', 'marketing does not accept from/to/kind');
    const mp = resolvePanelPeriod({ week: q.week, weekStart: q.weekStart, month: q.month }, now);
    const payload = await this.marketing.screen('r', mp, now, actor.role === Role.super_admin ? ('exact' as ExactPrivacy) : 'small_cells');
    const r1 = payload.tables.find((t) => t.id === 'r1');
    const row = (label: string) => r1?.rows.find((r) => typeof r.cifra === 'string' && (r.cifra as string).replace(/^· /, '').startsWith(label));
    const cell = (label: string): DeltaIn => {
      const r = row(label);
      const a = r ? r.actual : null;
      const b = r ? r.anterior : null;
      const ok = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
      if (!ok(a)) return noDelta(0);
      return ok(b) ? dl(a, b) : noDelta(a);
    };
    const visitors = cell('Visitantes reales');
    const measured = typeof row('Visitantes reales')?.actual === 'number' && Number.isFinite(row('Visitantes reales')?.actual);
    const num = (label: string): number | null => {
      const a = row(label)?.actual;
      return typeof a === 'number' ? a : null;
    };
    const hasPrev = visitors.previous !== null;
    const period: PeriodIn = { basis: hasPrev && measured ? 'complete' : 'none', dataSince: null, kind: mp.kind, clamped: false, toDate: false };
    const inp: MarketingHeadlineIn = {
      period,
      measured,
      visitors,
      igSessions: cell('Sesiones desde Instagram'),
      carts: cell('Agregados al carrito'),
      orders: cell('Pedidos pagados'),
      funnel: [
        { step: 'view_item', value: num('Fichas vistas') },
        { step: 'add_to_cart', value: num('Agregados al carrito') },
        { step: 'begin_checkout', value: num('Inicios de pago') },
        { step: 'orders', value: num('Pedidos pagados') },
      ],
    };
    const out = buildHeadline('marketing', inp, hs);
    if (!measured) return this.wrap('marketing', { from: mp.from, to: mp.to, kind: mp.kind, label: mp.label, timezone: 'America/Mexico_City' }, { from: mp.prev.from, to: mp.prev.to, clamped: false }, 'none', null, { ...out, figures: { visitors: null, igSessions: null, carts: null, orders: null } as unknown as typeof out.figures });
    return this.wrap('marketing', { from: mp.from, to: mp.to, kind: mp.kind, label: mp.label, timezone: 'America/Mexico_City' }, { from: mp.prev.from, to: mp.prev.to, clamped: false }, period.basis, null, out);
  }
}
