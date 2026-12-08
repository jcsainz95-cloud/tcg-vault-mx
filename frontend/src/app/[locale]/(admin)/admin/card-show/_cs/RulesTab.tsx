'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { getCsSummary, type CsRule } from '@/lib/api/card-show-events';
import type { EditorApi } from './EventEditor';
import { Checklist } from './Checklist';
import { CheckField, H3, TextField } from './shared';

export function RulesTab({ api }: { api: EditorApi }) {
  const t = useTranslations('admin.csx.ed');
  const { event: e, patch } = api;
  const rules = e.rulesJson ?? [];
  const summary = useQuery({ queryKey: ['cs-summary', e.id], queryFn: () => getCsSummary(e.id), retry: false });
  const set = (i: number, p: Partial<CsRule>) => patch({ rulesJson: rules.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <H3 first>{t('rTitle')}</H3>
        {rules.length === 0 && <p className="text-sm text-muted">{t('rEmpty')}</p>}
        {rules.map((r, i) => (
          <div key={i} className="flex flex-col gap-2 border border-border p-4">
            <TextField label={t('rQ')} value={r.q} onCommit={(v) => set(i, { q: v })} />
            <TextField label={t('rA')} value={r.a} onCommit={(v) => set(i, { a: v })} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CheckField label={t('rVisible')} checked={r.visible} onChange={(v) => set(i, { visible: v })} />
              <Button variant="secondary" size="sm" onClick={() => patch({ rulesJson: rules.filter((_, j) => j !== i) })}>{t('rRemove', { n: i + 1 })}</Button>
            </div>
          </div>
        ))}
        <div><Button variant="secondary" size="sm" onClick={() => patch({ rulesJson: [...rules, { q: t('rNewQ'), a: t('rNewA'), visible: true }] })}>{t('rAdd')}</Button></div>
      </section>
      {summary.data && <Checklist items={summary.data.checklist} />}
    </div>
  );
}
