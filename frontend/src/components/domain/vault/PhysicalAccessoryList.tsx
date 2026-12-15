'use client';

import { useTranslations } from 'next-intl';
import { AccessoryPhoto } from '@/components/domain/accessories/AccessoryPhoto';
import type { CustomerPhysicalAccessoryItemDTO, PhysicalAccessoryItemDTO } from '@/types/contract';

const STATES = [
  ['custody', 'custodyQty'],
  ['pending', 'pendingQty'],
  ['missing', 'missingQty'],
  ['inWithdrawal', 'inWithdrawalQty'],
] as const;

/**
 * §BOVEDA-WA-ACC_3 §3.1 / _4 §4.4: accesorios y energías de «Qué debe haber». UNA pieza para el panel y para «Mi bóveda»
 * (espejo): mismas filas, mismas unidades, mismos estados. Pinta lo que manda el servidor, en su orden; ⛔ no calcula
 * `totalQty` ni reordena. El paquete de energías no es fila: solo se nombra en la referencia del pedido.
 */
export function PhysicalAccessoryList({
  items,
  testId,
  hideMissing = false,
}: {
  items: (PhysicalAccessoryItemDTO | CustomerPhysicalAccessoryItemDTO)[];
  testId: string;
  /** `_4` §4.1 (excepción del dueño): el cliente NO ve «faltante»; el panel sí (default). */
  hideMissing?: boolean;
}) {
  const t = useTranslations('mirror.accessories');
  const ta = useTranslations('accessories');
  if (items.length === 0) return null;
  return (
    <ul data-testid={testId} aria-label={t('title')} className="min-w-0">
      {items.map((a) => {
        const bundles = Array.from(new Set(a.orderRefs.map((r) => r.bundleDeckName).filter((x): x is string => !!x)));
        const orders = Array.from(new Set(a.orderRefs.map((r) => r.orderNumber ?? r.orderId)));
        return (
          <li key={a.accessoryId} data-testid={`${testId}-${a.accessoryId}`} data-accessory-id={a.accessoryId} className="flex min-w-0 items-start gap-4 border-t border-border py-4 first:border-t-0">
            <AccessoryPhoto src={a.photo?.thumbUrl ?? null} alt="" fallbackText={a.name} className="h-14 w-14 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="break-words font-serif text-[16px] leading-tight text-text">{a.name}</p>
              <p className="mt-1 font-mono text-[11px] text-muted">{ta(`category.${a.category}`)}</p>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {STATES.filter(([key]) => !(hideMissing && key === 'missing')).map(([key, field]) =>
                  ((a as Partial<PhysicalAccessoryItemDTO>)[field] ?? 0) > 0 ? (
                    <li key={key} data-state={key} data-qty={(a as Partial<PhysicalAccessoryItemDTO>)[field]} className={key === 'missing' ? 'font-medium text-accent' : 'text-text'}>
                      <span className="tabular">{(a as Partial<PhysicalAccessoryItemDTO>)[field]}</span> {t(`state.${key}`)}
                    </li>
                  ) : null,
                )}
              </ul>
              {(orders.length > 0 || bundles.length > 0) && (
                <p className="mt-1 break-words font-mono text-[11px] text-muted">
                  {orders.length > 0 && t('fromOrders', { orders: orders.join(', ') })}
                  {bundles.length > 0 && ` · ${bundles.map((b) => t('fromBundle', { deck: b })).join(' · ')}`}
                </p>
              )}
            </div>
            <span className="tabular shrink-0 font-mono text-sm text-text" data-testid="accessory-total">
              {t('units', { count: a.totalQty })}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
