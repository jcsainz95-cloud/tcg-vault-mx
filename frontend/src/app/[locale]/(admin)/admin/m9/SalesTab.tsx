'use client';

import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { DownloadCloud } from 'lucide-react';
import { exportSalesCsv, getSalesReport } from '@/lib/api';
import { asApiError } from '@/lib/api-client';
import type { SalesReportDTO, SalesReportParams } from '@/types/contract';
import { cn } from '@/lib/cn';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { PeriodNoticeBanner, isPeriodRejection } from '@/components/domain/PeriodSelector';
import { DEFAULT_PRESET, SALES_MAX_DAYS, periodFor, type PeriodNotice } from '@/lib/reports/period';
import { setCurrentPeriod } from '@/lib/reports/period-store';
import { SalesPeriodLabel, SalesPeriodPicker } from './SalesPeriodPicker';
import { SALES_GRID, SalesSummary } from './SalesSummary';
import { SalesBarChart } from './SalesBarChart';
import { SalesDailyTable } from './SalesDailyTable';
import { SalesTopLists } from './SalesTopLists';
import { SalesMix, SalesWhen } from './SalesP2';
import { SalesReportHead } from './SalesReportHead';
import { TableFold } from '@/components/reports/QuestionSection';
import { toReportParams, todayMx, writeSalesUrl, type SalesUrlState } from './salesParams';

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Lo que exporta el CSV: el periodo y la agrupación QUE SE VEN (UX-AN-14), ⛔ nunca otro. Siempre con las fechas que
 * trajo el DTO (`period.from/to`), también para un preset: mandar `preset` haría que el servidor lo re-resolviera al
 * exportar, y pasada la medianoche de México «Hoy» ya sería otro día que el de la pantalla (QA, gate de 76dd1ee9).
 */
function shownParams(d: SalesReportDTO): SalesReportParams {
  return { preset: 'custom', from: d.period.from, to: d.period.to, groupBy: d.groupBy };
}

/**
 * Pestaña «Ventas» de Reportes (`DESIGN_SYSTEM §AN-UX`, contrato §15, criterios 600–613 y 620–624).
 * ⛔ AN-1: todo número sale TAL CUAL del `SalesReportDTO`; esta vista no suma, no promedia, no resta, no reordena.
 */
export function SalesTab({ initial, initialNotice = null, embedded = false }: { initial: SalesUrlState; initialNotice?: PeriodNotice | null; embedded?: boolean }) {
  const t = useTranslations('admin.m9.sales');
  const tc = useTranslations('common');
  const [state, setState] = useState<SalesUrlState>(initial);
  // §2 «Caídas del selector»: aviso de la URL (lo decide `parsePeriodNotice` en la página); se va al elegir otro periodo.
  const [notice, setNotice] = useState<PeriodNotice | null>(initialNotice);
  const params = toReportParams(state);
  const today = todayMx();

  const query = useQuery({
    queryKey: ['sales-report', params],
    queryFn: () => getSalesReport(params),
    placeholderData: keepPreviousData,
    retry: false,
  });

  // Último informe bueno: si la consulta nueva falla, los datos previos se quedan visibles, atenuados (§AN-UX.10).
  const lastGood = useRef<SalesReportDTO | undefined>(undefined);
  // «Mes a la fecha» sale de `period.toDate` DEL INFORME que se ve (no del atajo recién elegido): nunca va sobre cifras de otro periodo.
  if (query.data && !query.isPlaceholderData) lastGood.current = query.data;
  const shown = query.data ?? lastGood.current;

  // TD-AN-9: el efecto (URL) fuera del updater de `setState`, que React puede llamar dos veces.
  function update(patch: Partial<SalesUrlState>) {
    const next = { ...state, ...patch };
    if ('preset' in patch) setNotice(null);
    setState(next);
    // §REPORTES-TABLERO: plegado bajo el tablero, la URL y el menú son del tablero.
    if (embedded) return;
    writeSalesUrl(next);
    setCurrentPeriod({ preset: next.preset, from: next.from, to: next.to }); // el menú lleva el periodo vigente (I-3b)
  }
  // Al abrir: URL y menú reflejan lo que la pantalla muestra (p. ej. «Todo» desde Finanzas cae a «Este mes» aquí).
  useEffect(() => {
    if (embedded) return;
    writeSalesUrl(initial);
    setCurrentPeriod({ preset: initial.preset, from: initial.from, to: initial.to });
  }, [initial, embedded]);

  const csv = useMutation({
    mutationFn: (p: SalesReportParams) => exportSalesCsv(p),
    onSuccess: ({ blob, filename }, p) => {
      triggerBlobDownload(blob, filename ?? `ventas_${p.from ?? p.preset}_${p.to ?? ''}_${p.groupBy}.csv`);
    },
  });

  const err = query.isError ? asApiError(query.error) : null;
  const forbidden = err?.status === 403;
  // Contrato REPORTES §2 (m-19): un `400`/`422` `VALIDATION_ERROR` con un periodo que no es el defecto ⇒ vuelve a «Este mes» con el
  // aviso `fallback` (ya no el mensaje AN-1.2). Si «Este mes» mismo es rechazado (o el código es otro) queda el mensaje genérico.
  const fallsBack = isPeriodRejection(query.error) && state.preset !== DEFAULT_PRESET;
  const genericInvalid = (err?.status === 400 || err?.status === 422) && !fallsBack;
  useEffect(() => {
    if (!fallsBack) return;
    update(periodFor('month'));
    setNotice('invalid');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando el servidor rechaza el periodo vigente
  }, [fallsBack]);
  const otherError = query.isError && !forbidden && !genericInvalid;
  const updating = query.isFetching && query.isPlaceholderData;

  const csvBlock = shown && (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          variant="secondary"
          size="sm"
          loading={csv.isPending}
          onClick={() => csv.mutate(shownParams(shown))}
          data-testid="sales-csv"
        >
          <DownloadCloud size={16} aria-hidden /> {t('csv.button')}
        </Button>
      </div>
      <p className="text-xs text-muted">{t('csv.help', { unit: shown.groupBy })}</p>
      {csv.isError && (
        <Banner variant="danger" role="alert">
          {t('csv.error')}
        </Banner>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3">
        {!embedded && (
          <>
        <SalesPeriodPicker
          period={state}
          groupBy={state.groupBy}
          onPeriod={(p) => update(p)}
          onGroupBy={(g) => update({ groupBy: g })}
        />
        <PeriodNoticeBanner notice={notice} maxDays={SALES_MAX_DAYS} />
          </>
        )}
        {shown && <SalesPeriodLabel data={shown} plain={embedded} />}
      </div>

      {forbidden && (
        <Banner variant="danger" role="alert">
          {t('state.forbidden')}
        </Banner>
      )}
      {genericInvalid && (
        <Banner variant="danger" role="alert">
          {t('range.invalid')}
        </Banner>
      )}
      {otherError && (
        <Banner
          variant="danger"
          role="alert"
          action={
            <Button size="sm" variant="secondary" onClick={() => query.refetch()}>
              {tc('retry')}
            </Button>
          }
        >
          {t('state.error')}
        </Banner>
      )}

      {!shown && query.isLoading && <SalesSkeleton />}

      {shown && !forbidden && (
        <div
          aria-busy={updating || undefined}
          data-testid="sales-region"
          className={cn('flex flex-col gap-10', (updating || query.isError) && 'opacity-60')}
        >
          {updating && <span className="sr-only">{t('state.updating')}</span>}
          {shown.totals.orders === 0 && shown.totals.refunds.count === 0 && (
            <div data-testid="sales-empty">
              <Banner variant="info">{t('state.empty')}</Banner>
            </div>
          )}
          {!embedded && <SalesReportHead data={shown} />}
          <TableFold id="sales-daily" label={t('fold.daily')}>
            <div className="flex flex-col gap-10">
              <SalesSummary data={shown} plain={embedded} />
              <SalesBarChart
                data={shown}
                metric={state.chart}
                today={today}
                onMetric={(m) => update({ chart: m })}
                onWeek={() => update({ groupBy: 'week' })}
              />
              <SalesDailyTable data={shown} cols={state.cols} today={today} onCols={(c) => update({ cols: c })} csv={csvBlock} />
            </div>
          </TableFold>
          <TableFold id="sales-top" label={t('fold.top')}>
            <SalesTopLists top={shown.top} tab={state.top} onTab={(k) => update({ top: k })} onSort={(s) => update({ topSort: s })} />
          </TableFold>
          <TableFold id="sales-mix" label={t('fold.mix')}>
            <div className="flex flex-col gap-10">
              {shown.bestDays && <SalesWhen bestDays={shown.bestDays} totalOrders={shown.totals.orders} />}
              {shown.mix && <SalesMix mix={shown.mix} totalOrders={shown.totals.orders} totalPieces={shown.totals.pieces} />}
            </div>
          </TableFold>
        </div>
      )}
    </div>
  );
}

function SalesSkeleton() {
  return (
    <div className="flex flex-col gap-10" data-testid="sales-skeleton">
      <div className={SALES_GRID}>
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="px-6 py-7 sm:px-10">
            <Skeleton className="h-16" />
          </div>
        ))}
      </div>
      <Skeleton className="h-[200px] w-full md:h-[240px]" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
      <div className="flex flex-col gap-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    </div>
  );
}
