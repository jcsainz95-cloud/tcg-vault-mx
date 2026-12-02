'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '@/lib/api-client';
import { runImageRepair } from '@/lib/api/catalog-image-repair';
import type { ImageRepairStatus } from '@/types/contract';

/** §IMAGENES-REPARA — aviso de imágenes faltantes junto al de acabados. `null`/ausente ⇒ nada. 429 ⇒ «espera N min». */
export function ImageRepairNotice({ report }: { report: ImageRepairStatus | null | undefined }) {
  const t = useTranslations('admin.m2.catalog.imageRepair');
  const format = useFormatter();
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: runImageRepair,
    onSettled: () => qc.invalidateQueries({ queryKey: ['catalog-sync-status'] }),
  });
  if (!report) return null;
  const sets = report.sets.filter((s) => s.missing > 0).slice(0, 5);

  let feedback: { text: string; alert: boolean } | null = null;
  if (run.error) {
    const e = run.error;
    if (e instanceof ApiClientError && e.status === 429) {
      const secs = Number(e.details?.retryAfterSeconds ?? e.retryAfter);
      const minutes = Math.max(1, Math.ceil((Number.isFinite(secs) ? secs : 600) / 60));
      feedback = { text: t('wait', { minutes }), alert: false };
    } else feedback = { text: t('error'), alert: true };
  } else if (run.data) {
    const s = run.data.skipped;
    if (s === 'upstream') feedback = { text: t('skippedUpstream'), alert: true };
    else feedback = { text: s === 'disabled' ? t('skippedDisabled') : s === 'running' ? t('skippedRunning') : t('done'), alert: false };
  }

  return (
    <section aria-label={t('title')} className="border border-border p-3" data-testid="image-repair">
      <p className="text-sm text-text" data-testid="image-repair-summary">
        <strong>{t('title')}.</strong> {t('summary', { repaired: report.imagesRepaired, missing: report.imagesMissing })}
      </p>
      <p className="mt-0.5 text-[12px] text-muted">
        {t('lastRun', { when: format.dateTime(new Date(report.lastRunAt), { dateStyle: 'short', timeStyle: 'short' }) })}
      </p>
      {report.capped && <p className="mt-1 text-[13px] text-muted">{t('capped')}</p>}
      {sets.length > 0 && (
        <>
          <p className="mt-2 text-[13px] text-muted">{t('setsLead')}</p>
          <ul className="mt-1 list-disc pl-5 text-[13px] text-text" data-testid="image-repair-sets">
            {sets.map((s) => (
              <li key={s.setId}>{t('setRow', { name: s.name, missing: s.missing })}</li>
            ))}
          </ul>
        </>
      )}
      <button
        type="button"
        onClick={() => run.mutate()}
        disabled={run.isPending}
        className="mt-2 border border-border-strong px-3 py-1.5 text-[13px] text-text focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
      >
        {run.isPending ? t('running') : t('run')}
      </button>
      {feedback && (
        <p className="mt-1 text-[13px] text-muted" role={feedback.alert ? 'alert' : 'status'} data-testid="image-repair-feedback">
          {feedback.text}
        </p>
      )}
    </section>
  );
}
