'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { archiveFixedCost, createFixedCost, getFixedCosts, setFixedCostAmount } from '@/lib/api';
import type { AppLocale } from '@/i18n/routing';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { QueryState } from '@/components/ui/QueryState';
import { asApiError } from '@/lib/api-client';
import { todayMx } from '@/lib/reports/period';
import { pesosToCentsOrNull } from '@/lib/money-input';
import { money } from '../m9/salesFormat';

/**
 * Finanzas › «Gastos fijos» (§6.4, única entrada manual del anexo; solo súper-admin). Concepto, monto mensual vigente, «Cambiar
 * desde…» (mes) y «Archivar». Los importes rigen «hasta que cambien»; sin captura el resultado se rotula «antes de gastos fijos».
 */
export function FixedCosts() {
  const t = useTranslations('admin.reports.fixed');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['fixed-costs'], queryFn: getFixedCosts });
  const [err, setErr] = useState<string | null>(null);
  const done = () => {
    setErr(null);
    void qc.invalidateQueries({ queryKey: ['fixed-costs'] });
    void qc.invalidateQueries({ queryKey: ['finance-pnl-lines'] });
    void qc.invalidateQueries({ queryKey: ['report-headline'] });
  };
  const fail = (e: unknown) => {
    const code = asApiError(e)?.code ?? (e as { message?: string }).message ?? '';
    setErr(t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
  };
  const amount = useMutation({ mutationFn: (v: { id: string; monthlyCents: number; effectiveMonth: string }) => setFixedCostAmount(v.id, { monthlyCents: v.monthlyCents, effectiveMonth: v.effectiveMonth }), onSuccess: done, onError: fail });
  const archive = useMutation({ mutationFn: (id: string) => archiveFixedCost(id), onSuccess: done, onError: fail });
  const add = useMutation({ mutationFn: (v: { name: string; monthlyCents: number }) => createFixedCost(v), onSuccess: done, onError: fail });
  const [draft, setDraft] = useState<Record<string, { pesos: string; month: string }>>({});
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  // Foco: al abrir, al diálogo; al cerrarse (Cancelar/Escape/terminar), de vuelta al botón «Archivar» que lo abrió.
  useEffect(() => {
    if (confirmId) dialogRef.current?.focus();
  }, [confirmId]);
  const closeConfirm = () => {
    setConfirmId(null);
    const el = triggerRef.current;
    if (el) requestAnimationFrame(() => el.isConnected && el.focus());
  };
  const [name, setName] = useState('');
  const [newPesos, setNewPesos] = useState('');
  const thisMonth = todayMx().slice(0, 7);
  const d = q.data;

  return (
    <section aria-labelledby="fixed-h" className="flex flex-col gap-4" data-testid="fixed-costs">
      <div className="flex flex-col gap-1">
        <h2 id="fixed-h" className="font-serif text-[22px] leading-tight">{t('title')}</h2>
        <p className="max-w-2xl text-sm text-muted">{t('intro')}</p>
      </div>
      {err && <Banner variant="danger" role="alert">{err}</Banner>}
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
        {d && (
          <>
            <p className="text-sm" data-testid="fixed-summary">
              {d.missingCount > 0 ? t('missing', { n: d.missingCount }) : t('allSet')} · {t('monthTotal', { amount: money(d.monthTotalCents, locale) })}
            </p>
            <ul className="m-0 flex list-none flex-col divide-y divide-border border border-border bg-surface p-0">
              {d.data.map((c) => {
                const v = draft[c.id] ?? { pesos: '', month: thisMonth };
                const cents = pesosToCentsOrNull(v.pesos);
                return (
                  <li key={c.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-4" data-testid={`fixed-${c.id}`}>
                    <div className="min-w-0 sm:w-1/3">
                      <p className="font-medium">{c.name}</p>
                      <p className="text-sm text-muted">{c.currentMonthlyCents == null ? t('pending') : t('current', { amount: money(c.currentMonthlyCents, locale) })}</p>
                    </div>
                    <div className="flex flex-1 flex-wrap items-end gap-2">
                      <Input label={t('amountLabelFor', { name: c.name })} inputMode="decimal" value={v.pesos} onChange={(e) => setDraft((s) => ({ ...s, [c.id]: { ...v, pesos: e.target.value } }))} className="w-32" />
                      <Input label={t('sinceLabelFor', { name: c.name })} type="month" value={v.month} min={thisMonth} onChange={(e) => setDraft((s) => ({ ...s, [c.id]: { ...v, month: e.target.value } }))} className="w-40" />
                      <Button size="sm" aria-label={t('saveFor', { name: c.name })} disabled={cents == null || !v.month} loading={amount.isPending && amount.variables?.id === c.id} onClick={() => cents != null && amount.mutate({ id: c.id, monthlyCents: cents, effectiveMonth: v.month })}>
                        {t('save')}
                      </Button>
                      <Button size="sm" variant="secondary" aria-label={t('archiveFor', { name: c.name })} onClick={(e) => { triggerRef.current = e.currentTarget; setConfirmId(c.id); }}>{t('archive')}</Button>
                    </div>
                    {confirmId === c.id && (
                      <div ref={dialogRef} tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); closeConfirm(); } }} role="alertdialog" aria-label={t('archiveFor', { name: c.name })} className="flex w-full flex-col gap-2 border border-accent p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" data-testid={`fixed-archive-confirm-${c.id}`}>
                        <p className="text-sm">{t('archiveConfirm', { name: c.name })}</p>
                        <div className="flex gap-2">
                          <Button size="sm" loading={archive.isPending && archive.variables === c.id} onClick={() => archive.mutate(c.id, { onSettled: closeConfirm })}>{t('archiveConfirmYes')}</Button>
                          <Button size="sm" variant="secondary" onClick={closeConfirm}>{t('archiveCancel')}</Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <form
              className="flex flex-wrap items-end gap-2 border border-dashed border-border p-3"
              onSubmit={(e) => {
                e.preventDefault();
                const cents = pesosToCentsOrNull(newPesos);
                if (name.trim() && cents != null) add.mutate({ name: name.trim(), monthlyCents: cents }, { onSuccess: () => { setName(''); setNewPesos(''); } });
              }}
            >
              <Input label={t('nameLabel')} value={name} onChange={(e) => setName(e.target.value)} className="w-56" />
              <Input label={t('amountLabel')} inputMode="decimal" value={newPesos} onChange={(e) => setNewPesos(e.target.value)} className="w-32" />
              <Button type="submit" size="sm" variant="secondary" loading={add.isPending} disabled={!name.trim() || pesosToCentsOrNull(newPesos) == null}>{t('add')}</Button>
            </form>
          </>
        )}
      </QueryState>
    </section>
  );
}
