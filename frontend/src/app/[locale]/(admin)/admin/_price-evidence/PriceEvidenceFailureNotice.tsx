'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { PRICE_EVIDENCE_KEY, getPriceEvidenceHealth } from '@/lib/api/price-evidence';
import { Banner } from '@/components/ui/Banner';
import { cn } from '@/lib/cn';
import { useIsOwner } from '../_owner/useIsOwner';

const EVERY_MS = 5 * 60_000;

/**
 * §EVIDENCIA-L5 regla 4: aviso de «la tienda no puede leer la evidencia de precios», solo dueño (autoriza el
 * servidor). Sin botón de cerrar: se quita cuando `health` responde `null`. Si `health` falla, no se pinta.
 */
export function PriceEvidenceFailureNotice({ withLink = false, className }: { withLink?: boolean; className?: string }) {
  const t = useTranslations('admin.m10.priceEvidence.failure');
  const locale = useLocale();
  const { isOwner } = useIsOwner();
  const health = useQuery({
    queryKey: [...PRICE_EVIDENCE_KEY, 'health'],
    queryFn: () => getPriceEvidenceHealth(),
    enabled: isOwner,
    retry: false,
    refetchInterval: EVERY_MS,
    refetchOnMount: 'always',
  });

  const failure = isOwner && !health.isError ? health.data?.readFailure : null;
  if (!failure) return null;

  const strong = (chunks: React.ReactNode) => <strong className="font-semibold text-text">{chunks}</strong>;
  const when = failure.recordedAt
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(failure.recordedAt))
    : '—';

  return (
    <div className={cn('flex flex-col items-start', className)}>
      <div data-testid="price-evidence-failure">
        <Banner variant="danger" role={failure.now ? 'alert' : 'status'}>
          {failure.now ? t.rich('now', { strong }) : t.rich('recorded', { strong, when })}
        </Banner>
      </div>
      {withLink && (
        <Link
          href="/admin/m10#precios-evidencia"
          className="inline-flex min-h-[44px] items-center pl-4 text-sm font-medium text-text underline underline-offset-2 focus-visible:shadow-focus focus-visible:outline-none"
        >
          {t(failure.now ? 'link' : 'linkView')}
        </Link>
      )}
    </div>
  );
}
