'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { getVaultAccessories } from '@/lib/api';
import { QueryState } from '@/components/ui/QueryState';
import { AccessoryPhoto } from '@/components/domain/accessories/AccessoryPhoto';

/**
 * §BOVEDA-WA-ACC 2.5: accesorios y energías en custodia (`GET /vault/accessories`). Solo unidades:
 * ⛔ sin precio ni valuación (no suman al valor de la bóveda). Se retiran junto con las cartas.
 */
export function VaultAccessoriesPanel() {
  const t = useTranslations('vault.accessories');
  const ta = useTranslations('accessories');
  const q = useQuery({ queryKey: ['vault-accessories'], queryFn: getVaultAccessories });
  const rows = q.data?.data ?? [];
  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      <section data-testid="vault-accessories" aria-label={t('title')}>
        <h2 className="font-serif text-[22px] text-text">{t('title')}</h2>
        {rows.length === 0 ? (
          <p data-testid="vault-accessories-empty" className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
            {t('empty')}
          </p>
        ) : (
          <>
            <ul className="mt-4 min-w-0">
              {rows.map((a) => (
                <li key={a.accessoryId} data-testid={`vault-accessory-${a.accessoryId}`} className="flex min-w-0 items-start gap-4 border-t border-border py-4">
                  <AccessoryPhoto src={a.photo?.thumbUrl ?? null} alt="" fallbackText={a.name} className="h-16 w-16 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-serif text-[17px] leading-tight text-text">{a.name}</p>
                    <p className="mt-1 font-mono text-[11px] text-muted">{ta(`category.${a.category}`)}</p>
                    {a.lines.length > 0 && (
                      <p className="mt-1 break-words font-mono text-[11px] text-muted">
                        {t('fromOrders', { orders: a.lines.map((l) => l.orderNumber ?? l.orderId).join(', ') })}
                      </p>
                    )}
                  </div>
                  <span className="tabular shrink-0 font-mono text-sm text-text">{t('units', { units: a.units })}</span>
                </li>
              ))}
            </ul>
            <Link
              href="/shipments"
              className="mt-6 inline-flex min-h-[44px] items-center border border-text px-6 text-[11px] font-medium uppercase tracking-label text-text hover:bg-text hover:text-primary-fg"
            >
              {t('withdrawCta')}
            </Link>
          </>
        )}
      </section>
    </QueryState>
  );
}
