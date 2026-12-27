'use client';

/**
 * Pagar con tarjeta una compra ya creada. Reutiliza el modal de Stripe de la tienda: una tarjeta rechazada se reintenta
 * sobre el MISMO `clientSecret` (no nace otra compra). El pago lo asienta el servidor: aquí solo se pasa a «mis boletos».
 */
import { useEffect, useState } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { StripePaymentModal } from '@/components/domain/StripePaymentModal';
import { Button } from '@/components/ui/Button';
import { fetchCsOrder, type CsCreatedOrder } from '@/lib/api/card-show-orders';
import { BUY_COPY as C } from '@/content/card-show-buy';
import { formatMoneyCents } from '@/lib/format';
import { fullNavigate, ticketsPath } from '../navigate';
import { clearSaved } from './draft';

export type PaymentMessages = Record<string, string>;

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Cuánto queda del apartado. Solo informa: quien decide si el lugar sigue es el servidor. */
function Hold({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const rest = Date.parse(until) - now;
  if (!Number.isFinite(rest)) return null;
  if (rest <= 0) return <p role="alert" className="border border-accent p-4 text-sm">{C.pay.holdExpired}</p>;
  return (
    <div className="border border-border p-4 text-sm">
      {/* El reloj no se anuncia cada segundo. */}
      <p data-testid="cs-hold" className="tabular">{C.pay.hold(mmss(rest))}</p>
      <p className="mt-1 text-muted">{C.pay.holdRule}</p>
    </div>
  );
}

export function PayStep({
  order,
  messages,
  billing,
  onStartOver,
}: {
  order: CsCreatedOrder;
  messages: PaymentMessages;
  billing: { email: string; name: string };
  onStartOver: () => void;
}) {
  const [open, setOpen] = useState(true);
  const total = formatMoneyCents(order.totalCents, 'es');

  const done = () => {
    clearSaved();
    fullNavigate(ticketsPath(order.orderId, order.accessToken));
  };

  // Recarga o doble toque: si esa compra ya no está pendiente, no se vuelve a cobrar; se enseña su estado.
  useEffect(() => {
    let alive = true;
    fetchCsOrder(order.orderId, order.accessToken)
      .then((v) => {
        if (alive && v.status !== 'pending') done();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // Solo al entrar a pagar esta compra.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.orderId]);

  return (
    <section aria-labelledby="cs-pay-title" className="flex flex-col gap-5">
      <h2 id="cs-pay-title" className="font-serif text-2xl">{C.pay.title}</h2>
      <p className="font-mono text-xs text-muted">{C.pay.order(order.number)}</p>
      <p className="flex items-baseline justify-between gap-4 border-y border-border py-4">
        <span className="font-mono text-sm">{C.total}</span>
        <span data-testid="cs-pay-total" className="font-brand text-2xl font-bold text-accent tabular">{total}</span>
      </p>
      {order.reservedUntil && <Hold until={order.reservedUntil} />}
      <Button variant="accent" className="w-full" onClick={() => setOpen(true)}>
        {C.pay.button(total)}
      </Button>
      <Button variant="ghost" className="w-full" onClick={onStartOver}>
        {C.server.startOver}
      </Button>
      <NextIntlClientProvider locale="es" messages={{ payment: { ...messages, settleNotice: C.pay.settleNotice } }}>
        <StripePaymentModal
          open={open}
          onClose={() => setOpen(false)}
          clientSecret={order.clientSecret}
          // ⛔ Sin el token: esta dirección la ve el proveedor de pago. La tarjeta no redirige (3-D Secure es en la misma página).
          returnUrl={`${window.location.origin}${ticketsPath(order.orderId)}`}
          amountLabel={total}
          billingDetails={billing}
          onConfirmed={done}
        />
      </NextIntlClientProvider>
    </section>
  );
}
