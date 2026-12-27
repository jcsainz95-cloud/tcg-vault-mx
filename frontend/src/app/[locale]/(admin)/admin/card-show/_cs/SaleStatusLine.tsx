'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { cn } from '@/lib/cn';
import { shortDate } from './shared';
import type { SaleStatus } from './sale-status';

/** Estado de venta en texto (nunca solo color). */
export function SaleStatusLine({ status, testId }: { status: SaleStatus; testId: string }) {
  const t = useTranslations('admin.csx.sale');
  const locale = useLocale() as AppLocale;
  const text = status.selling
    ? t('selling')
    : t('notSelling', { reason: t(`reason.${status.reason === 'notOpenYet' && !status.openAt ? 'other' : status.reason}`, { date: shortDate(status.openAt, locale) }) });
  return (
    <p data-testid={testId} className={cn('border-l-2 pl-3 text-sm text-text', status.selling ? 'border-text font-medium' : 'border-accent')}>
      {text}
    </p>
  );
}
