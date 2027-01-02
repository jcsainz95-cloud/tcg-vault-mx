'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { DownloadCloud } from 'lucide-react';
import { exportFinanceCsv, getCustodyValue, getInventoryAging, getWishlistDemand } from '@/lib/api';
import { downloadTextFile } from '@/lib/download';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { usePickingSummary } from '@/hooks/usePickingSummary';
import { useRole } from '@/lib/role';
import { Link } from '@/i18n/navigation';
import type { AppLocale } from '@/i18n/routing';
import { formatCount, formatMoneyCents } from '@/lib/format';
import { QueryState } from '@/components/ui/QueryState';
import { FigureGrid, KeyFigure } from '@/components/reports/KeyFigure';
import { QuestionSection, TableFold } from '@/components/reports/QuestionSection';
import { SeriesTable } from '@/components/reports/SeriesTable';
import { useReportSettings } from '@/components/reports/hooks';
import { HBars } from '@/components/reports/charts/Bars';
import { BuyListTab, type BuyListUrlState } from '../m9/BuyListTab';
import { todayMx } from '@/lib/reports/period';

/**
 * «Se conserva debajo» del tablero de Inventario (§REPORTES-TABLERO_2 §2): custodia, CSV, «Qué reponer» y merma (foto de
 * HOY). Operador: «Por reponer» en unidades, SIN dinero (el servidor manda `null` y la consulta de dinero ni se pide).
 */
export function StockView({ initialBuyList = { dir: 'desc' } }: { initialBuyList?: BuyListUrlState }) {
  const t = useTranslations('admin.reports.stock');
  const tk = useTranslations('admin.reports.kit');
  const ts = useTranslations('admin.reports.kit.stock');
  const tc = useTranslations('common');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const custody = useQuery({ queryKey: ['finance-custody-value'], queryFn: getCustodyValue, enabled: isSuperAdmin });
  const aging = useQuery({ queryKey: ['inventory-aging'], queryFn: getInventoryAging, enabled: isSuperAdmin });
  const demand = useQuery({ queryKey: ['wishlist-demand', 'stock-head'], queryFn: () => getWishlistDemand({ dir: 'desc' }), enabled: isSuperAdmin });
  const settings = useReportSettings();
  const picking = usePickingSummary();
  const exportCsv = useMutation({
    mutationFn: async () => {
      const csv = await exportFinanceCsv({ report: 'inventory', source: 'finance' });
      downloadTextFile(`tcgvault_inventory_${todayMx()}.csv`, csv);
    },
  });
  const link = 'text-accent underline-offset-2 hover:underline focus-visible:shadow-focus focus-visible:outline-none';
  const a = aging.data;
  const rankN = settings.data?.settings.rankingSize;
  const wanted = demand.data?.rows ?? [];
  const shownWanted = rankN ? wanted.slice(0, rankN) : wanted;
  return (
    <div className="flex flex-col gap-8">
      {isSuperAdmin ? (
        <>
          <QueryState isLoading={custody.isLoading} isError={custody.isError} error={custody.error} onRetry={() => void custody.refetch()}>
            {custody.data && (
              <FigureGrid>
                <KeyFigure id="custody" label={t('custody')} value={formatMoneyCents(custody.data.totalCustodyValueCents, locale)} tag="snapshot" note={t('custodyNote')} />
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
