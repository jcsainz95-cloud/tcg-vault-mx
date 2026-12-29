'use client';

import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { DownloadCloud } from 'lucide-react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { QueryState } from '@/components/ui/QueryState';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { asApiError } from '@/lib/api-client';
import {
  addCsNote, createCsContact, exportCsContactsCsv, getCsContact, listCsContacts, listCsEvents, unsubscribeCsContact,
  type CsContactDetail, type CsContactEventHistory, type CsContactFilters, type CsContactSort, type CsContactListItem, type CsContactType, type CsNotifyKindFilter, type CsCsvPurpose, type CsFollowUp,
} from '@/lib/api/card-show-events';
import type { CsContactPass, CsLegacyEntry } from '@/lib/api/card-show-events';
import { formatMoneyCents } from '@/lib/format';
import { mailtoHref } from '@/lib/safe-href';
import type { AppLocale } from '@/i18n/routing';
import { CheckField, Eyebrow, FormGrid, Td, Th, triggerBlobDownload, shortDate } from './shared';
import { cn } from '@/lib/cn';

const PAGE_SIZE = 50;
const PURPOSES: CsCsvPurpose[] = ['notices', 'vendor_followup', 'event_logistics', 'other'];
const isBiz = (types: CsContactType[]) => types.includes('merchant') || types.includes('sponsor');

/** Seguimiento como TEXTO (nunca una columna «Estado»): se calcula en el servidor. */
function useFollowUpText() {
  const t = useTranslations('admin.csx.ct');
  const locale = useLocale() as AppLocale;
  return (fu: CsFollowUp | undefined): string | null => {
    if (!fu) return null;
    let s: string;
    if (fu.status === 'closed') s = t('fuClosed', { why: fu.closedBy === 'sponsorship' ? t('closedSponsor') : t('closedTable') });
    else if (fu.status === 'contacted') s = t('fuContacted', { date: shortDate(fu.lastNoteAt, locale) });
    else s = t('fuNone');
    return fu.due && fu.followUpOn ? `${s} · ${t('fuDue', { date: shortDate(fu.followUpOn, locale) })}` : s;
  };
}

export function ContactsTab({ presetFollowUp = false, presetEventId = '' }: { presetFollowUp?: boolean; presetEventId?: string }) {
  const t = useTranslations('admin.csx.ct');
  const [type, setType] = useState<CsContactType | ''>('');
  const [kind, setKind] = useState<CsNotifyKindFilter | ''>('');
  const [eventId, setEventId] = useState(presetEventId);
  const [inAll, setInAll] = useState(false);
  const [notices, setNotices] = useState<'' | 'yes' | 'no'>('');
  const [followUp, setFollowUp] = useState(presetFollowUp);
  const [qInput, setQInput] = useState('');
  const q = useDebouncedValue(qInput.trim(), 300);
  const [sort, setSort] = useState<CsContactSort>('recent');
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<string | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  useEffect(() => setPage(1), [type, kind, eventId, inAll, notices, followUp, q, sort]);

  const events = useQuery({ queryKey: ['cs-events'], queryFn: listCsEvents, retry: false });
  // El contrato exige `eventId` con `followUp`: sin evento elegido se usa el más reciente que no sea el legado.
  const fallbackEventId = (events.data ?? []).find((ev) => !ev.isLegacy)?.id ?? '';
  const effEventId = eventId || (followUp ? fallbackEventId : '');
  const filters: CsContactFilters = {
    sort,
    type: type || undefined, kind: kind || undefined, eventId: effEventId || undefined, inAll: inAll || undefined, notices: notices || undefined, followUp: followUp && effEventId ? 'due' : undefined, q: q || undefined,
  };
  const list = useQuery({ queryKey: ['cs-contacts', filters, page], queryFn: () => listCsContacts({ ...filters, page }), placeholderData: keepPreviousData, retry: false });
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = !!(type || kind || eventId || inAll || notices || followUp || q);
  const clear = () => { setType(''); setKind(''); setEventId(''); setInAll(false); setNotices(''); setFollowUp(false); setQInput(''); };
  const fuText = useFollowUpText();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl text-text">{t('title')}</h2>
          <p className="mt-1 text-sm text-muted">{t('lede')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setAddOpen(true)}>{t('add')}</Button>
          <Button variant="secondary" size="sm" onClick={() => setCsvOpen(true)}><DownloadCloud size={16} aria-hidden />{t('csv')}</Button>
        </div>
      </div>

      <div className={cn('grid grid-cols-1 gap-6', sel && 'lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]')} data-testid="cs-contacts-layout" data-panel={sel ? 'open' : 'closed'}>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-end gap-4" role="search">
            <div className="min-w-[10rem]">
              <Select label={t('fType')} value={type} onChange={(e) => setType(e.target.value as CsContactType | '')}
                options={[{ value: '', label: t('fAll') }, ...(['attendee', 'merchant', 'sponsor'] as const).map((k) => ({ value: k, label: t(`typePlural.${k}`) }))]} />
            </div>
            <div className="min-w-[10rem]">
              <Select label={t('fKind')} value={kind} onChange={(e) => setKind(e.target.value as CsNotifyKindFilter | '')}
                options={[{ value: '', label: t('fAll') }, ...(['attendee', 'vendor', 'sponsor', 'none'] as const).map((k) => ({ value: k, label: t(`kind.${k}`) }))]} />
            </div>
            <div className="min-w-[11rem]">
              <Select label={t('fEvent')} value={effEventId} onChange={(e) => setEventId(e.target.value)}
                options={[{ value: '', label: t('fAllEvents') }, ...(events.data ?? []).map((ev) => ({ value: ev.id, label: ev.shortName || ev.name }))]} />
            </div>
            <div className="min-w-[10rem]">
              <Select label={t('fNotices')} value={notices} onChange={(e) => setNotices(e.target.value as '' | 'yes' | 'no')}
                options={[{ value: '', label: t('fAll') }, { value: 'yes', label: t('fNoticesYes') }, { value: 'no', label: t('fNoticesNo') }]} />
            </div>
            <div className="min-w-[10rem]">
              <Select label={t('fSort')} value={sort} onChange={(e) => setSort(e.target.value as CsContactSort)} data-testid="cs-contacts-sort"
                options={[{ value: 'recent', label: t('sortRecent') }, { value: 'name', label: t('sortName') }]} />
            </div>
            <div className="min-w-[12rem] flex-1"><Input label={t('fSearch')} placeholder={t('fSearchPh')} value={qInput} onChange={(e) => setQInput(e.target.value)} /></div>
          </div>
          <div className="flex flex-wrap gap-x-8">
            <CheckField label={t('fInAll')} checked={inAll} onChange={setInAll} />
            <CheckField label={t('fFollowDue')} checked={followUp} onChange={setFollowUp} />
          </div>

          <QueryState isLoading={list.isLoading} isError={list.isError} error={list.error} onRetry={() => list.refetch()} loading={<p className="text-sm text-muted" aria-busy="true">…</p>}>
            {list.data && (items.length === 0 ? (
              <div className="flex flex-col items-start gap-2 py-4">
                <p className="text-sm">{q ? t('emptyQ', { q }) : t('empty')}</p>
                {filtered && <Button variant="secondary" size="sm" onClick={clear}>{t('clear')}</Button>}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <p className="font-mono text-xs text-muted" data-testid="cs-contacts-count">{t('count', { n: total })}</p>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm" data-testid="cs-contacts-table">
                    <thead><tr className="border-b border-border"><Th>{t('colContact')}</Th><Th>{t('colRegistered')}</Th><Th>{t('colType')}</Th><Th>{t('colKind')}</Th><Th>{t('colEmail')}</Th><Th>{t('colPhone')}</Th><Th>{t('colEvents')}</Th><Th>{t('colNotices')}</Th></tr></thead>
                    <tbody>
                      {items.map((c) => <Row key={c.id} c={c} active={sel === c.id} onSelect={() => setSel(c.id)} fu={isBiz(c.types) ? fuText(c.followUp) : null} />)}
                    </tbody>
                  </table>
                </div>
                {totalPages > 1 && (
                  <div className="flex items-center gap-3">
                    <Button variant="secondary" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => setPage(page - 1)}>{t('prev')}</Button>
                    <span className="font-mono text-xs text-muted">{t('page', { p: page, n: totalPages })}</span>
                    <Button variant="secondary" size="sm" disabled={page >= totalPages || list.isFetching} onClick={() => setPage(page + 1)}>{t('next')}</Button>
                  </div>
                )}
              </div>
            ))}
          </QueryState>
        </div>

        {sel && (
          <aside className="min-w-0 self-start" aria-label={t('history')}>
            <Ficha id={sel} onClose={() => setSel(null)} />
          </aside>
        )}
      </div>

      <CsvModal open={csvOpen} onClose={() => setCsvOpen(false)} filters={filters} total={total} />
      <AddContactModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}

function Row({ c, active, onSelect, fu }: { c: CsContactListItem; active: boolean; onSelect: () => void; fu: string | null }) {
  const t = useTranslations('admin.csx.ct');
  const locale = useLocale() as AppLocale;
  const na = (f: string) => (c.notAsked.includes(f) ? <span className="text-muted">{t('notAsked')}</span> : '—');
  return (
    <tr className={cn('border-b border-border', active && 'bg-surface-2')} data-testid={`cs-contact-${c.id}`}>
      <Td>
        <button type="button" onClick={onSelect} aria-pressed={active} className="min-h-[44px] text-left underline-offset-2 hover:underline focus-visible:underline">
          <b className="font-medium">{c.name}</b>
        </button>
        {c.brand && <span className="block text-xs text-muted">{c.brand}</span>}
        {c.notAsked.includes('lastName') && <span className="block text-xs text-muted">{t('notAskedField', { field: t('field.lastName') })}</span>}
        {fu && <span className="block text-xs text-muted">{fu}</span>}
      </Td>
      <Td className="tabular"><span data-testid={`cs-registered-${c.id}`}>{shortDate(c.firstRegisteredAt, locale) || '—'}</span></Td>
      <Td><span className="font-mono text-[11px] uppercase tracking-[0.06em]">{c.types.map((k) => t(`type.${k}`)).join(' · ')}</span></Td>
      <Td><span className="font-mono text-[11px] uppercase tracking-[0.06em]" data-testid={`cs-kind-${c.id}`}>{t(`kind.${c.kind ?? 'none'}`)}</span></Td>
      <Td className="tabular">{c.email ?? na('email')}</Td>
      <Td className="tabular">{c.phone ?? na('phone')}</Td>
      <Td>{c.events.map((e) => e.shortName).join(' · ') || '—'}</Td>
      <Td><span className={cn('font-mono text-[11px] uppercase tracking-[0.06em]', c.notices === 'yes' ? 'text-text' : 'text-accent')}>{t(`notices.${c.notices}`)}</span></Td>
    </tr>
  );
}

/* ───────────── Ficha ───────────── */
function Ficha({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations('admin.csx.ct');
  const tc = useTranslations('admin.csx.common');
  const q = useQuery({ queryKey: ['cs-contact', id], queryFn: () => getCsContact(id), retry: false });
  return (
    <div className="flex flex-col gap-4 border border-border bg-surface-2 p-4">
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()} loading={<p className="text-sm text-muted" aria-busy="true">…</p>}>
        {q.data && <FichaBody d={q.data} onClose={onClose} closeLabel={tc('close')} t={t} />}
      </QueryState>
    </div>
  );
}

function FichaBody({ d, onClose, closeLabel, t }: { d: CsContactDetail; onClose: () => void; closeLabel: string; t: ReturnType<typeof useTranslations> }) {
  const qc = useQueryClient();
  const [askUnsub, setAskUnsub] = useState(false);
  const name = [d.firstName, d.lastName].filter(Boolean).join(' ');
  const unsub = useMutation({
    mutationFn: () => unsubscribeCsContact(d.id),
    onSuccess: () => { setAskUnsub(false); void qc.invalidateQueries({ queryKey: ['cs-contact', d.id] }); void qc.invalidateQueries({ queryKey: ['cs-contacts'] }); },
  });
  const typeLabel = d.types.map((k) => t(`type.${k}`)).join(' · ');
  const missing = (f: string) => (d.notAsked.includes(f) ? t('notAskedField', { field: t(`field.${f}`) }) : null);
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <Eyebrow>{t('ficha', { type: typeLabel })}</Eyebrow>
        <Button variant="secondary" size="sm" onClick={onClose}>{closeLabel}</Button>
      </div>
      <h3 className="font-serif text-xl text-text">{name}</h3>
      <div className="flex flex-col gap-1 text-sm">
        {d.brand && <span>{d.brand}</span>}
        <span className="tabular">{d.email ? <a className="underline underline-offset-2 hover:text-accent" href={mailtoHref(d.email)}>{d.email}</a> : (missing('email') ?? '—')}</span>
        <span className="tabular">{d.phone ?? missing('phone') ?? '—'}</span>
        {missing('lastName') && <span className="text-muted">{missing('lastName')}</span>}
      </div>

      <Eyebrow>{t('history')}</Eyebrow>
      {/* §11: la compra de pases no liga evento; con pases, «Sin eventos todavía.» mentiría. */}
      {d.events.length === 0 && !d.passes?.length && <p className="text-sm text-muted">{t('noEvents')}</p>}
      {d.events.map((e) => <EventHistory key={e.event.id} e={e} contact={d} />)}
      <InterestedNext entries={d.interestedInNext ?? []} />
      <Passes passes={d.passes ?? []} />

      <section className="flex flex-col gap-2 border-t border-border pt-4">
        <Eyebrow>{t('unsubTitle')}</Eyebrow>
        {d.notices === 'unsubscribed' ? <p className="text-sm">{t('unsubDone')}</p> : d.notices === 'no_email' ? <p className="text-sm text-muted">{t('unsubNoEmail')}</p> : (
          <>
            <p className="text-sm">{t('unsubYes')}</p>
            <div><Button variant="secondary" size="sm" onClick={() => setAskUnsub(true)}>{t('unsubBtn')}</Button></div>
          </>
        )}
      </section>
      <Modal
        open={askUnsub}
        onClose={() => setAskUnsub(false)}
        title={t('unsubAsk')}
        footer={<><Button variant="secondary" onClick={() => setAskUnsub(false)}>{closeLabel}</Button><Button loading={unsub.isPending} onClick={() => unsub.mutate()}>{t('unsubConfirm')}</Button></>}
      >
        <p className="text-sm">{t('unsubBody', { name })}</p>
        {unsub.isError && <Banner variant="danger" role="alert">{asApiError(unsub.error)?.message}</Banner>}
      </Modal>
    </>
  );
}

/** Texto de un registro legado (`lead`/`signup`); lo comparten el historial por evento y «Interesado en el próximo». */
function useLegacyText() {
  const t = useTranslations('admin.csx.ct');
  const locale = useLocale() as AppLocale;
  const known = (ns: string, v: string | null | undefined) => (v && t.has(`${ns}.${v}`) ? t(`${ns}.${v}`) : v ?? '');
  const legacyText = (l: CsLegacyEntry): string => {
    const minor = l.isMinor ? ` ${t('minor')}` : '';
    const when = shortDate(l.createdAt, locale);
    const reg = when ? ` · ${t('registeredOn', { date: when })}` : '';
    if (l.kind === 'signup') {
      const pr = l.preRegistration;
      const parts = [t('legacySignup', { game: known('game', pr?.game) || '—' }) + minor];
      if (pr?.day) parts.push(known('day', pr.day));
      return parts.join(' · ') + reg;
    }
    const head = known('legacyKind', l.type) || l.type || l.kind;
    return `${head}${minor}${l.interest ? ` · ${t('legacyInterest', { game: known('game', l.interest) })}` : ''}${reg}`;
  };
  return legacyText;
}

/** « · Devuelta» | « · En disputa» | « · Cancelada» al final de la línea; `paid`, sin estado o desconocido: nada. */
function useStatusSuffix() {
  const t = useTranslations('admin.csx.ct.purchaseState');
  return (status?: string) => (status === 'refunded' || status === 'disputed' || status === 'cancelled' ? ` · ${t(status)}` : '');
}

function EventHistory({ e, contact }: { e: CsContactEventHistory; contact: CsContactDetail }) {
  const t = useTranslations('admin.csx.ct');
  const locale = useLocale() as AppLocale;
  const fuText = useFollowUpText();
  const money = (c: number) => formatMoneyCents(c, locale);
  const legacyText = useLegacyText();
  const statusSuffix = useStatusSuffix();
  const biz = isBiz(contact.types);
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3" data-testid={`cs-hist-${e.event.id}`}>
      <b className="font-medium">{e.event.shortName}</b>
      {biz && <p className="text-sm"><b className="font-medium">{t('followUp')}: </b>{fuText(e.followUp)}</p>}
      {e.purchases.map((p) => (
        <div key={p.number} className="text-sm">
          <span data-testid={`cs-purchase-${p.number}`}>
            {t('purchase', { number: p.number, date: shortDate(p.date, locale), channel: t(p.channel), method: p.paymentMethod ? t(p.paymentMethod) : '—', total: money(p.totalCents) })}
            {statusSuffix(p.status)}
          </span>
          <ul className="mt-1 flex flex-col gap-0.5 text-muted">
            {p.attendees.map((a, i) => (
              <li key={i}>
                {a.name}{a.isMinor ? ` ${t('minor')}` : ''}{a.entry ? ` · ${t('entry')}` : ''}{a.tournaments.length ? ` + ${a.tournaments.join(', ')}` : ''} · {a.arrived === null ? t('noArrival') : a.arrived ? t('arrived') : t('notArrived')}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {e.legacy.map((l, i) => <p key={i} className="text-sm">{legacyText(l)} · {t('noArrival')}</p>)}
      {e.tables.map((x) => <p key={x.number} className="text-sm">{t('tableLine', { n: x.number, state: x.paid ? t('tablePaid') : t('tableReserved') })}</p>)}
      {e.sponsorships.map((s, i) => <p key={i} className="text-sm">{t('sponsorLine', { label: s.label ?? '—', amount: money(s.amountCents), state: s.paid ? t('spPaid') : t('spPending') })}</p>)}
      {biz && <Notes e={e} contactId={contact.id} />}
    </div>
  );
}

function InterestedNext({ entries }: { entries: CsLegacyEntry[] }) {
  const t = useTranslations('admin.csx.ct');
  const legacyText = useLegacyText();
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3" data-testid="cs-interested-next">
      <b className="font-medium">{t('interestedNext')}</b>
      {entries.map((l, i) => <p key={i} className="text-sm">{legacyText(l)}</p>)}
    </div>
  );
}

/** Pases anuales del contacto: no cuelgan de un evento. Sin pases no se pinta nada. */
function Passes({ passes }: { passes: CsContactPass[] }) {
  const t = useTranslations('admin.csx.ct');
  const ta = useTranslations('admin.csx.att');
  const locale = useLocale() as AppLocale;
  const statusSuffix = useStatusSuffix();
  if (passes.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3" data-testid="cs-passes">
      <b className="font-medium">{t('passes')}</b>
      {passes.map((p) => {
        const pay = `payment.${p.paymentMethod}`;
        return (
          <div key={p.number} className="text-sm">
            <span data-testid={`cs-pass-${p.number}`}>
              {t('passPurchase', { number: p.number, date: shortDate(p.date, locale), method: p.paymentMethod && ta.has(pay) ? ta(pay) : '—', total: formatMoneyCents(p.totalCents, locale) })}
              {statusSuffix(p.status)}
            </span>
            <ul className="mt-1 flex flex-col gap-0.5 text-muted">
              {p.holders.map((h, i) => (
                <li key={i} className="[overflow-wrap:anywhere]">{h.name} · {ta('used', { used: String(h.used), entries: String(h.entries) })}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function Notes({ e, contactId }: { e: CsContactEventHistory; contactId: string }) {
  const t = useTranslations('admin.csx.ct');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [on, setOn] = useState('');
  const [err, setErr] = useState<string | undefined>();
  const [ok, setOk] = useState(false);
  const add = useMutation({
    mutationFn: () => addCsNote(contactId, { eventId: e.event.id, text: text.trim(), ...(on ? { followUpOn: on } : {}) }),
    onSuccess: () => { setText(''); setOn(''); setOk(true); void qc.invalidateQueries({ queryKey: ['cs-contact', contactId] }); void qc.invalidateQueries({ queryKey: ['cs-contacts'] }); },
  });
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    setOk(false);
    if (!text.trim()) { setErr(t('noteEmpty')); return; }
    if (text.trim().length > 1000) { setErr(t('noteTooLong')); return; }
    setErr(undefined);
    add.mutate();
  };
  return (
    <div className="flex flex-col gap-2">
      <Eyebrow>{t('notes')}</Eyebrow>
      {e.notes.length === 0 ? <p className="text-sm text-muted">{t('noNotes')}</p> : (
        <ul className="flex flex-col divide-y divide-border">
          {e.notes.map((n, i) => (
            <li key={i} className="py-2 text-sm">
              {/* Texto plano: React lo escapa; nunca se inyecta como HTML. */}
              <span className="whitespace-pre-wrap">{n.text}</span>
              <span className="block text-xs text-muted">{t('noteBy', { author: n.author, date: shortDate(n.createdAt, locale) })}{n.followUpOn ? ` · ${t('noteFollow', { date: shortDate(n.followUpOn, locale) })}` : ''}</span>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="flex flex-col gap-2" aria-label={`${t('newNote')} · ${e.event.shortName}`}>
        <Textarea label={t('newNote')} rows={2} value={text} error={err} counter={{ max: 1000 }} onChange={(ev) => setText(ev.target.value)} />
        <Input label={t('noteFollowOn')} type="date" value={on} onChange={(ev) => setOn(ev.target.value)} />
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" loading={add.isPending}>{t('noteSave')}</Button>
          <span role="status" className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{ok ? t('noteSaved') : ''}</span>
        </div>
        {add.isError && <Banner variant="danger" role="alert">{asApiError(add.error)?.message}</Banner>}
      </form>
    </div>
  );
}

/* ───────────── CSV con finalidad ───────────── */
function CsvModal({ open, onClose, filters, total }: { open: boolean; onClose: () => void; filters: CsContactFilters; total: number }) {
  const t = useTranslations('admin.csx.ct');
  const tc = useTranslations('admin.csx.common');
  const [purpose, setPurpose] = useState<CsCsvPurpose>('notices');
  const [note, setNote] = useState('');
  const dl = useMutation({
    mutationFn: () => exportCsContactsCsv(filters, purpose, purpose === 'other' ? note.trim() : undefined),
    onSuccess: ({ blob, filename }) => { triggerBlobDownload(blob, filename ?? 'card-show-contactos.csv'); onClose(); },
  });
  const needNote = purpose === 'other' && !note.trim();
  const status = asApiError(dl.error)?.status;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('csvTitle')}
      footer={<><Button variant="secondary" onClick={onClose}>{tc('cancel')}</Button><Button loading={dl.isPending} disabled={needNote} onClick={() => dl.mutate()}>{t('csvGo')}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm">{t('csvLede', { n: total })}</p>
        <Select label={t('purpose')} value={purpose} onChange={(e) => setPurpose(e.target.value as CsCsvPurpose)} options={PURPOSES.map((p) => ({ value: p, label: t(`purposes.${p}`) }))} />
        {purpose === 'notices' && <p className="text-sm text-muted">{t('purposeNoticesHint')}</p>}
        {purpose === 'other' && <Input label={t('purposeNote')} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
        {dl.isError && <Banner variant="danger" role="alert">{status === 429 ? t('csvLimit') : tc('error')}</Banner>}
      </div>
    </Modal>
  );
}

/* ───────────── Alta manual de vendedor o patrocinador ───────────── */
function AddContactModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations('admin.csx.ct');
  const tc = useTranslations('admin.csx.common');
  const qc = useQueryClient();
  const blank = { firstName: '', lastName: '', brand: '', email: '', phone: '', isMerchant: true, isSponsor: false };
  const [f, setF] = useState(blank);
  const [err, setErr] = useState<string | undefined>();
  const save = useMutation({
    mutationFn: () => createCsContact({
      firstName: f.firstName.trim(), isMerchant: f.isMerchant, isSponsor: f.isSponsor,
      ...(f.lastName.trim() ? { lastName: f.lastName.trim() } : {}), ...(f.brand.trim() ? { brand: f.brand.trim() } : {}),
      ...(f.email.trim() ? { email: f.email.trim() } : {}), ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
    }),
    onSuccess: () => { setF(blank); onClose(); void qc.invalidateQueries({ queryKey: ['cs-contacts'] }); void qc.invalidateQueries({ queryKey: ['cs-contacts-pick'] }); },
  });
  const submit = () => {
    if (!f.firstName.trim()) { setErr('—'); return; }
    if (!f.isMerchant && !f.isSponsor) { setErr(t('needType')); return; }
    setErr(undefined);
    save.mutate();
  };
  return (
    <Modal open={open} onClose={onClose} title={t('addTitle')} footer={<><Button variant="secondary" onClick={onClose}>{tc('cancel')}</Button><Button loading={save.isPending} onClick={submit}>{tc('save')}</Button></>}>
      <div className="flex flex-col gap-4">
        <FormGrid>
          <Input label={t('firstName')} value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} />
          <Input label={t('lastName')} value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} />
          <Input label={t('brand')} value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} />
          <Input label={t('email')} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <Input label={t('phone')} inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </FormGrid>
        <div className="flex flex-wrap gap-x-8">
          <CheckField label={t('isMerchant')} checked={f.isMerchant} onChange={(v) => setF({ ...f, isMerchant: v })} />
          <CheckField label={t('isSponsor')} checked={f.isSponsor} onChange={(v) => setF({ ...f, isSponsor: v })} />
        </div>
        {err && <p role="alert" className="text-sm text-accent">{err}</p>}
        {save.isError && <Banner variant="danger" role="alert">{asApiError(save.error)?.message ?? tc('error')}</Banner>}
      </div>
    </Modal>
  );
}
