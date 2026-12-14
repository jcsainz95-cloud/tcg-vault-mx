'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { getAdminVaultAccessories } from '@/lib/api/vault-accessories';
import { QueryState } from '@/components/ui/QueryState';
import { AccessoryPhoto } from '@/components/domain/accessories/AccessoryPhoto';

/**
 * §BOVEDA-WA-ACC 2.5 / BWA-24 — pestaña «Accesorios» de la ficha staff (`GET /admin/vaults/:userId/accessories`).
 * Solo unidades: ⛔ sin precio ni valuación. La foto la manda el servidor (`photo.thumbUrl`).
 */
export function VaultAccessoriesAdminPanel({ userId }: { userId: string }) {
  const t = useTranslations('admin.vaults.accessories');
  const ta = useTranslations('accessories');
  const q = useQuery({ queryKey: ['admin-vault-accessories', userId], queryFn: () => getAdminVaultAccessories(userId) });
  const rows = q.data?.data ?? [];
  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      <section data-testid="admin-vault-accessories" aria-label={t('title')}>
        {rows.length === 0 ? (
          <p data-testid="admin-vault-accessories-empty" className="max-w-xl text-[15px] leading-relaxed text-muted">
            {t('empty')}
          </p>
        ) : (
          <ul className="min-w-0">
            {rows.map((a) => (
              <li key={a.accessoryId} data-testid={`admin-vault-accessory-${a.accessoryId}`} className="flex min-w-0 items-start gap-4 border-t border-border py-4">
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
        )}
      </section>
    </QueryState>
  );
}
