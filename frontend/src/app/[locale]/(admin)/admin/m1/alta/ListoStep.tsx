'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { useState } from 'react';
import { ConfirmClear } from './ConfirmClear';
import { useErrorText } from './use-error-text';
import { useVersionLabels } from './use-labels';
import { folioRange, type DoneEntry, type LotLine } from './lot';

export function ListoStep({
  done,
  failed,
  superAdmin,
  pending,
  onFix,
  onClear,
  onNew,
}: {
  done: DoneEntry[];
  failed: LotLine[];
  superAdmin: boolean;
  /** Líneas que siguen en el lote (p. ej. aportación sin precio): «Armar otro lote» no las borra. */
  pending: number;
  onFix: (lineId: string) => void;
  onClear: () => void;
  onNew: () => void;
}) {
  const t = useTranslations('admin.lot');
  const tm = useTranslations('admin.m1');
  const errorText = useErrorText();
  const { lineName } = useVersionLabels();
  const [confirming, setConfirming] = useState(false);
  const pieces = done.reduce((n, d) => n + d.folios.length, 0);

  function status(d: DoneEntry) {
    if (d.publishedCount >= d.folios.length) return { ok: true, text: t('onSale') };
    // AL-15: el freno por costo es cosa del dueño; al operador se le dice solo que queda pendiente.
    const reason = d.unpublishedReason === 'cost_floor' && !superAdmin ? 'pending' : (d.unpublishedReason ?? 'pending');
    const text = t('notPublished', { reason: t(`reason.${reason}`) });
    return { ok: false, text: d.publishedCount > 0 ? `${t('partialOnSale', { n: d.publishedCount, total: d.folios.length })} ${text}` : text };
  }

  return (
    <div className="flex flex-col gap-5">
      <h2 className="font-serif text-3xl text-text [@container_(min-width:860px)]:text-4xl">{t('doneTitle', { count: pieces })}</h2>
      <ul aria-label={t('doneList')} className="flex flex-col">
        {done.map((d) => {
          const range = folioRange(d.folios);
          const s = status(d);
          return (
            <li key={d.lineId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-2 text-sm">
              <span className="min-w-0">
                <strong lang="en">{d.name}</strong>
                {d.label && <span className="text-muted"> · {lineName(d.label)}</span>}
                <span className="font-mono text-muted"> · {range ? t('folioRange', range) : d.folios.join(', ')}</span>
              </span>
              <span className={s.ok ? 'font-bold text-success' : 'text-text'}>{s.text}</span>
            </li>
          );
        })}
      </ul>

      {failed.length > 0 ? (
        <>
          <section role="alert" className="flex flex-col gap-2 border border-accent p-3 text-sm">
            <p>
              <strong>{t('failuresTitle')}</strong> {t('failuresRest')}
            </p>
            <ul className="flex flex-col gap-2">
              {failed.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong lang="en">{l.card.name}</strong>
                    {': '}
                    {l.failure!.code === 'NOT_SENT' ? t('notSent') : t('failed', { reason: errorText(l.failure!.code, l.failure!.message) })}
                  </span>
                  <Button size="sm" variant="secondary" aria-label={t('fixCard', { name: l.card.name })} onClick={() => onFix(l.id)}>
                    {t('fix')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
          <div className="flex flex-wrap gap-3">
            <Button className="min-h-11" onClick={() => onFix(failed[0].id)}>
              {t('fix')}
            </Button>
            <Button className="min-h-11" variant="secondary" onClick={() => setConfirming(true)}>
              {tm('batchClear')}
            </Button>
          </div>
          {confirming && <ConfirmClear onYes={onClear} onNo={() => setConfirming(false)} />}
        </>
      ) : (
        <>
          {pending > 0 && <p className="text-sm text-text">{t('stillInLot', { count: pending })}</p>}
          <Button className="min-h-11 self-start" onClick={onNew}>
            {t('newLot')}
          </Button>
        </>
      )}
    </div>
  );
}
