'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import {
  centsToPesos, createCsSponsorship, deleteCsSponsorship, listCsContacts, patchCsSponsorship, patchCsTable, pesosToCents, putCsTables,
  type CsPaymentMethod, type CsSponsorship, type CsTable,
} from '@/lib/api/card-show-events';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import type { EditorApi } from './EventEditor';
import { CheckField, FormGrid, H3, Td, Th, useSaver } from './shared';
import { cn } from '@/lib/cn';

const METHODS: CsPaymentMethod[] = ['transfer', 'cash', 'card', 'other'];
const todayIso = () => new Date().toISOString().slice(0, 10);
const tableState = (x: CsTable): 'free' | 'reserved' | 'paid' => x.state ?? (x.paidAt ? 'paid' : x.contactId ? 'reserved' : 'free');

export function TablesTab({ api }: { api: EditorApi }) {
  const t = useTranslations('admin.csx.ed');
  const { event: e, refresh } = api;
  const { track } = useSaver();
  const tables = [...e.tables].sort((a, b) => a.number - b.number);
  const [count, setCount] = useState(String(tables.length || ''));
  const [price, setPrice] = useState(centsToPesos(e.tablePriceCents ?? tables[0]?.priceCents ?? null));
  const [err, setErr] = useState<string | undefined>();
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => { setCount(String(e.tables.length || '')); }, [e.tables.length]);

  const merchants = useQuery({ queryKey: ['cs-contacts-pick', 'merchant'], queryFn: () => listCsContacts({ type: 'merchant' }), retry: false });
  const sponsors = useQuery({ queryKey: ['cs-contacts-pick', 'sponsor'], queryFn: () => listCsContacts({ type: 'sponsor' }), retry: false });

  const apply = (ev: React.FormEvent) => {
    ev.preventDefault();
    const n = Number(count);
    const cents = pesosToCents(price);
    if (!/^\d+$/.test(count.trim()) || n < 1 || cents === null) { setErr('—'); return; }
    setErr(undefined);
    void track(() => putCsTables(e.id, { count: n, priceCents: cents })).then((r) => { if (r !== undefined) refresh(); });
  };

  const counts = { paid: 0, reserved: 0, free: 0 };
  tables.forEach((x) => { counts[tableState(x)] += 1; });
  const selected = tables.find((x) => x.number === sel) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3" aria-labelledby="cs-tables">
        <H3 first><span id="cs-tables">{t('tablesTitle')}</span></H3>
        <form onSubmit={apply} className="flex flex-wrap items-end gap-4">
          <div className="w-40"><Input label={t('tablesCount')} inputMode="numeric" value={count} error={err} onChange={(ev) => setCount(ev.target.value)} /></div>
          <div className="w-44"><Input label={t('tablesPrice')} inputMode="decimal" value={price} onChange={(ev) => setPrice(ev.target.value)} /></div>
          <Button type="submit" variant="secondary" size="sm">{t('tablesApply')}</Button>
        </form>
        {tables.length > 0 && (
          <>
            <p className="text-sm text-muted">{t('tablesSummary', counts)} · {t('tablesHint')}</p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2" data-testid="cs-table-map">
              {tables.map((x) => {
                const st = tableState(x);
                return (
                  <button
                    key={x.number}
                    type="button"
                    aria-label={t(st === 'free' ? 'tableFree' : st === 'reserved' ? 'tableReserved' : 'tablePaid', { n: x.number })}
                    aria-pressed={sel === x.number}
                    onClick={() => setSel(sel === x.number ? null : x.number)}
                    className={cn(
                      'min-h-[44px] border font-mono text-xs tabular',
                      st === 'paid' && 'border-text bg-text text-primary-fg',
                      st === 'reserved' && 'border-accent text-accent underline decoration-2 underline-offset-4',
                      st === 'free' && 'border-border-strong text-text hover:border-text',
                      sel === x.number && 'outline outline-2 outline-offset-2 outline-text',
                    )}
                  >
                    {String(x.number).padStart(2, '0')}
                  </button>
                );
              })}
            </div>
          </>
        )}
        {selected && (
          <TablePanel
            key={selected.number}
            table={selected}
            contacts={merchants.data?.items ?? []}
            onClose={() => setSel(null)}
            onSave={(body) => track(() => patchCsTable(e.id, selected.number, body)).then((r) => { if (r) refresh(); return r; })}
          />
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="cs-spons">
        <H3><span id="cs-spons">{t('spTitle')}</span></H3>
        <Sponsorships api={api} sponsors={sponsors.data?.items ?? []} />
        <p className="text-sm text-muted">{t('spNote')}</p>
      </section>
    </div>
  );
}

function TablePanel({
  table, contacts, onClose, onSave,
}: {
  table: CsTable; contacts: { id: string; name: string; brand: string | null }[]; onClose: () => void;
  onSave: (b: { contactId: string | null; paid: boolean; paidOn?: string; paymentMethod?: CsPaymentMethod }) => Promise<unknown>;
}) {
  const t = useTranslations('admin.csx.ed');
  const tc = useTranslations('admin.csx.common');
  const [contactId, setContactId] = useState(table.contactId ?? '');
  const [paid, setPaid] = useState(!!table.paidAt);
  const [paidOn, setPaidOn] = useState(table.paidAt ? table.paidAt.slice(0, 10) : todayIso());
  const [method, setMethod] = useState<CsPaymentMethod>(table.paymentMethod ?? 'transfer');
  return (
    <div className="flex flex-col gap-3 border border-border bg-surface-2 p-4" role="group" aria-label={t('tablePanel', { n: table.number })}>
      <div className="flex items-center justify-between">
        <span className="eyebrow">{t('tablePanel', { n: table.number })}</span>
        <Button variant="secondary" size="sm" onClick={onClose}>{tc('close')}</Button>
      </div>
      <FormGrid cols={3}>
        <Select
          label={t('tableContact')}
          options={[{ value: '', label: t('tableNone') }, ...contacts.map((c) => ({ value: c.id, label: c.brand ? `${c.brand} · ${c.name}` : c.name })), ...(table.contactId && !contacts.some((c) => c.id === table.contactId) ? [{ value: table.contactId, label: table.contactName ?? table.contactId }] : [])]}
          value={contactId}
          onChange={(ev) => { setContactId(ev.target.value); if (!ev.target.value) setPaid(false); }}
        />
        <Select label={t('method')} options={METHODS.map((m) => ({ value: m, label: t(`methods.${m}`) }))} value={method} onChange={(ev) => setMethod(ev.target.value as CsPaymentMethod)} />
        <Input label={t('paidOn')} type="date" max={todayIso()} value={paidOn} onChange={(ev) => setPaidOn(ev.target.value)} />
      </FormGrid>
      <CheckField label={t('tablePaidChk')} checked={paid} disabled={!contactId} onChange={setPaid} />
      <div>
        <Button size="sm" onClick={() => onSave({ contactId: contactId || null, paid, ...(paid ? { paidOn, paymentMethod: method } : {}) })}>{t('saveTable')}</Button>
      </div>
    </div>
  );
}

function Sponsorships({ api, sponsors }: { api: EditorApi; sponsors: { id: string; name: string; brand: string | null }[] }) {
  const t = useTranslations('admin.csx.ed');
  const locale = useLocale() as AppLocale;
  const { event: e, refresh } = api;
  const { track } = useSaver();
  const [f, setF] = useState({ contactId: '', label: '', amount: '', paid: false });
  const [err, setErr] = useState<string | undefined>();
  const toggle = (s: CsSponsorship, paid: boolean) => track(() => patchCsSponsorship(e.id, s.id, { paid })).then((r) => { if (r) refresh(); });
  const remove = (s: CsSponsorship) => track(() => deleteCsSponsorship(e.id, s.id)).then(() => refresh());
  const add = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const cents = pesosToCents(f.amount);
    if (!f.contactId) return;
    if (cents === null) { setErr('—'); return; }
    setErr(undefined);
    const r = await track(() => createCsSponsorship(e.id, { contactId: f.contactId, label: f.label.trim() || undefined, amountCents: cents, paid: f.paid }));
    if (r) { setF({ contactId: '', label: '', amount: '', paid: false }); refresh(); }
  };
  const nameOf = (s: CsSponsorship) => s.contactName ?? sponsors.find((c) => c.id === s.contactId)?.name ?? s.contactId;
  return (
    <>
      {e.sponsorships.length === 0 ? <p className="text-sm text-muted">{t('spEmpty')}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead><tr className="border-b border-border"><Th>{t('spSponsor')} · {t('spLabel')}</Th><Th right>{t('spAmount')}</Th><Th>{t('spPaid')}</Th><Th /></tr></thead>
            <tbody>
              {e.sponsorships.map((s) => (
                <tr key={s.id} className="border-b border-border">
                  <Td><b className="font-medium">{nameOf(s)}</b><span className="block text-muted">{s.label ?? '—'}</span></Td>
                  <Td right>{formatMoneyCents(s.amountCents, locale)}</Td>
                  <Td className="pr-1"><CheckField label={s.paidAt ? t('spPaid') : t('spPending')} checked={!!s.paidAt} onChange={(v) => toggle(s, v)} /></Td>
                  <Td><Button variant="secondary" size="sm" aria-label={t('spRemove', { name: nameOf(s) })} onClick={() => remove(s)}>×</Button></Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sponsors.length === 0 ? <p className="text-sm text-muted">{t('spNoContacts')}</p> : (
        <form onSubmit={add} className="flex flex-col gap-3 border border-border bg-surface-2 p-4" aria-label={t('spAdd')}>
          <FormGrid cols={3}>
            <Select label={t('spSponsor')} placeholder="—" options={sponsors.map((c) => ({ value: c.id, label: c.brand ? `${c.brand} · ${c.name}` : c.name }))} value={f.contactId} onChange={(ev) => setF({ ...f, contactId: ev.target.value })} />
            <Input label={t('spLabel')} value={f.label} onChange={(ev) => setF({ ...f, label: ev.target.value })} />
            <Input label={t('spAmount')} inputMode="decimal" value={f.amount} error={err} onChange={(ev) => setF({ ...f, amount: ev.target.value })} />
          </FormGrid>
          <CheckField label={t('spPaid')} checked={f.paid} onChange={(v) => setF({ ...f, paid: v })} />
          <div><Button type="submit" size="sm">{t('spAdd')}</Button></div>
        </form>
      )}
    </>
  );
}
