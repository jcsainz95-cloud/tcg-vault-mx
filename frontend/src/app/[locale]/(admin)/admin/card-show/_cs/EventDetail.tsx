'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { QueryState } from '@/components/ui/QueryState';
import { getCsEvent, getCsSummary, type CsResult } from '@/lib/api/card-show-events';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import { Checklist } from './Checklist';
import { EventEditor } from './EventEditor';
import { PageBuilder } from './PageBuilder';
import { SalesTab } from './SalesTab';
import { AttendeesTab } from './AttendeesTab';
import { Eyebrow, H3, StageTag, TabBar, Td, Th } from './shared';

type Sub = 'summary' | 'edit' | 'page' | 'sales' | 'attendees';

/** Dentro de un evento: «Resumen · Editar · Página pública · Ventas · Asistentes». Los eventos anteriores solo tienen las dos primeras. */
export function EventDetail({ eventId, onBack, onSeeContacts }: { eventId: string; onBack: () => void; onSeeContacts: () => void }) {
  const t = useTranslations('admin.csx.ev');
  const [sub, setSub] = useState<Sub>('summary');
  const ev = useQuery({ queryKey: ['cs-event', eventId], queryFn: () => getCsEvent(eventId), retry: false });
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="min-h-[44px] font-mono text-[11px] uppercase tracking-[0.06em] text-text underline underline-offset-4 hover:text-accent">
          {t('back')}
        </button>
        {ev.data && <StageTag stage={ev.data.stage} />}
      </div>
      {ev.data && <h2 className="font-serif text-2xl text-text">{ev.data.name}</h2>}
      <TabBar
        label={t('tabsLabel')}
        items={(ev.data?.isLegacy
          ? [['summary', t('summary')], ['edit', t('edit')]]
          : [['summary', t('summary')], ['edit', t('edit')], ['page', t('page')], ['sales', t('sales')], ['attendees', t('attendees')]]) as readonly (readonly [Sub, string])[]}
        active={sub}
        onSelect={setSub}
      />
      {sub === 'summary' && <Summary eventId={eventId} legacy={ev.data?.isLegacy ?? false} onEdit={() => setSub('edit')} onSeeContacts={onSeeContacts} />}
      {sub === 'edit' && <EventEditor eventId={eventId} />}
      {sub === 'page' && !ev.data?.isLegacy && <PageBuilder eventId={eventId} />}
      {sub === 'sales' && !ev.data?.isLegacy && <SalesTab eventId={eventId} />}
      {sub === 'attendees' && ev.data && !ev.data.isLegacy && <AttendeesTab eventId={eventId} days={ev.data.days} />}
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="flex flex-col gap-1 border-t border-border-strong pt-3">
      <Eyebrow>{label}</Eyebrow>
      <span className="font-serif text-3xl text-text tabular">{value}</span>
      <span className="text-sm text-muted">{sub}</span>
    </div>
  );
}

function Summary({ eventId, legacy, onEdit, onSeeContacts }: { eventId: string; legacy: boolean; onEdit: () => void; onSeeContacts: () => void }) {
  const t = useTranslations('admin.csx.ev');
  const locale = useLocale() as AppLocale;
  const q = useQuery({ queryKey: ['cs-summary', eventId], queryFn: () => getCsSummary(eventId), retry: false });
  const money = (c: number) => formatMoneyCents(c, locale);
  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()} loading={<p className="text-sm text-muted" aria-busy="true">…</p>}>
      {q.data && (() => {
        const s = q.data;
        const r = s.result;
        return (
          <div className="flex flex-col gap-6">
            {legacy && <Banner variant="info">{t('legacy')}</Banner>}
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
              <Kpi label={t('kpiEntries')} value={String(s.kpis.entriesSold ?? 0)} sub={t('kpiEntriesSub', { n: s.kpis.tournamentEntries ?? 0 })} />
              <Kpi label={t('kpiTables')} value={`${s.kpis.tablesPaid ?? 0} / ${s.kpis.tablesTotal ?? 0}`} sub={t('kpiTablesSub', { paid: s.kpis.tablesPaid ?? 0, total: s.kpis.tablesTotal ?? 0 })} />
              <Kpi label={t('kpiResult')} value={money(r.resultCents)} sub={r.keepPer100 == null ? t('kpiNoKeep') : t('kpiKeep', { n: r.keepPer100 })} />
            </div>
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div className="min-w-0">
                <H3 first>{t('resultTitle')}</H3>
                <ResultTable r={r} money={money} />
                {r.plannedUnpaidCents > 0 && <p className="mt-3 text-sm text-muted">{t('plannedUnpaid', { amount: money(r.plannedUnpaidCents) })}</p>}
              </div>
              <div className="flex flex-col gap-4 self-start border border-border bg-surface-2 p-4">
                <Checklist items={s.checklist} />
                {s.followUpsDue > 0 && (
                  <p className="text-sm">
                    {t('followUps', { n: s.followUpsDue })}{' '}
                    <button type="button" className="underline underline-offset-2 hover:text-accent" onClick={onSeeContacts}>{t('seeContacts')}</button>
                  </p>
                )}
                {!legacy && <button type="button" className="self-start text-sm underline underline-offset-2 hover:text-accent" onClick={onEdit}>{t('editLink')}</button>}
              </div>
            </div>
          </div>
        );
      })()}
    </QueryState>
  );
}

/** Todo viene de `summary.result` (servidor): aquí no se suma ni se multiplica nada. */
function ResultTable({ r, money }: { r: CsResult; money: (c: number) => string }) {
  const t = useTranslations('admin.csx.ev');
  const rows: [string, number, boolean?][] = [
    [t('row.ticketsCard'), r.ticketsCardCents],
    [t('row.ticketsCash'), r.ticketsCashCents],
    [t('row.tables'), r.tablesCents],
    [t('row.sponsorships'), r.sponsorshipsCents],
    ...(r.shortfallCents ? ([[t('row.shortfall'), -r.shortfallCents]] as [string, number][]) : []),
    [t('row.income'), r.incomeCents, true],
    [t('row.expenses'), -r.expensesCents],
    [r.cardFeeEstimated ? t('row.cardFeeEst') : t('row.cardFee'), -r.cardFeeCents],
    [t('row.result'), r.resultCents, true],
  ];
  return (
    <table className="w-full border-collapse text-left text-sm">
      <thead className="sr-only"><tr><Th>{t('resultTitle')}</Th><Th right>MXN</Th></tr></thead>
      <tbody>
        {rows.map(([label, cents, strong]) => (
          <tr key={label} className={strong ? 'border-y border-border-strong font-medium' : 'border-b border-border'}>
            <Td>{label}</Td>
            <Td right>{money(cents)}</Td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
