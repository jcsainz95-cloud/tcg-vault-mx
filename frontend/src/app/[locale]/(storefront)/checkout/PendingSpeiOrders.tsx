'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { getOrders } from '@/lib/api';
import { Link } from '@/i18n/navigation';

/**
 * §SPEI — con cuenta y el carrito vacío (recargó, o volvió más tarde): los pedidos vigentes que esperan transferencia, con el
 * camino a sus datos (`/orders/:id`, donde el servidor vuelve a mandar la CLABE mientras sigan `pending`).
 * Sin pedidos o si la lectura falla, no se pinta nada.
 */
export function PendingSpeiOrders({ className = '' }: { className?: string }) {
  const t = useTranslations('checkout.spei');
  const query = useQuery({ queryKey: ['orders'], queryFn: getOrders, retry: false, refetchOnMount: 'always' });
  // SP-2: «vigente» = `pending` + `spei` + plazo sin vencer. ⛔ No depende de `speiAvailable`.
  const pending =
    query.data?.data.filter(
      (o) => o.status === 'pending' && o.paymentMethod === 'spei' && !(Date.parse(o.paymentExpiresAt ?? '') <= Date.now()),
    ) ?? [];
  if (pending.length === 0) return null;

  return (
    <section data-testid="pending-spei-orders" aria-labelledby="pending-spei-title" className={`border-t-2 border-border-strong pt-6 ${className}`}>
      <h2 id="pending-spei-title" className="font-serif text-[22px] leading-tight text-text">
        {t('pendingTitle')}
      </h2>
      <ul className="mt-3">
        {pending.map((o) => (
          <li key={o.id}>
            <Link
              href={`/orders/${o.id}`}
              className="inline-flex min-h-[44px] items-center text-sm text-accent underline underline-offset-4 [overflow-wrap:anywhere] hover:text-text"
            >
              {t('pendingLink', { order: o.orderNumber ?? o.id })}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
