'use client';

import { useTranslations } from 'next-intl';
import { speiUiStatus } from '@/lib/api/lak-spei';
import { Button } from '@/components/ui/Button';
import type { OrderDetailDTO } from '@/types/contract';
import { SpeiInstructions } from '../../checkout/SpeiInstructions';
import { SpeiLapsedNotice, useSpeiLapsed } from '../../checkout/spei-lapsed';

/**
 * §SPEI (B.1.11 / B.3) — el detalle del pedido con cuenta vuelve a enseñar las instrucciones mientras el pedido espera:
 * aquí llegan quien recargó el checkout y el enlace del correo «Transferencia pendiente». ⛔ Todo lo manda el servidor.
 * Si el pedido sigue pendiente y `payment` no vino (no se pudo leer de Stripe), se dice y se ofrece releer.
 */
export function OrderSpeiInstructions({ order, onRetry, retrying }: { order: OrderDetailDTO; onRetry: () => void; retrying: boolean }) {
  const t = useTranslations('checkout.spei');
  const lapsed = useSpeiLapsed(order.paymentExpiresAt ?? order.payment?.expiresAt);
  if (order.paymentMethod !== 'spei' || order.status !== 'pending') return null;
  const p = order.payment;

  return (
    <div
      id="spei-transfer"
      tabIndex={-1}
      className="gutter scroll-mt-[calc(var(--app-header-h,0px)+16px)] pb-10 focus-visible:outline focus-visible:outline-2"
      data-testid="order-spei"
    >
      <div className="max-w-2xl">
        {lapsed ? (
          <SpeiLapsedNotice />
        ) : p?.kind === 'spei' && p.clabe ? (
          <SpeiInstructions
            clabe={p.clabe}
            bankName={p.bankName}
            reference={p.reference}
            amountCents={p.amountCents}
            amountRemainingCents={p.amountRemainingCents}
            expiresAt={p.expiresAt}
            hostedInstructionsUrl={p.hostedInstructionsUrl}
            status={speiUiStatus(false, order.speiReceivedCents)}
            receivedCents={order.speiReceivedCents}
          />
        ) : (
          <div data-testid="order-spei-unavailable" className="border-t-2 border-border-strong pt-6">
            <p role="status" className="text-sm leading-relaxed text-text">
              {t('loadFailed')}
            </p>
            <Button variant="secondary" size="sm" loading={retrying} onClick={onRetry} className="mt-3 min-h-[44px]">
              {t('retry')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
