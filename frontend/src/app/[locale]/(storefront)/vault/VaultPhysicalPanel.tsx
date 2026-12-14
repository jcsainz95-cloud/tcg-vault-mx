'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { getVaultPhysicalInventory } from '@/lib/api';
import { QueryState } from '@/components/ui/QueryState';
import { CardImage } from '@/components/ui/CardImage';
import { PhysicalAccessoryList } from '@/components/domain/vault/PhysicalAccessoryList';
import type { CustomerPhysicalState, CustomerVaultPhysicalInventoryDTO } from '@/types/contract';

/** Mismo orden de grupos que el panel (anomalías primero), sin `unlocated` (el cliente lo ve en su cajón). */
export const CUSTOMER_GROUP_ORDER: CustomerPhysicalState[] = ['missing', 'in_drawer', 'pending_placement', 'in_withdrawal'];
const COUNT_KEY = { missing: 'missing', in_drawer: 'inDrawer', pending_placement: 'pendingPlacement', in_withdrawal: 'inWithdrawal' } as const;

/**
 * §BOVEDA-WA-ACC_4 §4.4: «Mi bóveda» muestra lo MISMO que «Qué debe haber» del panel (`GET /vault/physical-inventory`):
 * cartas y accesorios con su estado y cantidad. ⛔ Sin ubicación física ni folio (el servidor no los manda).
 */
export function VaultPhysicalPanel() {
  const q = useQuery({ queryKey: ['vault-physical'], queryFn: getVaultPhysicalInventory });
  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
      {q.data && <Body data={q.data} />}
    </QueryState>
  );
}

function Body({ data }: { data: CustomerVaultPhysicalInventoryDTO }) {
  const t = useTranslations('mirror.vault');
  const tm = useTranslations('mirror.accessories');
  const tShip = useTranslations('mirror.vault.shipment');
  const { counts } = data;
  const empty = data.items.length === 0 && data.accessoryItems.length === 0;
  return (
    <section data-testid="vault-physical" aria-label={t('title')}>
      <h2 className="font-serif text-[22px] text-text">{t('title')}</h2>
      <p className="mt-2 max-w-xl text-sm text-muted">{t('help')}</p>
      {empty ? (
        <p data-testid="vault-physical-empty" className="mt-4 text-[15px] text-muted">{t('empty')}</p>
      ) : (
        <>
          <dl aria-label={t('counts.label')} data-testid="vault-physical-counts" className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-sm text-text">
            {CUSTOMER_GROUP_ORDER.map((g) => {
              const n = counts[COUNT_KEY[g]];
              return (
                <div key={g} className="flex flex-row-reverse gap-1" data-count={g}>
                  <dt>{t(`counts.${COUNT_KEY[g]}`, { count: n })}</dt>
                  <dd className="tabular">{n}</dd>
                </div>
              );
            })}
            <div className="flex flex-row-reverse gap-1" data-count="total">
              <dt>{t('counts.total', { count: counts.total })}</dt>
              <dd className="tabular">{counts.total}</dd>
            </div>
          </dl>
          {counts.accessories && counts.accessories.total > 0 && (
            <p className="mt-1 text-sm text-muted" data-testid="vault-physical-counts-accessories">
              {tm('includedInCounts', { count: counts.accessories.total })}
            </p>
          )}
          {CUSTOMER_GROUP_ORDER.map((g) => {
            const rows = data.items.filter((i) => i.physical.state === g);
            if (rows.length === 0) return null;
            return (
              <section key={g} data-testid={`vault-physical-group-${g}`} aria-label={t(`state.${g}`)} className="mt-6">
                <h3 className={`font-mono text-[11px] uppercase tracking-label ${g === 'missing' ? 'text-accent' : 'text-text'}`}>
                  {t(`state.${g}`)} ({rows.length})
                </h3>
                <ul className="mt-2">
                  {rows.map((i, idx) => (
                    <li key={idx} data-state={g} data-qty={1} className="flex items-center gap-4 border-t border-border py-3 first:border-t-0">
                      <div className="w-10 shrink-0">
                        <CardImage src={i.card.imageSmallUrl} alt={i.card.name} className="p-1" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span lang="en" className="text-[15px] text-text">{i.card.name}</span>
                        <p lang="en" className="font-mono text-[11px] text-muted">
                          {[i.card.setName, i.card.conditionLabel].filter(Boolean).join(' · ')}
                        </p>
                        {i.physical.state === 'in_withdrawal' && i.physical.shipmentStatus && (
                          <p className="font-mono text-[11px] text-muted">{tShip(i.physical.shipmentStatus)}</p>
                        )}
                        {i.physical.state === 'pending_placement' && i.physical.prepared && (
                          <p className="font-mono text-[11px] text-muted">{t('prepared')}</p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {data.accessoryItems.length > 0 && (
            <section data-testid="vault-physical-accessories-section" aria-label={tm('title')} className="mt-6">
              <h3 className="font-mono text-[11px] uppercase tracking-label text-text">
                {tm('title')} ({data.accessoryItems.length})
              </h3>
              <div className="mt-2">
                <PhysicalAccessoryList items={data.accessoryItems} testId="vault-physical-accessories" />
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}
