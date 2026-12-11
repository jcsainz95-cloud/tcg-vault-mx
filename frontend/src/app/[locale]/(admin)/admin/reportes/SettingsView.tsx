'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { putReportSettings } from '@/lib/api';
import { asApiError } from '@/lib/api-client';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { QueryState } from '@/components/ui/QueryState';
import { Link } from '@/i18n/navigation';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { decimalTimes100, times100ToDecimal } from '@/lib/reports/format';
import { centsToPesosInput, pesosToCentsOrNull } from '@/lib/money-input';
import { useReportSettings } from '@/components/reports/hooks';
import { JUNTA_SECTION_IDS, type JuntaSectionId, type ReportSettingsPatch, type ReportSettingsValues } from '@/types/reports-a';

type Form = { attention: string; marginDrop: string; minMargin: string; goal: string; idleDays: string; ranking: string; sections: JuntaSectionId[] };

const fromSettings = (s: Partial<ReportSettingsValues>): Form => ({
  attention: s.attentionBps != null ? times100ToDecimal(s.attentionBps) : '',
  marginDrop: s.marginDropBps != null ? times100ToDecimal(s.marginDropBps) : '',
  minMargin: s.minMarginBps != null ? times100ToDecimal(s.minMarginBps) : '',
  goal: s.monthlyGoalCents != null ? centsToPesosInput(s.monthlyGoalCents) : '',
  idleDays: s.idleDays != null ? String(s.idleDays) : '',
  ranking: s.rankingSize != null ? String(s.rankingSize) : '',
  sections: s.juntaSections ?? [],
});
const wholeNumber = (v: string): number | null => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);

/**
 * Ajustes de reportes (solo súper-admin; §3): umbral de «Atención», caída de margen, margen mínimo, meta mensual, días de «dinero
 * parado», tamaño del ranking y secciones de la Junta. Se teclea en % / pesos / días; el servidor guarda enteros (bps, centavos) y
 * valida (422 con el campo). `PUT` parcial: solo viaja lo que cambió; «Restablecer» manda `null` (= valor por defecto).
 */
export function SettingsView() {
  const t = useTranslations('admin.reports.settings');
  const tm = useTranslations('admin.modules');
  const tj = useTranslations('admin.reports.kit.sectionNames');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const q = useReportSettings();
  const [form, setForm] = useState<Form | null>(null);
  const [msg, setMsg] = useState<'saved' | 'unchanged' | null>(null);
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const stamp = q.data ? JSON.stringify(q.data.settings) : '';
  useEffect(() => {
    if (q.data) setForm(fromSettings(q.data.settings));
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps -- se recarga cuando el servidor cambia los valores
  const save = useMutation({
    mutationFn: (patch: ReportSettingsPatch) => putReportSettings(patch),
    onSuccess: () => {
      setFieldErr(null);
      setMsg('saved');
      void qc.invalidateQueries({ queryKey: ['report-settings'] });
      void qc.invalidateQueries({ queryKey: ['report-headline'] });
    },
    onError: (e) => {
      const d = asApiError(e)?.details as { field?: string } | undefined;
      setFieldErr(d?.field ?? (e as { details?: { field?: string } }).details?.field ?? 'generic');
      setMsg(null);
    },
  });
  if (!form) return <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}><span /></QueryState>;
  const cur = q.data!.settings;
  const def = q.data!.defaults;
  const set = (k: keyof Form, v: string) => setForm({ ...form, [k]: v });

  /** Solo lo que cambió; vacío = defecto (`null`). Entrada inválida ⇒ se manda tal cual para que el servidor diga el campo (422). */
  function patch(): ReportSettingsPatch {
    const p: ReportSettingsPatch = {};
    const cmp = <K extends keyof ReportSettingsValues>(key: K, next: ReportSettingsValues[K] | null) => {
      if (JSON.stringify(next ?? def[key] ?? null) !== JSON.stringify(cur[key] ?? null)) p[key] = next as never;
    };
    const pct = (v: string) => (v.trim() === '' ? null : decimalTimes100(v) ?? -1);
    const whole = (v: string) => (v.trim() === '' ? null : wholeNumber(v) ?? -1);
    cmp('attentionBps', pct(form!.attention));
    cmp('marginDropBps', pct(form!.marginDrop));
    cmp('minMarginBps', pct(form!.minMargin));
    cmp('monthlyGoalCents', form!.goal.trim() === '' ? null : (pesosToCentsOrNull(form!.goal) ?? -1));
    cmp('idleDays', whole(form!.idleDays));
    cmp('rankingSize', whole(form!.ranking));
    cmp('juntaSections', form!.sections);
    return p;
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = patch();
    if (Object.keys(p).length === 0) return setMsg('unchanged');
    setMsg(null);
    save.mutate(p);
  }
  const hidden = JUNTA_SECTION_IDS.filter((id) => !form.sections.includes(id));
  const move = (i: number, d: -1 | 1) => {
    const s = [...form.sections];
    [s[i], s[i + d]] = [s[i + d], s[i]];
    setForm({ ...form, sections: s });
  };
  const err = (field: string) => (fieldErr === field ? t('invalid') : undefined);
  const hint = (txt: string) => <span className="text-xs text-muted">{txt}</span>;

  return (
    <div className="flex flex-col gap-6" data-testid="report-settings">
      <div className="flex flex-col gap-2">
        <nav aria-label="breadcrumb" className="text-xs text-muted"><Link href="/admin/reportes" className="underline">{tm('reportsBoard')}</Link> › {t('title')}</nav>
        <h1 className="font-serif text-[34px] leading-tight">{t('title')}</h1>
        <p className="max-w-2xl text-sm text-muted">{t('intro')}</p>
      </div>
      {msg === 'saved' && <Banner variant="success" role="status">{t('saved')}</Banner>}
      {msg === 'unchanged' && <Banner variant="info" role="status">{t('unchanged')}</Banner>}
      {fieldErr && <Banner variant="danger" role="alert">{fieldErr === 'generic' ? t('invalid') : t('invalidField', { field: t(`fields.${fieldErr}`) })}</Banner>}
      <form onSubmit={submit} className="flex max-w-2xl flex-col gap-5" noValidate>
        <div className="flex flex-col gap-1">
          <Input label={t('fields.attentionBps')} inputMode="decimal" value={form.attention} onChange={(e) => set('attention', e.target.value)} error={err('attentionBps')} />
          {hint(t('hints.attentionBps', { def: def.attentionBps != null ? times100ToDecimal(def.attentionBps) : '' }))}
        </div>
        <div className="flex flex-col gap-1">
          <Input label={t('fields.marginDropBps')} inputMode="decimal" value={form.marginDrop} onChange={(e) => set('marginDrop', e.target.value)} error={err('marginDropBps')} />
          {hint(t('hints.marginDropBps', { def: def.marginDropBps != null ? times100ToDecimal(def.marginDropBps) : '' }))}
        </div>
        <div className="flex flex-col gap-1">
          <Input label={t('fields.minMarginBps')} inputMode="decimal" value={form.minMargin} onChange={(e) => set('minMargin', e.target.value)} error={err('minMarginBps')} />
          {hint(t('hints.minMarginBps'))}
        </div>
        <div className="flex flex-col gap-1">
          <Input label={t('fields.monthlyGoalCents')} inputMode="decimal" value={form.goal} onChange={(e) => set('goal', e.target.value)} error={err('monthlyGoalCents')} />
          {hint(cur.monthlyGoalCents != null ? t('hints.goalNow', { amount: formatMoneyCents(cur.monthlyGoalCents, locale) }) : t('hints.monthlyGoalCents'))}
        </div>
        <div className="flex flex-col gap-1">
          <Input label={t('fields.idleDays')} inputMode="numeric" value={form.idleDays} onChange={(e) => set('idleDays', e.target.value)} error={err('idleDays')} />
          {hint(t('hints.idleDays', { def: def.idleDays ?? '' }))}
        </div>
        <div className="flex flex-col gap-1">
          <Input label={t('fields.rankingSize')} inputMode="numeric" value={form.ranking} onChange={(e) => set('ranking', e.target.value)} error={err('rankingSize')} />
          {hint(t('hints.rankingSize', { def: def.rankingSize ?? '' }))}
        </div>

        <fieldset className="flex flex-col gap-2 border border-border p-3" data-testid="junta-sections-field">
          <legend className="px-1 text-sm font-medium">{t('fields.juntaSections')}</legend>
          <p className="text-xs text-muted">{t('hints.juntaSections')}</p>
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
            {form.sections.map((id, i) => (
              <li key={id} className="flex items-center gap-2 border-b border-border py-1 text-sm">
                <span className="flex-1">{tj(id)}</span>
                <Button type="button" size="sm" variant="secondary" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('moveUp', { name: tj(id) })}>↑</Button>
                <Button type="button" size="sm" variant="secondary" disabled={i === form.sections.length - 1} onClick={() => move(i, 1)} aria-label={t('moveDown', { name: tj(id) })}>↓</Button>
                <Button type="button" size="sm" variant="secondary" onClick={() => setForm({ ...form, sections: form.sections.filter((x) => x !== id) })}>{t('hide')}</Button>
              </li>
            ))}
          </ol>
          {hidden.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">{t('hidden')}</span>
              {hidden.map((id) => (
                <Button key={id} type="button" size="sm" variant="secondary" onClick={() => setForm({ ...form, sections: [...form.sections, id] })}>{t('show', { name: tj(id) })}</Button>
              ))}
            </div>
          )}
        </fieldset>
        <div className="flex gap-3">
          <Button type="submit" loading={save.isPending}>{t('save')}</Button>
        </div>
      </form>
    </div>
  );
}
