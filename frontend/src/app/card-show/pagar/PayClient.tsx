'use client';

/**
 * El cliente paga en su celular la compra que le armaron en la puerta. `?o=` dice la compra y `#t=` es la llave. El total
 * es el del servidor. Cobra con el mismo modal de Stripe de la tienda; el pago lo asienta el servidor y aquí solo se pasa a
 * «mis boletos». Cerrada: si ya se pagó, se abren sus boletos; si no, se dice.
 * Se apaga sola al agotarse `holdSeconds` (§11.1): una compra vencida no se puede pagar. Con la confirmación en curso no
 * se desmonta; si aun así se cobra tarde, el servidor lo devuelve.
 */
import { useCallback, useEffect, useState } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { StripePaymentModal } from '@/components/domain/StripePaymentModal';
import { Button } from '@/components/ui/Button';
import { CardShowApiError } from '@/lib/card-show-api';
import { fetchCsOrder } from '@/lib/api/card-show-orders';
import { payCsDoorOrder, type CsDoorPayment } from '@/lib/api/card-show-pay';
import { PAY_COPY as C } from '@/content/card-show-pay';
import { doorTime } from '@/lib/card-show-door-i18n';
import { formatMoneyCents } from '@/lib/format';
import { fullNavigate, ticketsPath } from '../navigate';
import type { PaymentMessages } from '../comprar/PayStep';

type State = { kind: 'loading' } | { kind: 'closed' } | { kind: 'error'; busy: boolean } | { kind: 'ok'; link: Link; pay: CsDoorPayment; left: () => number };
interface Link { orderId: string; token: string }

/**
 * Milisegundos que quedan. Es un lapso, no una hora: un celular con el reloj mal no cambia nada. Se toma el mayor de los
 * dos cronómetros porque el monotónico puede detenerse con el teléfono dormido.
 */
function countdown(holdSeconds: number, from: { mono: number; wall: number }) {
  return () => holdSeconds * 1000 - Math.max(performance.now() - from.mono, Date.now() - from.wall);
}

function readLink(): Link | null {
  const orderId = new URLSearchParams(window.location.search).get('o');
  const token = new URLSearchParams(window.location.hash.slice(1)).get('t');
  return orderId && token ? { orderId, token } : null;
}

export function PayClient({ paymentMessages }: { paymentMessages: PaymentMessages }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [expired, setExpired] = useState(false);

  const load = useCallback(async () => {
    const link = readLink();
    if (!link) return setState({ kind: 'closed' });
    setState({ kind: 'loading' });
    setExpired(false);
    setOpen(false);
    setConfirming(false);
    // Se cuenta desde que se pide: si la respuesta tarda, se cierra antes, nunca después.
    const from = { mono: performance.now(), wall: Date.now() };
    try {
      const pay = await payCsDoorOrder(link.orderId, link.token);
      const left = countdown(pay.holdSeconds, from);
      setExpired(left() <= 0);
      setState({ kind: 'ok', link, pay, left });
    } catch (e) {
      const status = e instanceof CardShowApiError ? e.status : 0;
      if (status === 404) return setState({ kind: 'closed' });
      if (status === 409) {
        // Cerrada puede ser «ya pagada»: entonces van sus boletos.
        const view = await fetchCsOrder(link.orderId, link.token).catch(() => null);
        // Sin saber si ya se pagó no se dice «se devuelve»: se reintenta.
        if (!view) return setState({ kind: 'error', busy: false });
        if (view.status === 'paid') return fullNavigate(ticketsPath(link.orderId, link.token));
        return setState({ kind: 'closed' });
      }
      setState({ kind: 'error', busy: status === 429 });
    }
  }, []);

  useEffect(() => {
    void load();
    // Escanear otro código en la misma pestaña solo cambia el fragmento o la consulta.
    const again = () => void load();
    window.addEventListener('hashchange', again);
    return () => window.removeEventListener('hashchange', again);
  }, [load]);

  useEffect(() => {
    if (state.kind !== 'ok' || expired) return;
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      const ms = state.left();
      if (ms <= 0) setExpired(true);
      else timer = window.setTimeout(check, ms);
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [state, expired]);

  const over = state.kind === 'ok' && expired && !confirming;
  // Vencida aquí pero quizá ya pagada (en efectivo, o en otra pestaña): entonces van sus boletos.
  useEffect(() => {
    if (!over || state.kind !== 'ok') return;
    const { orderId, token } = state.link;
    let alive = true;
    void fetchCsOrder(orderId, token)
      .then((view) => alive && view.status === 'paid' && fullNavigate(ticketsPath(orderId, token)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [over, state]);

  const title = <h1 className="font-serif text-3xl">{C.title}</h1>;
  if (state.kind === 'loading') return <div className="flex flex-col gap-4">{title}<p role="status" className="text-muted">{C.loading}</p></div>;
  if (state.kind === 'closed' || over) {
    return (
      <div className="flex flex-col gap-4">
        {title}
        <div role="alert" className="flex flex-col gap-2 border-2 border-accent p-4 text-lg">
          <p>{C.closed}</p>
          <p>{C.closedRefund}</p>
        </div>
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="flex flex-col items-start gap-4">
        {title}
        <p role="alert" className="border-2 border-accent p-4 text-lg">{state.busy ? C.busy : C.loadError}</p>
        <Button variant="secondary" className="w-full" onClick={() => void load()}>{C.retry}</Button>
      </div>
    );
  }

  const { pay, link } = state;
  const total = formatMoneyCents(pay.totalCents, 'es');
  const until = doorTime(pay.reservedUntil);
  const what = (
    <p className="border-y border-border py-2 text-sm">
      <span className="block">{C.what}</span>
      <span className="block font-mono text-xs text-muted">{C.order(pay.number)}</span>
    </p>
  );
  return (
    <section className="flex flex-col gap-5">
      {title}
      {what}
      <p className="flex items-baseline justify-between gap-4">
        <span className="font-mono text-sm uppercase">{C.total}</span>
        <span data-testid="cs-pay-total" className="font-brand text-4xl font-bold text-accent tabular">{total}</span>
      </p>
      {!expired && until && <p className="border border-border p-4 text-sm">{C.dueBy(until)}</p>}
      {!expired && <Button variant="accent" className="min-h-[64px] w-full" onClick={() => setOpen(true)}>{C.button(total)}</Button>}
      <p className="text-sm text-muted">{C.after}</p>
      <NextIntlClientProvider locale="es" messages={{ payment: { ...paymentMessages, settleNotice: C.settleNotice } }}>
        <StripePaymentModal
          open={open}
          // Ni la X ni Esc la desmontan a media confirmación.
          onClose={() => {
            if (!confirming) setOpen(false);
          }}
          onConfirmingChange={setConfirming}
          clientSecret={pay.clientSecret}
          // ⛔ Sin la llave: esta dirección la ve el proveedor de pago.
          returnUrl={`${window.location.origin}${ticketsPath(link.orderId)}`}
          amountLabel={total}
          summary={what}
          onConfirmed={() => fullNavigate(ticketsPath(link.orderId, link.token))}
        />
      </NextIntlClientProvider>
    </section>
  );
}
