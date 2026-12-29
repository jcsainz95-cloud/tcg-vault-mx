'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { QueryState } from '@/components/ui/QueryState';
import { createCsEvent, duplicateCsEvent, getCsJakomiCollab, getCsSettings, listCsEvents, putCsJakomiCollab, putCsSettings, type CsEventListItem } from '@/lib/api/card-show-events';
import { asApiError } from '@/lib/api-client';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import { MostradorModeCard } from '../MostradorModeCard';
import { PassSeasonPanel } from './PassSeasonPanel';
import { Eyebrow, H3, StageTag, Td, Th, shortDate } from './shared';

export function EventsTab({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useTranslations('admin.csx.events');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const [flash, setFlash] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const q = useQuery({ queryKey: ['cs-events'], queryFn: listCsEvents, retry: false });
  const events = q.data ?? [];
  const latest = events.find((e) => !e.isLegacy);

  const create = useMutation({
    mutationFn: (n: string) => createCsEvent({ name: n, shortName: n }),
    onSuccess: (ev) => { setFlash(t('created', { name: ev.name })); setAdding(false); setName(''); void qc.invalidateQueries({ queryKey: ['cs-events'] }); },
  });
  const dup = useMutation({
    mutationFn: (id: string) => duplicateCsEvent(id),
    onSuccess: (ev) => { setFlash(t('duplicated', { name: ev.name })); void qc.invalidateQueries({ queryKey: ['cs-events'] }); },
  });

  const dates = (e: CsEventListItem) => (e.firstDate ? (e.lastDate && e.lastDate !== e.firstDate ? `${shortDate(e.firstDate, locale)} – ${shortDate(e.lastDate, locale)}` : shortDate(e.firstDate, locale)) : t('noDates'));

  return (
    <div className="flex flex-col gap-6">
      <MostradorModeCard />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl text-text">{t('title')}</h2>
          <p className="mt-1 text-sm text-muted">{t('lede')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {latest && <Button variant="secondary" size="sm" loading={dup.isPending} onClick={() => dup.mutate(latest.id)}>{t('duplicate', { name: latest.shortName || latest.name })}</Button>}
          <Button variant="secondary" size="sm" onClick={() => setAdding((v) => !v)}>{t('newEvent')}</Button>
        </div>
      </div>
      {adding && (
        <form className="flex flex-wrap items-end gap-3 border border-border bg-surface-2 p-4" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(name.trim()); }}>
          <div className="min-w-[16rem] flex-1"><Input label={t('newName')} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <Button type="submit" size="sm" loading={create.isPending}>{t('create')}</Button>
        </form>
      )}
      {flash && <Banner variant="success" role="status">{flash}</Banner>}
      {(create.isError || dup.isError) && <Banner variant="danger" role="alert">{asApiError(create.error ?? dup.error)?.message}</Banner>}

      <H3 first>{t('all')}</H3>
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()} loading={<p className="text-sm text-muted" aria-busy="true">…</p>}>
        {events.length === 0 ? (
          <EmptyState title={t('empty')} body={t('emptyBody')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm" data-testid="cs-events-table">
              <thead><tr className="border-b border-border"><Th>{t('colEvent')}</Th><Th>{t('colDates')}</Th><Th>{t('colStage')}</Th><Th /></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className="border-b border-border">
                    <Td>
                      <b className="font-medium">{e.name}</b>
                      {e.kpis && (
                        <span className="mt-1 block text-xs text-muted tabular">
                          {t('kpiEntries')}: {e.kpis.ticketsSold} · {t('kpiTables')}: {e.kpis.tables} · {t('kpiTournaments')}: {e.kpis.tournaments}
                        </span>
                      )}
                    </Td>
                    <Td>{dates(e)}</Td>
                    <Td><StageTag stage={e.stage} /></Td>
                    <Td><button type="button" className="min-h-[44px] underline underline-offset-2 hover:text-accent" aria-label={`${t('open')} ${e.name}`} onClick={() => onOpen(e.id)}>{t('open')}</button></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </QueryState>
      <p className="text-sm text-muted">{t('note')}</p>
      <PassSeasonPanel />
      <WhatsAppSetting />
      <JakomiSetting />
    </div>
  );
}

/** Ajuste `card_show.contact`: `^52\d{10}$` o vacío (⇒ ninguna pantalla pinta WhatsApp). */
export function WhatsAppSetting() {
  const t = useTranslations('admin.csx.wa');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['cs-settings'], queryFn: getCsSettings, retry: false });
  const [v, setV] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const value = v ?? q.data?.whatsapp ?? '';
  const invalid = value !== '' && !/^52\d{10}$/.test(value);
  const save = useMutation({
    mutationFn: (n: string | null) => putCsSettings({ whatsapp: n }),
    onSuccess: (r) => { setSaved(true); setV(null); qc.setQueryData(['cs-settings'], r); },
  });
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-6" aria-labelledby="cs-wa">
      <Eyebrow><span id="cs-wa">{t('title')}</span></Eyebrow>
      <p className="text-sm text-muted">{t('lede')}</p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => { e.preventDefault(); if (!invalid) { setSaved(false); save.mutate(value === '' ? null : value); } }}
      >
        <div className="w-64"><Input label={t('label')} inputMode="numeric" value={value} error={invalid ? t('invalid') : undefined} onChange={(e) => { setSaved(false); setV(e.target.value.replace(/\s/g, '')); }} /></div>
        <Button type="submit" variant="secondary" size="sm" loading={save.isPending} disabled={invalid}>{t('save')}</Button>
        {value !== '' && <Button type="button" variant="secondary" size="sm" onClick={() => { setSaved(false); save.mutate(null); }}>{t('clear')}</Button>}
        <span role="status" className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{saved ? t('saved') : ''}</span>
      </form>
    </section>
  );
}

/** CSR-15: interruptor `cardShowJakomiCollab` (default encendido). Apagado ⇒ la página pública solo dice «TCG HUNT». */
export function JakomiSetting() {
  const t = useTranslations('admin.csx.jk');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['cs-jakomi'], queryFn: getCsJakomiCollab, retry: false });
  const [saved, setSaved] = useState(false);
  const on = q.data !== false;
  const save = useMutation({
    mutationFn: (v: boolean) => putCsJakomiCollab(v),
    onSuccess: (r) => { setSaved(true); qc.setQueryData(['cs-jakomi'], r); },
  });
  const failed = q.isError || save.isError;
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-6" aria-labelledby="cs-jk">
      <Eyebrow><span id="cs-jk">{t('title')}</span></Eyebrow>
      <p className="max-w-[60ch] text-sm text-muted">{t('lede')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-busy={q.isLoading || save.isPending}
          aria-label={t('label')}
          disabled={q.isLoading || save.isPending || q.isError}
          onClick={() => { setSaved(false); save.mutate(!on); }}
          className={`min-h-[44px] min-w-[120px] border px-4 font-mono text-[11px] uppercase tracking-[0.06em] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${on ? 'border-text bg-text text-primary-fg' : 'border-border-strong text-text'}`}
        >
          {q.isError ? '—' : on ? t('on') : t('off')}
        </button>
        <span className="text-sm">{t('label')}</span>
        <span role="status" className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{saved ? t('saved') : ''}</span>
      </div>
      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-danger">
          <span>{t('error')}</span>
          <button type="button" onClick={() => { if (q.isError) void q.refetch(); else if (save.variables !== undefined) save.mutate(save.variables); else save.reset(); }} className="min-h-[44px] border border-border-strong px-3 font-mono text-[11px] uppercase tracking-[0.06em] text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">{t('retry')}</button>
        </div>
      )}
    </section>
  );
}
