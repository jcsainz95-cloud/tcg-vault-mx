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
/** Un renglón de lo que se paga: quién y qué día (o qué pase). */
export interface PayRow { key: string; name: string; what: string }

function PayRows({ rows, testId }: { rows: PayRow[]; testId?: string }) {
  return (
    <ul aria-label={C.summary} data-testid={testId} className="border-t border-border">
      {rows.map((r) => (
        <li key={r.key} className="border-b border-border py-2 text-sm">
          <span className="block [overflow-wrap:anywhere]">{r.name}</span>
          <span className="block font-mono text-xs text-muted">{r.what}</span>
        </li>
      ))}
    </ul>
  );
}

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Milisegundos que quedan del apartado, contados desde que llegó la respuesta con los segundos del servidor (§12.3):
 * la hora del teléfono puede estar mal, así que solo se mide cuánto ha pasado. `performance.now()` no salta si cambian
 * la hora; `Date.now()` sigue corriendo con la pantalla apagada. Vale el que más haya avanzado. `null` = sin reloj.
 */
function useHoldLeft(seconds: number | null): number | null {
  const [since] = useState(() => ({ wall: Date.now(), mono: performance.now() }));
  const [, tick] = useState(0);
  useEffect(() => {
    if (seconds === null) return;
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [seconds]);
  if (seconds === null) return null;
  const elapsed = Math.max(Date.now() - since.wall, performance.now() - since.mono);
  return Math.max(0, seconds * 1000 - elapsed);
}

export function PayStep({
  order,
  messages,
  billing,
  rows,
  onStartOver,
}: {
  order: CsCreatedOrder;
  messages: PaymentMessages;
  billing: { email: string; name: string };
  rows: PayRow[];
  onStartOver: () => void;
}) {
  const [open, setOpen] = useState(true);
  const total = formatMoneyCents(order.totalCents, 'es');
  // El reloj solo cierra la pantalla: quien decide si el lugar sigue (y el pago tardío) es el servidor.
  const [confirming, setConfirming] = useState(false);
  // Sin apartado (§12.1 b) no hay reloj: nada se cierra solo.
  const rest = useHoldLeft(order.placeOnPayment ? null : order.holdSeconds);
  const timeUp = rest === 0;
  // A media confirmación (incluida la verificación del banco) no se cierra nada.
  const expired = timeUp && !confirming;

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
      <PayRows rows={rows} testId="cs-pay-days" />
      <p className="flex items-baseline justify-between gap-4 border-b border-border pb-4">
        <span className="font-mono text-sm">{C.total}</span>
        <span data-testid="cs-pay-total" className="font-brand text-2xl font-bold text-accent tabular">{total}</span>
      </p>
      {order.placeOnPayment ? (
        <p data-testid="cs-on-payment" role="status" className="border border-accent p-4 text-sm">{C.pay.onPayment}</p>
      ) : expired ? (
        <p role="alert" className="border border-accent p-4 text-sm">{C.pay.holdExpired}</p>
      ) : (
        rest !== null && (
          <div className="border border-border p-4 text-sm">
            {/* El reloj no se anuncia cada segundo. */}
            <p data-testid="cs-hold" className="tabular">{C.pay.hold(mmss(rest))}</p>
            <p className="mt-1 text-muted">{C.pay.holdRule}</p>
          </div>
        )
      )}
      {!timeUp && (
        <Button variant="accent" className="w-full" onClick={() => setOpen(true)}>
          {C.pay.button(total)}
        </Button>
      )}
      <Button variant="ghost" className="w-full" onClick={onStartOver}>
        {C.server.startOver}
      </Button>
      <NextIntlClientProvider locale="es" messages={{ payment: { ...messages, settleNotice: C.pay.settleNotice } }}>
        <StripePaymentModal
          open={open && !expired}
          // Ni la X ni Esc la desmontan a media confirmación.
          onClose={() => {
            if (!confirming) setOpen(false);
          }}
          onConfirmingChange={setConfirming}
          clientSecret={order.clientSecret}
          // ⛔ Sin el token: esta dirección la ve el proveedor de pago. La tarjeta no redirige (3-D Secure es en la misma página).
          returnUrl={`${window.location.origin}${ticketsPath(order.orderId)}`}
          amountLabel={total}
          billingDetails={billing}
          summary={<PayRows rows={rows} />}
          onConfirmed={done}
        />
      </NextIntlClientProvider>
    </section>
  );
}
