'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { createCsExpense, deleteCsExpense, patchCsExpense, pesosToCents, type CsExpense, type CsExpenseCategory } from '@/lib/api/card-show-events';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import type { EditorApi } from './EventEditor';
import { FormGrid, H3, Td, Th, useSaver } from './shared';

const CATS: CsExpenseCategory[] = ['venue', 'prizes', 'staff', 'advertising', 'other'];

export function ExpensesTab({ api }: { api: EditorApi }) {
  const t = useTranslations('admin.csx.ed');
  const locale = useLocale() as AppLocale;
  const { event: e, refresh } = api;
  const { track } = useSaver();
  const [f, setF] = useState({ category: 'venue' as CsExpenseCategory, detail: '', planned: '', paid: '' });
  const [err, setErr] = useState<string | undefined>();
  const money = (c: number) => formatMoneyCents(c, locale);
  const totalPaid = e.expenses.reduce((a, x) => a + (x.paidCents ?? 0), 0);
  const totalPlanned = e.expenses.reduce((a, x) => a + x.plannedCents, 0);

  const markPaid = (x: CsExpense) => track(() => patchCsExpense(e.id, x.id, { paidCents: x.plannedCents })).then((r) => { if (r) refresh(); });
  const remove = (x: CsExpense) => track(() => deleteCsExpense(e.id, x.id)).then(() => refresh());
  const add = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const planned = pesosToCents(f.planned);
    const paid = f.paid.trim() === '' ? undefined : pesosToCents(f.paid);
    if (!f.detail.trim()) return;
    if (planned === null || paid === null) { setErr('—'); return; }
    setErr(undefined);
    const r = await track(() => createCsExpense(e.id, { category: f.category, detail: f.detail.trim(), plannedCents: planned, ...(paid !== undefined ? { paidCents: paid } : {}) }));
    if (r) { setF({ category: f.category, detail: '', planned: '', paid: '' }); refresh(); }
  };

  return (
    <div className="flex flex-col gap-4">
      <H3 first>{t('exTitle')}</H3>
      {e.expenses.length === 0 ? <p className="text-sm text-muted">{t('exEmpty')}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead><tr className="border-b border-border"><Th>{t('exCategory')}</Th><Th>{t('exDetail')}</Th><Th right>{t('exPlanned')}</Th><Th right>{t('exPaid')}</Th><Th /></tr></thead>
            <tbody>
              {e.expenses.map((x) => (
                <tr key={x.id} className="border-b border-border">
                  <Td><b className="font-medium">{t(`cat.${x.category}`)}</b></Td>
                  <Td>{x.detail}</Td>
                  <Td right>{money(x.plannedCents)}</Td>
                  <Td right>
                    {x.paidCents != null ? money(x.paidCents) : <Button variant="secondary" size="sm" onClick={() => markPaid(x)}>{t('exMarkPaid')}</Button>}
                  </Td>
                  <Td><Button variant="secondary" size="sm" aria-label={t('exRemove', { name: x.detail })} onClick={() => remove(x)}>×</Button></Td>
                </tr>
              ))}
              <tr className="font-medium">
                <Td>{t('exTotalPlanned')}</Td><Td /><Td right>{money(totalPlanned)}</Td><Td right>{money(totalPaid)}</Td><Td>{t('exTotalPaid')}</Td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={add} className="flex flex-col gap-3 border border-border bg-surface-2 p-4" aria-label={t('exAdd')}>
        <FormGrid cols={3}>
          <Select label={t('exCategory')} options={CATS.map((c) => ({ value: c, label: t(`cat.${c}`) }))} value={f.category} onChange={(ev) => setF({ ...f, category: ev.target.value as CsExpenseCategory })} />
          <Input label={t('exDetail')} value={f.detail} onChange={(ev) => setF({ ...f, detail: ev.target.value })} />
          <Input label={t('exPlanned')} inputMode="decimal" value={f.planned} error={err} onChange={(ev) => setF({ ...f, planned: ev.target.value })} />
          <Input label={t('exPaid')} inputMode="decimal" value={f.paid} onChange={(ev) => setF({ ...f, paid: ev.target.value })} />
        </FormGrid>
        <div><Button type="submit" size="sm">{t('exAdd')}</Button></div>
      </form>
    </div>
  );
}
