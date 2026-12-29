'use client';

import { useState, type FormEvent } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { QueryState } from '@/components/ui/QueryState';
import { Select } from '@/components/ui/Select';
import { asApiError } from '@/lib/api-client';
import { exportCsAttendeesCsv, listCsAttendees, type CsAttendee, type CsAttendeeFilters } from '@/lib/api/card-show-attendees';
import type { CsCsvPurpose, CsDay } from '@/lib/api/card-show-events';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import { shortDate, Td, Th, triggerBlobDownload } from './shared';

const PURPOSES: readonly CsCsvPurpose[] = ['event_logistics', 'vendor_followup', 'notices', 'other'];

/** «Asistentes» (§CARDSHOW-BOLETOS §11): quién entra, sin correo ni celular. Sin reenvío. */
export function AttendeesTab({ eventId, days }: { eventId: string; days: CsDay[] }) {
  const t = useTranslations('admin.csx.att');
  const locale = useLocale() as AppLocale;
  const [filters, setFilters] = useState<CsAttendeeFilters>({ kind: 'day' });
  const [page, setPage] = useState(1);
  const [text, setText] = useState('');
  const [csvOpen, setCsvOpen] = useState(false);
  const q = useQuery({ queryKey: ['cs-attendees', eventId, filters, page], queryFn: () => listCsAttendees(eventId, filters, page), placeholderData: keepPreviousData, retry: false });
  const set = (patch: Partial<CsAttendeeFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  const search = (e: FormEvent) => {
    e.preventDefault();
    set({ q: text.trim() || undefined });
  };
  const opts = (ns: string, values: readonly string[]) => [{ value: '', label: t('all') }, ...values.map((v) => ({ value: v, label: t(`${ns}.${v}`) }))];
  const isPass = filters.kind === 'pass';
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-[70ch] text-sm text-muted">{t('lede')}</p>
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-3">
        <Select
          label={t('fKind')} value={filters.kind} options={[{ value: 'day', label: t('kind.day') }, { value: 'pass', label: t('kind.pass') }]}
          onChange={(e) => set({ kind: e.target.value as 'day' | 'pass', dayId: undefined, tier: undefined })}
        />
        {!isPass && (
          <Select label={t('fDay')} value={filters.dayId ?? ''} onChange={(e) => set({ dayId: e.target.value || undefined })}
            options={[{ value: '', label: t('all') }, ...days.filter((d) => d.id).map((d) => ({ value: d.id as string, label: shortDate(d.date, locale) }))]} />
        )}
        {!isPass && <Select label={t('fTier')} value={filters.tier ?? ''} options={opts('tier', ['early', 'day'])} onChange={(e) => set({ tier: (e.target.value || undefined) as CsAttendeeFilters['tier'] })} />}
        <Select label={t('fOrigin')} value={filters.origin ?? ''} options={opts('origin', ['online', 'door'])} onChange={(e) => set({ origin: (e.target.value || undefined) as CsAttendeeFilters['origin'] })} />
        <Select label={t('fArrived')} value={filters.arrived ?? ''} options={opts('arrived', ['yes', 'no'])} onChange={(e) => set({ arrived: (e.target.value || undefined) as CsAttendeeFilters['arrived'] })} />
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={search} role="search">
        <div className="min-w-0 flex-1 basis-56">
          <Input label={t('fSearch')} value={text} maxLength={80} onChange={(e) => setText(e.target.value)} />
        </div>
        <Button type="submit" variant="secondary" size="sm">{t('search')}</Button>
        <Button variant="secondary" size="sm" onClick={() => setCsvOpen(true)}>{t('csv')}</Button>
      </form>

      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()} loading={<p role="status" className="text-sm text-muted">{t('loading')}</p>}>
        {q.data && (q.data.items.length === 0 ? (
          <p className="text-sm text-muted">{t('empty')}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm tabular">{t('count', { n: String(q.data.total) })}</p>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t('tableLabel')}>
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border-strong">
                    <Th>{t('col.attendee')}</Th><Th>{t('col.date')}</Th><Th>{t('col.tier')}</Th><Th right>{t('col.price')}</Th><Th>{t('col.bought')}</Th><Th>{t('col.arrivals')}</Th><Th>{t('col.order')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {q.data.items.map((a, i) => <Row key={`${a.order.number}-${i}`} a={a} />)}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="secondary" size="sm" disabled={page <= 1 || q.isFetching} onClick={() => setPage(page - 1)}>{t('prev')}</Button>
                <span className="font-mono text-xs text-muted">{t('page', { p: String(page), n: String(pages) })}</span>
                <Button variant="secondary" size="sm" disabled={page >= pages || q.isFetching} onClick={() => setPage(page + 1)}>{t('next')}</Button>
              </div>
            )}
          </div>
        ))}
      </QueryState>
      {csvOpen && <CsvModal eventId={eventId} filters={filters} onClose={() => setCsvOpen(false)} />}
    </div>
  );
}

function Row({ a }: { a: CsAttendee }) {
  const t = useTranslations('admin.csx.att');
  const locale = useLocale() as AppLocale;
  const at = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' }).format(new Date(iso));
  const pay = `payment.${a.paymentMethod}`;
  return (
    <tr className="border-b border-border">
      <Td>
        <span className="[overflow-wrap:anywhere]">{a.attendee}</span>
        {a.isMinor && <span className="ml-2 font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{t('minor')}</span>}
      </Td>
      <Td>{a.date ? shortDate(a.date, locale) : t('season')}</Td>
      <Td>{a.tier ? t(`tier.${a.tier}`) : t('kind.pass')}</Td>
      <Td right>{formatMoneyCents(a.priceCents, locale)}</Td>
      <Td>
        <span className="block">{t(`origin.${a.origin}`)}</span>
        <span className="block text-muted">{t.has(pay) ? t(pay) : t('payment.other')}</span>
      </Td>
      <Td>
        {a.entries !== null && <span className="block">{t('used', { used: String(a.used ?? 0), entries: String(a.entries) })}</span>}
        {a.arrivals.length === 0 ? <span className="block text-muted">{t('notArrived')}</span> : a.arrivals.map((x) => <span key={x} className="block tabular">{at(x)}</span>)}
      </Td>
      <Td>
        <span className="block font-mono">{a.order.number}</span>
        <span className="block text-muted [overflow-wrap:anywhere]">{a.order.buyerName}</span>
      </Td>
    </tr>
  );
}

function CsvModal({ eventId, filters, onClose }: { eventId: string; filters: CsAttendeeFilters; onClose: () => void }) {
  const t = useTranslations('admin.csx.att');
  const tct = useTranslations('admin.csx.ct');
  const tc = useTranslations('admin.csx.common');
  const [purpose, setPurpose] = useState<CsCsvPurpose>('event_logistics');
  const [note, setNote] = useState('');
  const dl = useMutation({
    mutationFn: () => exportCsAttendeesCsv(eventId, filters, purpose, purpose === 'other' ? note.trim() : undefined),
    onSuccess: ({ blob, filename }) => { triggerBlobDownload(blob, filename ?? 'card-show-asistentes.csv'); onClose(); },
  });
  const needNote = purpose === 'other' && !note.trim();
  return (
    <Modal
      open
      onClose={onClose}
      title={t('csvTitle')}
      footer={<><Button variant="secondary" onClick={onClose}>{tc('cancel')}</Button><Button loading={dl.isPending} disabled={needNote} onClick={() => dl.mutate()}>{t('csvGo')}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm">{t('csvLede')}</p>
        <Select label={tct('purpose')} value={purpose} onChange={(e) => setPurpose(e.target.value as CsCsvPurpose)} options={PURPOSES.map((p) => ({ value: p, label: tct(`purposes.${p}`) }))} />
        {purpose === 'other' && <Input label={tct('purposeNote')} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
        {dl.isError && <Banner variant="danger" role="alert">{asApiError(dl.error)?.status === 429 ? tct('csvLimit') : tc('error')}</Banner>}
      </div>
    </Modal>
  );
}
