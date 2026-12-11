'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Banner } from '@/components/ui/Banner';
import { QueryState } from '@/components/ui/QueryState';
import { formatMoneyCents } from '@/lib/format';
import { getPhotoUsage } from '@/lib/api/photo';
import type { AppLocale } from '@/i18n/routing';

/** Uso y costo de la lectura por foto (FT-30/FT-31). Solo súper-admin. Cifras tal cual las manda el servidor. */
export function UsageView() {
  const t = useTranslations('admin.photo.usage');
  const locale = useLocale() as AppLocale;
  const q = useQuery({ queryKey: ['photo-usage'], queryFn: () => getPhotoUsage() });
  const d = q.data;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-h1 font-bold">{t('title')}</h1>
      <p className="text-sm text-muted">{t('lead')}</p>
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => void q.refetch()}>
        {d && (
          <>
            {!d.aiEnabled && <Banner variant="warning" role="status">{t('aiOff')}</Banner>}
            {d.costAlert?.active && (
              <div data-testid="cost-alert">
              <Banner variant="warning" role="alert">
                {t('costAlert', { today: formatMoneyCents(d.costAlert.todayCostCents, locale), threshold: formatMoneyCents(d.costAlert.thresholdCents, locale) })}
              </Banner>
              </div>
            )}
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="usage-total">
              <div><dt className="eyebrow">{t('shots')}</dt><dd className="font-mono text-xl">{d.total.shots}</dd></div>
              <div><dt className="eyebrow">{t('aiCalls')}</dt><dd className="font-mono text-xl">{d.total.aiCalls}</dd></div>
              <div><dt className="eyebrow">{t('tokens')}</dt><dd className="font-mono text-xl">{d.total.tokensIn} / {d.total.tokensOut}</dd></div>
              <div><dt className="eyebrow">{t('cost')}</dt><dd className="font-mono text-xl">{d.total.costUnknown ? t('costUnknown') : formatMoneyCents(d.total.costCentsMxn, locale)}</dd></div>
            </dl>
            <p className="text-xs text-muted">{t('caps', { user: d.capUser, global: d.capGlobal })}</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-sm">
                <caption className="sr-only">{t('title')}</caption>
                <thead>
                  <tr className="border-b border-border-strong font-mono text-xs uppercase text-muted">
                    <th scope="col" className="py-2 pr-2">{t('day')}</th>
                    <th scope="col" className="py-2 pr-2 text-right">{t('shots')}</th>
                    <th scope="col" className="py-2 pr-2 text-right">{t('aiCalls')}</th>
                    <th scope="col" className="py-2 text-right">{t('cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.days.map((r) => (
                    <tr key={r.date} className="border-b border-border">
                      <th scope="row" className="py-2 pr-2 font-mono font-normal">{r.date}</th>
                      <td className="py-2 pr-2 text-right font-mono">{r.shots}</td>
                      <td className="py-2 pr-2 text-right font-mono">{r.aiCalls}</td>
                      <td className="py-2 text-right font-mono">{r.costUnknown ? t('costUnknown') : formatMoneyCents(r.costCentsMxn, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </QueryState>
      <Link href="/admin/foto" className="text-sm underline">{t('back')}</Link>
    </div>
  );
}
