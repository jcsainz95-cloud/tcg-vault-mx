'use client';

import { useEffect } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { DownloadCloud } from 'lucide-react';
import { exportFinanceCsv, getCustodyValue, getInventoryAging, getInventoryValue, getWishlistDemand } from '@/lib/api';
import { downloadTextFile } from '@/lib/download';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { usePickingSummary } from '@/hooks/usePickingSummary';
import { useRole } from '@/lib/role';
import { Link } from '@/i18n/navigation';
import type { AppLocale } from '@/i18n/routing';
import { formatCount, formatMoneyCents } from '@/lib/format';
import { pctText } from '@/lib/reports/format';
import { QueryState } from '@/components/ui/QueryState';
import { FigureGrid, KeyFigure } from '@/components/reports/KeyFigure';
import { QuestionSection, TableFold } from '@/components/reports/QuestionSection';
import { ReportHeadline } from '@/components/reports/ReportHeadline';
import { SeriesTable } from '@/components/reports/SeriesTable';
import { useReportHeadlineRange, useReportSettings } from '@/components/reports/hooks';
import { HBars } from '@/components/reports/charts/Bars';
import { Columns } from '@/components/reports/charts/Columns';
import { BuyListTab, type BuyListUrlState } from '../m9/BuyListTab';
import { todayMx, type ReportPeriod } from '@/lib/reports/period';
import { setCurrentPeriod } from '@/lib/reports/period-store';
import type { AgingBucket } from '@/types/reports-a';

/** Primer día de un cubo de antigüedad (`'91-180'` → 91, `'181+'` → 181): para marcar los cubos que ya pasaron de `idleDays`. */
const bucketStart = (key: string) => Number.parseInt(key, 10);

/**
 * Reportes › Inventario en «Informe de una página» (§REPORTES-A §4; foto de HOY, sin periodo ni variación). Súper-admin: valor a
 * referencia y a costo, ganancia potencial (del servidor), custodia y dinero parado; gráficas: referencia vs costo,
 * antigüedad con el corte `idleDays` de los ajustes, «Qué reponer» a `rankingSize` y merma. Operador: «Por reponer» y piezas
 * por antigüedad, SIN dinero (el servidor manda `null` y la consulta de dinero ni se pide).
 */
export function StockView({ initialBuyList = { dir: 'desc' }, initialPeriod }: { initialBuyList?: BuyListUrlState; initialPeriod?: ReportPeriod }) {
  const t = useTranslations('admin.reports.stock');
  const tk = useTranslations('admin.reports.kit');
  const ts = useTranslations('admin.reports.kit.stock');
  const tm = useTranslations('admin.modules');
  const tp = useTranslations('admin.reports.period');
  const tc = useTranslations('common');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const inv = useQuery({ queryKey: ['finance-inventory-value'], queryFn: getInventoryValue, enabled: isSuperAdmin });
  const custody = useQuery({ queryKey: ['finance-custody-value'], queryFn: getCustodyValue, enabled: isSuperAdmin });
  const aging = useQuery({ queryKey: ['inventory-aging'], queryFn: getInventoryAging });
  const demand = useQuery({ queryKey: ['wishlist-demand', 'stock-head'], queryFn: () => getWishlistDemand({ dir: 'desc' }), enabled: isSuperAdmin });
  const headline = useReportHeadlineRange('inventario', {}, isSuperAdmin);
  const settings = useReportSettings();
  const picking = usePickingSummary();
  // El inventario es la foto de hoy (no depende del periodo): conserva el periodo vigente del menú, nunca lo cambia ni lo pierde.
  useEffect(() => {
    if (initialPeriod) setCurrentPeriod(initialPeriod); // sin periodo en la URL NO se pisa el vigente
  }, [initialPeriod]);
  const exportCsv = useMutation({
    mutationFn: async () => {
      const csv = await exportFinanceCsv({ report: 'inventory', source: 'finance' });
      downloadTextFile(`tcgvault_inventory_${todayMx()}.csv`, csv);
    },
  });
  const link = 'text-accent underline-offset-2 hover:underline focus-visible:shadow-focus focus-visible:outline-none';
  const f = headline.data?.figures ?? {};
  const a = aging.data;
  const iv = inv.data;
  const rankN = settings.data?.settings.rankingSize;
  const wanted = demand.data?.rows ?? [];
  const shownWanted = rankN ? wanted.slice(0, rankN) : wanted;
  const bucketRows = (bs: AgingBucket[]) => bs.map((b) => [b.key, formatCount(b.pieces, locale), b.costCents != null ? formatMoneyCents(b.costCents, locale) : '—', b.listCents != null ? formatMoneyCents(b.listCents, locale) : '—']);

  const agingChart = a && (
    <Columns
      ariaLabel={ts('aging.aria', { total: formatCount(a.total.pieces, locale), idle: formatCount(a.idle.pieces, locale), days: a.idleDays })}
      groups={a.buckets.map((b) => ({
        id: b.key,
        label: ts('aging.bucket', { key: b.key }),
        values: [isSuperAdmin ? (b.costCents ?? 0) : b.pieces],
        texts: [isSuperAdmin ? formatMoneyCents(b.costCents ?? 0, locale).replace(/\.00$/, '') : formatCount(b.pieces, locale)],
        tone: bucketStart(b.key) > a.idleDays ? 'attention' : 'ink',
      }))}
    />
  );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-[34px] leading-tight">{tm('reportsStock')}</h1>
        <p className="max-w-2xl text-sm text-muted">{t('intro')}</p>
        <p className="text-sm text-muted" data-testid="stock-snapshot">
          <span className="font-mono text-xs uppercase tracking-label">{tp('mexicoTime')}</span> · {t('snapshot')}
        </p>
      </div>

      {isSuperAdmin ? (
        <>
          <ReportHeadline data={headline.data} />
          <QueryState isLoading={inv.isLoading || custody.isLoading} isError={inv.isError || custody.isError} error={inv.error ?? custody.error} onRetry={() => { void inv.refetch(); void custody.refetch(); }}>
            {iv && (
              <FigureGrid cols={5}>
                <KeyFigure id="atReference" label={t('reference')} value={formatMoneyCents(iv.atReferenceCents, locale)} tag={f.atReferenceCents?.label ?? 'snapshot'} />
                <KeyFigure id="atCost" label={t('atCost')} value={formatMoneyCents(iv.atCostCents, locale)} tag={f.atCostCents?.label ?? 'snapshot'} />
                <KeyFigure id="pendingPrice" label={ts('pendingPrice')} value={formatCount(iv.pendingPriceCount, locale)} tag={f.pendingPriceCount?.label ?? 'snapshot'} note={t('pendingPrice', { count: iv.pendingPriceCount })} />
                {iv.potentialCents != null && <KeyFigure id="potential" label={ts('potential')} value={formatMoneyCents(iv.potentialCents, locale)} tag={f.potentialCents?.label ?? 'snapshot'} />}
                {custody.data && <KeyFigure id="custody" label={t('custody')} value={formatMoneyCents(custody.data.totalCustodyValueCents, locale)} tag={f.custodyCents?.label ?? 'snapshot'} note={t('custodyNote')} />}
              </FigureGrid>
            )}
          </QueryState>
          <div className="flex flex-col gap-2">
            <div>
              <Button variant="secondary" size="sm" loading={exportCsv.isPending} onClick={() => exportCsv.mutate()}>
                <DownloadCloud size={16} /> {t('export')}
              </Button>
            </div>
            {exportCsv.isError && <Banner variant="danger" role="alert">{tc('errorGeneric')}</Banner>}
          </div>

          <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-2">
            <QuestionSection
              id="value"
              kicker={ts('value.kicker')}
              question={ts('value.q')}
              answer={iv?.potentialCents != null ? ts('value.answer', { amount: formatMoneyCents(iv.potentialCents, locale) }) : undefined}
              queries={[inv]}
              table={iv && <SeriesTable caption={ts('value.q')} head={[tk('concept'), tk('amount')]} rows={[[t('reference'), formatMoneyCents(iv.atReferenceCents, locale)], [t('atCost'), formatMoneyCents(iv.atCostCents, locale)]]} />}
            >
              {iv && <HBars ariaLabel={ts('value.aria', { ref: formatMoneyCents(iv.atReferenceCents, locale), cost: formatMoneyCents(iv.atCostCents, locale) })} rows={[{ id: 'ref', label: t('reference'), value: iv.atReferenceCents, text: formatMoneyCents(iv.atReferenceCents, locale) }, { id: 'cost', label: t('atCost'), value: iv.atCostCents, text: formatMoneyCents(iv.atCostCents, locale), tone: 'muted' }]} />}
            </QuestionSection>

            <QuestionSection
              id="aging"
              kicker={ts('aging.kicker')}
              question={ts('aging.q')}
              answer={a?.idle.costCents != null ? ts('aging.answer', { amount: formatMoneyCents(a.idle.costCents, locale), share: pctText(a.idle.shareBps, locale), days: a.idleDays }) : undefined}
              queries={[aging]}
              caption={a ? ts('aging.legend', { days: a.idleDays, doi: a.daysOfInventory != null ? String(a.daysOfInventory) : '—' }) : undefined}
              table={a && <SeriesTable caption={ts('aging.q')} head={[ts('aging.age'), tk('pieces'), ts('aging.cost'), ts('aging.list')]} rows={bucketRows(a.buckets)} />}
            >
              {agingChart}
            </QuestionSection>

            <QuestionSection
              id="restock"
              kicker={ts('restock.kicker')}
              question={ts('restock.q')}
              answer={shownWanted[0] ? ts('restock.answer', { card: shownWanted[0].cardName, count: shownWanted[0].wantedCount }) : undefined}
              queries={[demand]}
              href="#reponer"
              hrefLabel={ts('restock.seeAll')}
            >
              <HBars ariaLabel={ts('restock.aria')} rows={shownWanted.map((r) => ({ id: `${r.cardId}-${r.finish}`, label: r.cardName, sub: r.setName, value: r.wantedCount, text: ts('restock.wanted', { count: r.wantedCount }) }))} />
            </QuestionSection>

            <QuestionSection
              id="shrink"
              kicker={ts('shrink.kicker')}
              question={ts('shrink.q')}
              answer={a?.shrinkage90d.costCents != null ? ts('shrink.answer', { pieces: a.shrinkage90d.pieces, amount: formatMoneyCents(a.shrinkage90d.costCents, locale) }) : undefined}
              queries={[aging]}
              caption={a && (a.costMissingCount > 0 || a.priceMissingCount > 0) ? ts('shrink.missing', { cost: a.costMissingCount, price: a.priceMissingCount }) : undefined}
            >
              {a && <p className="font-serif text-[28px]" data-testid="shrink-value">{formatMoneyCents(a.shrinkage90d.costCents ?? 0, locale)}</p>}
            </QuestionSection>
          </div>
        </>
      ) : (
        <section aria-labelledby="stock-units" className="flex flex-col gap-4" data-testid="stock-operator">
          <h2 id="stock-units" className="font-serif text-[22px]">{t('units')}</h2>
          <QueryState isLoading={picking.isLoading} isError={picking.isError} error={picking.error} onRetry={() => picking.refetch()}>
            {picking.data && (
              <FigureGrid>
                <KeyFigure id="toReplace" label={t('toReplace')} value={formatCount(picking.data.toReplace, locale)} tag="snapshot" />
              </FigureGrid>
            )}
          </QueryState>
          <QuestionSection id="aging" kicker={ts('aging.kicker')} question={ts('aging.qPieces')} queries={[aging]} table={a && <SeriesTable caption={ts('aging.qPieces')} head={[ts('aging.age'), tk('pieces')]} rows={a.buckets.map((b) => [b.key, formatCount(b.pieces, locale)])} />}>
            {agingChart}
          </QuestionSection>
          <p className="text-sm text-muted">{t('operatorNote')}</p>
        </section>
      )}

      <p className="text-sm text-muted">{t.rich('edit', { link: (c) => <Link href="/admin/m1" className={link}>{c}</Link> })}</p>

      {isSuperAdmin && (
        <section id="reponer" aria-label={t('restock')} className="scroll-mt-6">
          <TableFold id="restock-full" label={ts('restock.fold')}>
            <BuyListTab initial={initialBuyList} />
          </TableFold>
        </section>
      )}
    </div>
  );
}
