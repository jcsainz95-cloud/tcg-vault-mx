'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatAge, formatCount } from '@/lib/format';
import type { PickingListSummaryDTO } from '@/types/contract';
import { HBars } from './charts/Bars';
import { QuestionSection } from './QuestionSection';
import { SeriesTable } from './SeriesTable';

type Q = { isLoading: boolean; isError: boolean; error?: unknown; refetch: () => unknown; data?: PickingListSummaryDTO };

/**
 * «¿Qué urge hoy?»: las colas de hoy en UNIDADES (`picking-list/summary`) con su antigüedad. Sin importes (lo ve el operador).
 * La antigüedad se formatea desde la fecha del servidor (`formatAge`, trunca); nada se recalcula.
 */
export function QueueBars({ id, picking, href }: { id: string; picking: Q; href?: string }) {
  const t = useTranslations('admin.reports.kit.queues');
  const tk = useTranslations('admin.reports.kit');
  const locale = useLocale() as AppLocale;
  const d = picking.data;
  const rows = d
    ? [
        { id: 'ship', label: t('ship'), n: d.ship, age: formatAge(d.oldestRequestedAt, locale), overdue: 0 },
        { id: 'vault', label: t('vault'), n: d.vault, age: '', overdue: 0 },
        { id: 'toReplace', label: t('toReplace'), n: d.toReplace, age: formatAge(d.oldestOpenCaseAt, locale), overdue: d.toReplaceOverdue },
        { id: 'stuckRefunds', label: t('stuckRefunds'), n: d.stuckRefunds, age: '', overdue: 0 },
      ]
    : [];
  return (
    <QuestionSection
      id={id}
      kicker={t('kicker')}
      question={t('q')}
      answer={d ? (d.toReplaceOverdue > 0 ? t('overdueAnswer', { count: d.toReplaceOverdue }) : t('clearAnswer')) : undefined}
      href={href ?? '/admin/reportes/operacion'}
      hrefLabel={tk('seeOps')}
      queries={[picking]}
      table={<SeriesTable caption={t('q')} head={[t('queue'), t('count'), t('oldest')]} rows={rows.map((r) => [r.label, formatCount(r.n, locale), r.age || '—'])} />}
    >
      <div className="flex flex-col gap-3">
        <HBars
          ariaLabel={t('aria', { ship: d?.ship ?? 0, vault: d?.vault ?? 0, toReplace: d?.toReplace ?? 0, overdue: d?.toReplaceOverdue ?? 0 })}
          rows={rows.map((r) => ({ id: r.id, label: r.label, sub: r.age ? t('oldestAge', { age: r.age }) : undefined, value: r.n, text: formatCount(r.n, locale), tone: r.overdue > 0 ? 'attention' : 'ink' }))}
        />
        {d && d.toReplaceOverdue > 0 && (
          <p><span data-testid="overdue-tag" className="border border-accent px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-label text-accent">{t('overdueTag', { count: d.toReplaceOverdue })}</span></p>
        )}
      </div>
    </QuestionSection>
  );
}
