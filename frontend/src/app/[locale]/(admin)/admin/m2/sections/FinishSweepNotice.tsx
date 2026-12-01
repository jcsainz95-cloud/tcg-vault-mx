'use client';

import { useFormatter, useTranslations } from 'next-intl';
import type { FinishSweepReport } from '@/types/contract';

/**
 * §ACABADO-CORRIGE.6 — línea del barrido diario de acabados, junto al aviso de cartas sin precio ligado.
 * Solo lectura: el servidor ya corrigió lo corregible; aquí se cuenta qué se arregló y qué quedó, con su motivo.
 * Ausente (servidor anterior) ⇒ nada. Sin botón: no hay cola humana.
 */
export function FinishSweepNotice({ report }: { report: FinishSweepReport | null | undefined }) {
  const t = useTranslations('admin.m2.catalog.finishSweep');
  const tFin = useTranslations('finish');
  const format = useFormatter();
  if (!report) return null;
  const tf = t as unknown as ((k: string, v?: Record<string, unknown>) => string) & { has: (k: string) => boolean };
  const notFixed = report.excluded.reduce((n, e) => n + e.count, 0);
  // `movement:<motivo>` (sale, settle, refund_return…) ⇒ un solo texto por prefijo.
  const reason = (r: string) => {
    const key = r.startsWith('movement:') ? 'movement' : r;
    return tf.has(`reason.${key}`) ? tf(`reason.${key}`) : tf('reason.other');
  };
  // Códigos de acabado → texto traducido (`finish.*`); un código desconocido se muestra tal cual.
  const tfin = tFin as unknown as ((k: string) => string) & { has: (k: string) => boolean };
  const finishLabel = (code: string) => (tfin.has(code) ? tfin(code) : code);
  const outcome = (o: string) => (o === 'corrected' ? t('outcome.corrected') : t('outcome.skipped'));
  const shown = report.excluded.filter((e) => e.count > 0);
  const examples = (report.examples ?? []).slice(0, 20);

  return (
    <section aria-label={t('title')} className="border border-border p-3" data-testid="finish-sweep">
      <p className="text-sm text-text" data-testid="finish-sweep-summary">
        <strong>{t('title')}.</strong> {t('summary', { corrected: report.corrected, notFixed })}
      </p>
      {report.lastRunAt ? (
        <p className="mt-0.5 text-[12px] text-muted">
          {t('lastRun', { when: format.dateTime(new Date(report.lastRunAt), { dateStyle: 'short', timeStyle: 'short' }) })}
        </p>
      ) : (
        <p className="mt-0.5 text-[12px] text-muted">{t('never')}</p>
      )}
      {shown.length > 0 ? (
        <>
          <p className="mt-2 text-[13px] text-muted">{t('lead')}</p>
          <ul className="mt-1 list-disc pl-5 text-[13px] text-text" data-testid="finish-sweep-reasons">
            {shown.map((e) => (
              <li key={e.reason}>{t('reasonCount', { count: e.count, reason: reason(e.reason) })}</li>
            ))}
          </ul>
        </>
      ) : (
        report.lastRunAt && report.corrected === 0 && <p className="mt-1 text-[13px] text-muted">{t('allGood')}</p>
      )}
      {examples.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[12px] text-muted focus-visible:outline focus-visible:outline-2">{t('examplesTitle')}</summary>
          <ul className="mt-1 flex flex-col gap-0.5 text-[12px] text-muted" data-testid="finish-sweep-examples">
            {examples.map((x) => (
              <li key={x.itemId}>
                {t('example', { folio: x.folio ?? x.itemId, card: x.cardName, from: finishLabel(x.from), to: finishLabel(x.to) })} <span>({outcome(x.outcome)})</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
