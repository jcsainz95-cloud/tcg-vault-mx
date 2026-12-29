'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { QueryState } from '@/components/ui/QueryState';
import { asApiError } from '@/lib/api-client';
import type { AppLocale } from '@/i18n/routing';
import { getCsEvent, patchCsEvent, putCsDays, type CsDay, type CsEvent, type CsEventPatch } from '@/lib/api/card-show-events';
import { CheckField, FormGrid, H3, IntField, SaveError, SaveProvider, SavedIndicator, TabBar, TextField, useSaver, isoToLocalInput, localInputToIso, shortDate } from './shared';
import { Input } from '@/components/ui/Input';
import { TournamentsTab } from './TournamentsTab';
import { TablesTab } from './TablesTab';
import { ExpensesTab } from './ExpensesTab';
import { RulesTab } from './RulesTab';
import { SaleStatusLine } from './SaleStatusLine';
import { SaleSwitch } from './SaleSwitch';
import { PreviewLink } from './PreviewLink';
import { eventSaleStatus, proposedSalesWindow } from './sale-status';

export interface EditorApi {
  event: CsEvent;
  patch: (p: CsEventPatch) => Promise<unknown>;
  refresh: () => void;
  readOnly: boolean;
}

type EdTab = 'data' | 'tournaments' | 'tables' | 'expenses' | 'rules';

/** Editor del evento: cinco pestañas con guardado automático («✓ Guardado»). */
export function EventEditor({ eventId, initialTab = 'data' }: { eventId: string; initialTab?: EdTab }) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['cs-event', eventId], queryFn: () => getCsEvent(eventId), retry: false });
  const onFail = useCallback(() => { void qc.invalidateQueries({ queryKey: ['cs-event', eventId] }); }, [qc, eventId]);
  return (
    <SaveProvider onFail={onFail}>
      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error} onRetry={() => query.refetch()} loading={<p className="text-sm text-muted" aria-busy="true">…</p>}>
        {query.data && <EditorBody event={query.data} initialTab={initialTab} />}
      </QueryState>
    </SaveProvider>
  );
}

function EditorBody({ event, initialTab }: { event: CsEvent; initialTab: EdTab }) {
  const t = useTranslations('admin.csx.ed');
  const qc = useQueryClient();
  const { track, state } = useSaver();
  const [tab, setTab] = useState<EdTab>(initialTab);
  const ver = useRef(event.version);
  useEffect(() => { ver.current = event.version; }, [event.version]);

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['cs-event', event.id] });
    void qc.invalidateQueries({ queryKey: ['cs-summary', event.id] });
    void qc.invalidateQueries({ queryKey: ['cs-events'] });
  }, [qc, event.id]);

  const patch = useCallback(
    (p: CsEventPatch) =>
      track(async () => {
        const res = await patchCsEvent(event.id, { ...p, version: ver.current });
        ver.current = res.version;
        qc.setQueryData<CsEvent>(['cs-event', event.id], (old) => (old ? { ...old, ...res } : res));
        void qc.invalidateQueries({ queryKey: ['cs-summary', event.id] });
        void qc.invalidateQueries({ queryKey: ['cs-events'] });
        return res;
      }),
    [track, qc, event.id],
  );

  const locale = useLocale() as AppLocale;
  const tSale = useTranslations('admin.csx.sale.switch');
  const [switching, setSwitching] = useState(false);
  const setSales = async (onlineSalesEnabled: boolean) => {
    setSwitching(true);
    await track(
      async () => {
        const res = await patchCsEvent(event.id, { onlineSalesEnabled, version: ver.current });
        ver.current = res.version;
        qc.setQueryData<CsEvent>(['cs-event', event.id], (old) => (old ? { ...old, ...res } : res));
      },
      (e) => {
        const err = asApiError(e);
        if (err?.code !== 'CS_EVENT_INCOMPLETE') return null;
        const missing = (err.details as { missing?: unknown } | undefined)?.missing;
        const keys = Array.isArray(missing) ? (missing as string[]) : [];
        return tSale('missing', { missing: keys.map((k) => (t.has(`missingKey.${k}`) ? t(`missingKey.${k}`) : k)).join(', ') });
      },
    );
    // Se vuelve a leer: el interruptor y «Vendiendo ahora» salen del servidor.
    refresh();
    setSwitching(false);
  };

  const api: EditorApi = { event, patch, refresh, readOnly: event.isLegacy };
  const items = [
    ['data', t('tab.data')], ['tournaments', t('tab.tournaments')], ['tables', t('tab.tables')], ['expenses', t('tab.expenses')], ['rules', t('tab.rules')],
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <TabBar label={t('tabsLabel')} items={items} active={tab} onSelect={setTab} />
        <SavedIndicator />
      </div>
      {event.isLegacy && <Banner variant="info">{t('legacy')}</Banner>}
      <SaveError />
      {!event.isLegacy && (
        <div className="flex flex-col gap-2">
          <SaleSwitch
            label={tSale('event')}
            on={event.onlineSalesEnabled === true}
            openDate={event.salesOpenAt ? shortDate(event.salesOpenAt, locale) : null}
            busy={switching}
            onChange={(v) => void setSales(v)}
          />
          <SaleStatusLine testId="cs-sale-status" status={eventSaleStatus(event, new Date())} />
          <PreviewLink kind="day" />
        </div>
      )}
      {state === 'conflict' && (
        <div><Button variant="secondary" size="sm" onClick={() => { void qc.invalidateQueries({ queryKey: ['cs-event', event.id] }); }}>{t('reload')}</Button></div>
      )}
      {/* `key`: tras un error se vuelve a pintar con lo que sí quedó guardado en el servidor. */}
      <fieldset disabled={event.isLegacy} className="min-w-0 border-0 p-0">
        {tab === 'data' && <DataTab api={api} />}
        {tab === 'tournaments' && <TournamentsTab api={api} />}
        {tab === 'tables' && <TablesTab api={api} />}
        {tab === 'expenses' && <ExpensesTab api={api} />}
        {tab === 'rules' && <RulesTab api={api} />}
      </fieldset>
    </div>
  );
}

function DateTimeField({ label, iso, onCommit, proposal, revertKey = 0 }: { label: string; iso: string | null; onCommit: (iso: string | null) => void; proposal?: string; revertKey?: number }) {
  const shown = iso ? isoToLocalInput(iso) : (proposal ?? '');
  const [v, setV] = useState(shown);
  const [touched, setTouched] = useState(false);
  useEffect(() => { setV(shown); setTouched(false); }, [iso, shown, revertKey]);
  return (
    <Input
      label={label}
      type="datetime-local"
      value={v}
      onChange={(e) => { setTouched(true); setV(e.target.value); }}
      onBlur={() => {
        if (proposal && !iso && !touched) return;
        const next = v === '' ? null : localInputToIso(v);
        if (v !== '' && next === null) return;
        if (v !== isoToLocalInput(iso)) onCommit(next);
      }}
    />
  );
}

function DataTab({ api }: { api: EditorApi }) {
  const t = useTranslations('admin.csx.ed');
  const { event: e, patch } = api;
  const proposed = proposedSalesWindow(e);
  // §3 `CS_EVENT_HAS_SALES`: solo lo provocan el anuncio y los días; se recuerda cuál se intentó.
  const { errorCode, message, resetKey } = useSaver();
  const [attempt, setAttempt] = useState<'announce' | 'days'>('announce');
  const salesBlock = (where: 'announce' | 'days') =>
    errorCode === 'CS_EVENT_HAS_SALES' && attempt === where ? (
      <p role="alert" className="border-l-2 border-accent pl-3 text-sm text-text">{message}</p>
    ) : null;
  return (
    <div className="flex flex-col gap-6">
      <FormGrid>
        <TextField label={t('name')} value={e.name} onCommit={(v) => patch({ name: v })} />
        <TextField label={t('shortName')} value={e.shortName} onCommit={(v) => patch({ shortName: v })} />
        <TextField label={t('venueName')} value={e.venueName ?? ''} onCommit={(v) => patch({ venueName: v })} />
        <TextField label={t('venueArea')} value={e.venueArea ?? ''} onCommit={(v) => patch({ venueArea: v })} />
        <TextField label={t('venueAddress')} value={e.venueAddress ?? ''} onCommit={(v) => patch({ venueAddress: v })} />
      </FormGrid>
      <div data-testid="cs-sales-block-days" className="flex flex-col gap-3">
        <DaysEditor api={api} onAttempt={() => setAttempt('days')} />
        {salesBlock('days')}
      </div>
      <FormGrid>
        <div data-testid="cs-sales-block-announce" className="flex min-w-0 flex-col gap-2">
          <DateTimeField
            label={t('announceAt')}
            iso={e.announceAt}
            revertKey={errorCode === 'CS_EVENT_HAS_SALES' ? resetKey : 0}
            onCommit={(v) => { setAttempt('announce'); void patch({ announceAt: v }); }}
          />
          {salesBlock('announce')}
        </div>
        <span />
        <DateTimeField label={t('salesOpenAt')} iso={e.salesOpenAt} proposal={proposed.open} onCommit={(v) => patch({ salesOpenAt: v })} />
        <DateTimeField label={t('salesCloseAt')} iso={e.salesCloseAt} proposal={proposed.close} onCommit={(v) => patch({ salesCloseAt: v })} />
        <IntField label={t('maxPerOrder')} value={e.maxPerOrder} min={1} max={5} hint={t('maxPerOrderHint')} onCommit={(n) => n != null && patch({ maxPerOrder: n })} />
      </FormGrid>
      {(proposed.open || proposed.close) && (
        <div className="flex flex-col items-start gap-2 border-l-2 border-border-strong pl-3">
          <p className="text-sm text-muted">{t('datesProposal')}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => patch({
              ...(proposed.open ? { salesOpenAt: localInputToIso(proposed.open) } : {}),
              ...(proposed.close ? { salesCloseAt: localInputToIso(proposed.close) } : {}),
            })}
          >
            {t('saveDates')}
          </Button>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:gap-8">
        <CheckField label={t('doorCard')} checked={e.doorCardEnabled} onChange={(v) => patch({ doorCardEnabled: v })} />
        <CheckField label={t('cash')} checked={e.cashEnabled} onChange={(v) => patch({ cashEnabled: v })} />
      </div>
      <p className="text-sm text-muted">{t('menuNote')}</p>
    </div>
  );
}

const EMPTY_DAY: CsDay = { date: '', opensAt: '10:00', closesAt: '19:00' };
const dayKey = (d: CsDay) => `${d.date}|${d.opensAt}|${d.closesAt}`;

function DaysEditor({ api, onAttempt }: { api: EditorApi; onAttempt: () => void }) {
  const t = useTranslations('admin.csx.ed');
  const { event: e, refresh } = api;
  const { track, resetKey } = useSaver();
  const server = e.days.map((d) => ({ date: d.date.slice(0, 10), opensAt: d.opensAt.slice(0, 5), closesAt: d.closesAt.slice(0, 5) }));
  const [rows, setRows] = useState<CsDay[]>(server);
  const sig = server.map(dayKey).join(';');
  useEffect(() => setRows(server), [sig, resetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next: CsDay[]) => {
    const full = next.filter((d) => d.date && d.opensAt && d.closesAt);
    if (full.length !== next.length) return; // falta completar un día: no se manda a medias
    if (full.map(dayKey).join(';') === sig) return;
    onAttempt();
    void track(() => putCsDays(e.id, full)).then((r) => { if (r !== undefined) refresh(); });
  };
  const set = (i: number, k: keyof CsDay, v: string) => setRows((rs) => rs.map((d, j) => (j === i ? { ...d, [k]: v } : d)));

  return (
    <div className="flex flex-col gap-3">
      <H3 first>{t('days')}</H3>
      {rows.map((d, i) => (
        <div key={i} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[auto_1fr_1fr_1fr_auto]">
          <span className="eyebrow sm:pb-3">{t('day', { n: i + 1 })}</span>
          <Input label={t('date')} type="date" value={d.date} onChange={(ev) => set(i, 'date', ev.target.value)} onBlur={() => commit(rows)} />
          <Input label={t('opens')} type="time" value={d.opensAt} onChange={(ev) => set(i, 'opensAt', ev.target.value)} onBlur={() => commit(rows)} />
          <Input label={t('closes')} type="time" value={d.closesAt} onChange={(ev) => set(i, 'closesAt', ev.target.value)} onBlur={() => commit(rows)} />
          <Button variant="secondary" size="sm" aria-label={t('removeDay', { n: i + 1 })} onClick={() => { const n = rows.filter((_, j) => j !== i); setRows(n); commit(n); }}>
            ×
          </Button>
        </div>
      ))}
      <div>
        <Button variant="secondary" size="sm" onClick={() => setRows((rs) => [...rs, { ...EMPTY_DAY }])}>{t('addDay')}</Button>
      </div>
    </div>
  );
}
