'use client';

/**
 * El cliente paga en su celular la compra que le armaron en la puerta. `?o=` dice la compra y `#t=` es la llave. El total
 * es el del servidor. Cobra con el mismo modal de Stripe de la tienda; el pago lo asienta el servidor y aquí solo se pasa a
 * «mis boletos». Cerrada: si ya se pagó, se abren sus boletos; si no, se dice.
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

type State = { kind: 'loading' } | { kind: 'closed' } | { kind: 'error'; busy: boolean } | { kind: 'ok'; link: Link; pay: CsDoorPayment };
interface Link { orderId: string; token: string }

function readLink(): Link | null {
  const orderId = new URLSearchParams(window.location.search).get('o');
  const token = new URLSearchParams(window.location.hash.slice(1)).get('t');
  return orderId && token ? { orderId, token } : null;
}

export function PayClient({ paymentMessages }: { paymentMessages: PaymentMessages }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    const link = readLink();
    if (!link) return setState({ kind: 'closed' });
    setState({ kind: 'loading' });
    try {
      setState({ kind: 'ok', link, pay: await payCsDoorOrder(link.orderId, link.token) });
    } catch (e) {
      const status = e instanceof CardShowApiError ? e.status : 0;
      if (status === 404) return setState({ kind: 'closed' });
      if (status === 409) {
        // Cerrada puede ser «ya pagada»: entonces van sus boletos.
        const view = await fetchCsOrder(link.orderId, link.token).catch(() => null);
        if (view?.status === 'paid') return fullNavigate(ticketsPath(link.orderId, link.token));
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

  const title = <h1 className="font-serif text-3xl">{C.title}</h1>;
  if (state.kind === 'loading') return <div className="flex flex-col gap-4">{title}<p role="status" className="text-muted">{C.loading}</p></div>;
  if (state.kind === 'closed') return <div className="flex flex-col gap-4">{title}<p role="alert" className="border-2 border-accent p-4 text-lg">{C.closed}</p></div>;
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
      {until && <p className="border border-border p-4 text-sm">{C.dueBy(until)}</p>}
      <Button variant="accent" className="min-h-[64px] w-full" onClick={() => setOpen(true)}>{C.button(total)}</Button>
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
