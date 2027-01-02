'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { getInventoryDashboard } from '@/lib/api/reports-dashboard';
import { Banner } from '@/components/ui/Banner';
import { useRole } from '@/lib/role';
import { formatCount } from '@/lib/format';
import { StockView } from '@/app/[locale]/(admin)/admin/reportes/StockView';
import type { BuyListUrlState } from '@/app/[locale]/(admin)/admin/m9/BuyListTab';
import { changeFromBps, changeFromDiff, changeFromDiffBps, fmtValue, moneyShort, monthLong, pct } from '@/lib/reports/dashboard/format';
import { monthsTouched, type DashState as UrlState } from '@/lib/reports/dashboard/state';
import type { PeriodNotice } from '@/lib/reports/period';
import type { InventoryDashboardResponse, InventoryMetric } from '@/types/reports-dashboard';
import { DashFrame, useLineName } from '../Frame';
import { useDash, type Dash } from '../useDash';
import { Card, KpiGrid, Ranking, type Kpi } from '../parts';
import { TrendChart } from '../TrendChart';
import { SmallMultiples } from '../SmallMultiples';
import { Matrix } from '../Matrix';
import { LegacyBlock } from '../legacy/LegacyBlock';
import { DashState, GroupSelector, TrendKey, useDashQuery, useMatrixRows, useTitle, useTrendBars, useTrendSub, useTrendTable, valueText, useRowTable } from './common';
import { LeadBlock } from './financeCards';
import { openMonth } from './Summary';

function useKpis() {
  const t = useTranslations('admin.dash');
  const tm = useTranslations('admin.dash.metric');
  const locale = useLocale() as AppLocale;
  return (d: InventoryDashboardResponse): Kpi[] => {
    const none = d.compare.basis === 'none';
    const f = d.figures;
    const out: Kpi[] = [];
    const moneyKpi = (id: InventoryMetric, label: string, m: NonNullable<typeof f.costCents>, polarity: 'neutral' | 'less') =>
      out.push({ id, label, value: fmtValue(m.cents, 'cents', locale), change: none ? null : changeFromBps(m.deltaBps, locale, polarity), before: none || m.previousCents === null ? null : moneyShort(m.previousCents, locale) });
    if (f.costCents) moneyKpi('cost', tm('cost'), f.costCents, 'neutral');
    else out.push({ id: 'pieces', label: tm('inventoryPieces'), value: fmtValue(f.pieces.value, 'count', locale), change: none ? null : changeFromBps(f.pieces.deltaBps, locale, 'neutral'), before: none || f.pieces.previousValue === null ? null : formatCount(f.pieces.previousValue, locale) });
    // §_TABLERO-2 §6: la ganancia es solo de piezas con precio; cuántas quedan fuera lo dice el servidor.
    if (f.costCents) {
      const note = f.pendingPriceCount > 0 ? t('inventory.pendingPrice', { count: f.pendingPriceCount, countText: formatCount(f.pendingPriceCount, locale) }) : t('inventory.todayOnly');
      out.push({ id: 'potential', label: t('inventory.potential'), value: f.potentialProfitCents === null ? '—' : moneyShort(f.potentialProfitCents, locale), change: null, before: null, note });
    }
    const m = f.monthsOfInventory;
    if (m) out.push({ id: 'monthsOfInventory', label: tm('monthsOfInventory'), value: fmtValue(m.value, 'months', locale), change: none ? null : changeFromDiff(m.diff, 'months', locale), before: none || m.previous === null ? null : fmtValue(m.previous, 'months', locale), note: d.fewData ? t('inventory.fewData') : undefined });
    if (f.staleCostCents) moneyKpi('stalePieces', t('inventory.stale', { days: d.idleDays }), f.staleCostCents, 'less');
    else out.push({ id: 'stalePieces', label: t('inventory.stale', { days: d.idleDays }), value: formatCount(f.stalePieces.value ?? 0, locale), change: none ? null : changeFromBps(f.stalePieces.deltaBps, locale, 'less'), before: none || f.stalePieces.previousValue === null ? null : formatCount(f.stalePieces.previousValue, locale) });
    if (!f.costCents) out.push({ id: 'staleBps', label: t('inventory.staleShare'), value: f.staleBps.value === null ? '—' : pct(f.staleBps.value, locale), change: none ? null : changeFromDiffBps(f.staleBps.diffBps, locale, 'less'), before: none || f.staleBps.previous === null ? null : pct(f.staleBps.previous, locale) });
    else if (f.saleValueCents !== null) out.push({ id: 'saleValue', label: t('inventory.saleValue'), value: moneyShort(f.saleValueCents, locale), change: null, before: null, note: t('inventory.todayOnly') });
    return out;
  };
}

const CHARTABLE: InventoryMetric[] = ['cost', 'pieces', 'stalePieces', 'monthsOfInventory'];

function Trend({ dash, data, metric }: { dash: Dash; data: InventoryDashboardResponse; metric: InventoryMetric }) {
  const title = useTitle();
  const bars = useTrendBars();
  const table = useTrendTable();
  const sub = useTrendSub();
  const tm = useTranslations('admin.dash.metric');
  const groupBy = data.period.groupBy;
  const year = data.compare.mode === 'year';
  const rows = bars(data.buckets, metric, groupBy, year, monthsTouched(data.period.from, data.period.to) > 1);
  return (
    <Card id="trend" span={7} title={title(data.titles.chart[metric]) ?? tm(metric)} sub={sub(metric, groupBy, year)} actions={<GroupSelector dash={dash} current={groupBy} />} table={table(rows, metric)}>
      <TrendChart bars={rows} ariaLabel={tm(metric)} onPickMonth={(m) => openMonth(dash, m)} />
      <TrendKey groupBy={groupBy} year={year} inProgress={data.buckets.some((b) => b.inProgress)} />
    </Card>
  );
}

export function InventoryScreen({ initial, notice, buyList }: { initial: UrlState; notice: PeriodNotice | null; buyList?: BuyListUrlState }) {
  const t = useTranslations('admin.dash.inventory');
  const tb = useTranslations('admin.dash');
  const tm = useTranslations('admin.modules');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const dash = useDash(initial, notice);
  const q = useDashQuery(dash, 'inventory', getInventoryDashboard, { line: true });
  const data = q.data;
  const line = useLineName();
  const title = useTitle();
  const rows = useMatrixRows();
  const kpis = useKpis();
  const money = !!data?.figures.costCents;
  // El mes en curso se dibuja con la foto viva: no se anuncia «No disponible» encima de su propia barra.
  const drawn = new Set((data?.buckets ?? []).filter((b) => b.values.pieces !== null).map((b) => b.from.substring(0, 7)));
  const missing = (data?.unavailableMonths ?? []).filter((m) => !drawn.has(m));
  const picked = dash.state.metric && (CHARTABLE as string[]).includes(dash.state.metric) ? (dash.state.metric as InventoryMetric) : money ? 'cost' : 'pieces';
  const metric: InventoryMetric = !money && (picked === 'cost' || picked === 'monthsOfInventory') ? 'pieces' : picked;
  const pick = (id: string) => dash.update({ line: dash.state.line === id ? null : (id as typeof dash.state.line) });
  const months = data ? [...data.byLine].filter((b) => b.monthsOfInventory !== null).sort((a, b) => b.monthsOfInventory! - a.monthsOfInventory!) : [];
  const demand = data?.demand ?? null;

  const table = useRowTable();
  const lineRows = (d: InventoryDashboardResponse) => {
    const none = d.compare.basis === 'none';
    return d.byLine.map((b) => {
      const prev = money ? b.previousCostCents : b.previousPieces;
      const text = (v: number) => (money ? moneyShort(v, locale) : formatCount(v, locale));
      return { id: b.line, name: line(b.line), value: text(money ? (b.costCents ?? 0) : b.pieces), before: none || prev === null ? null : text(prev), change: none ? undefined : changeFromBps(money ? b.costChangeBps : b.piecesChangeBps, locale, 'neutral'), series: money ? b.costSeries : b.pieceSeries };
    });
  };
  return (
    <DashFrame dash={dash} report="inventory" title={tm('reportsStock')} filters={['line', 'set']} compare={data?.compare} setName={data?.filters.setName ?? null}>
      <DashState query={q} hasData={!!data}>
        {data && (
          <>
            <LeadBlock lead={title(data.titles.lead)} sub={data.fewData ? t('fewDataLong') : null} />
            {missing.length > 0 && <Banner variant="warning" role="status">{t('unavailable', { months: missing.map((m) => monthLong(m, locale)).join(', ') })}</Banner>}
            {data.unexplainedPieces > 0 && <p className="dash-footnote">{t('unexplained', { count: data.unexplainedPieces })}</p>}
            {data.costMissingCount > 0 && isSuperAdmin && <p className="dash-footnote">{t('costMissing', { count: data.costMissingCount })}</p>}
            {!data.figures.costCents && data.figures.pendingPriceCount > 0 && (
              <p className="dash-footnote" data-testid="pending-price">{t('pendingPriceAlone', { count: data.figures.pendingPriceCount, countText: formatCount(data.figures.pendingPriceCount, locale) })}</p>
            )}
            <KpiGrid items={kpis(data)} selected={metric} onPick={(id) => (CHARTABLE as string[]).includes(id) && dash.update({ metric: id })} />
            <div className="dash-grid">
              <Trend dash={dash} data={data} metric={metric} />
              {money ? (
                <Card id="months" span={5} title={months[0] ? t('slowest', { line: line(months[0].line), value: fmtValue(months[0].monthsOfInventory, 'months', locale) }) : t('monthsTitle')} sub={t('monthsSub')}>
                  <Ranking selected={dash.state.line} onPick={pick} rows={months.map((b) => ({ id: b.line, name: line(b.line), value: b.monthsOfInventory!, valueText: fmtValue(b.monthsOfInventory, 'months', locale) }))} />
                </Card>
              ) : null}
              <Card id="lines" span={12} title={money ? t('linesTitle') : t('linesTitleUnits')} sub={t('linesSub')} table={table(lineRows(data))}>
                <SmallMultiples
                  inProgress={data.buckets.map((b) => b.inProgress)}
                  selected={dash.state.line}
                  onPick={pick}
                  items={lineRows(data).map((r) => ({ id: r.id, name: r.name, valueText: r.value, change: r.change, series: r.series }))}
                />
              </Card>
              <Card id="aging" title={t('agingTitle')} sub={money ? t('agingSub') : t('agingSubUnits')}>
                <Ranking
                  testid="aging"
                  rows={data.aging.buckets.map((b) => ({
                    id: b.key,
                    name: t(`age.${b.key}`),
                    sub: t('pieces', { count: b.pieces, countText: formatCount(b.pieces, locale) }),
                    value: money ? (b.costCents ?? 0) : b.pieces,
                    valueText: money ? moneyShort(b.costCents ?? 0, locale) : formatCount(b.pieces, locale),
                    attention: b.key === '91-180' || b.key === '181+',
                  }))}
                />
              </Card>
              {demand && (
                <Card id="demand" title={t('demandTitle')} sub={t('demandSub')}>
                  <Ranking
                    stacked
                    rows={demand.map((d) => {
                      const wish = d.signals.find((s) => s.kind === 'wishlist')?.count ?? 0;
                      const search = d.signals.find((s) => s.kind === 'search')?.count ?? 0;
                      return { id: d.key, name: d.cardName, sub: [d.setName, t('searches', { count: search })].filter(Boolean).join(' · '), value: wish, valueText: t('wanted', { count: wish }) };
                    })}
                  />
                </Card>
              )}
              <Card id="matrix" span={12} title={money ? t('matrixTitle') : t('matrixTitleUnits')} sub={t('matrixSub')}>
                <Matrix months={data.matrix.months} rows={rows.lines(data.matrix, data.compare.basis, data.matrixUnit, data.matrixUnit === 'cents' ? 'cost' : 'pieces', dash.state.line, pick)} heat="row" selected={[data.period.from.substring(0, 7), data.period.to.substring(0, 7)]} onMonth={(m) => openMonth(dash, m)} caption={t('matrixTitle')} />
              </Card>
            </div>
            <p className="dash-footnote">{t('accessories', { count: data.accessoryUnits, countText: formatCount(data.accessoryUnits, locale) })}</p>
          </>
        )}
      </DashState>
      <LegacyBlock filtered={!!(dash.state.line || dash.state.setId)} anchors={['reponer']}>
        <StockView initialBuyList={buyList} />
      </LegacyBlock>
    </DashFrame>
  );
}
