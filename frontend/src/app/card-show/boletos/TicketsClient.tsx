'use client';

/**
 * «Mis boletos» (§CARDSHOW-BOLETOS §4–§5): la liga del correo y a donde llega quien acaba de pagar. `?o=` dice la compra y
 * el fragmento `#t=` es la llave: no sale del navegador salvo en la cabecera `X-CS-Order-Token`. QR solo con la compra
 * pagada; con el pago por confirmar se vuelve a consultar solo, cada vez más espaciado.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { LogoTcgHunt } from '@/components/domain/LogoTcgHunt';
import { CardShowApiError } from '@/lib/card-show-api';
import { fetchCsOrder, type CsOrderTicket, type CsOrderView } from '@/lib/api/card-show-orders';
import { TICKETS_COPY as C } from '@/content/card-show-buy';
import { RESEND_COPY, RESEND_PATH } from '@/content/card-show-ticket';
import { whatsappUrl } from '@/lib/api/card-show-page';
import { dayLong } from '../_page/format';
import { QrCode } from './QrCode';

/** Pausas entre consultas con el pago pendiente; agotadas, queda el botón. */
export const POLL_DELAYS_MS = [3_000, 5_000, 8_000, 15_000, 30_000, 60_000, 60_000, 120_000, 120_000, 300_000];

function readLink(): { orderId: string; token: string } | null {
  const orderId = new URLSearchParams(window.location.search).get('o');
  const token = new URLSearchParams(window.location.hash.slice(1)).get('t');
  return orderId && token ? { orderId, token } : null;
}

type State = { kind: 'loading' } | { kind: 'badLink' } | { kind: 'error' } | { kind: 'ok'; order: CsOrderView };

function Ticket({ t, isPass }: { t: CsOrderTicket; isPass: boolean }) {
  const what = isPass ? C.pass : t.date ? dayLong(t.date) : '';
  const valid = t.code !== null && t.status === 'valid';
  return (
    <li className="flex flex-col items-center gap-3 border-2 border-text p-5 text-center">
      <p className="font-serif text-2xl [overflow-wrap:anywhere]">{t.label}</p>
      <p className="font-mono text-sm uppercase tracking-label">{what}</p>
      {valid ? (
        <>
          <QrCode code={t.code as string} label={C.qrAlt(t.label, what)} />
          <p className="text-sm text-muted">{C.show}</p>
          {/* Dentro de la tarjeta: sale en la captura de pantalla y al imprimir (CSB-38). */}
          <p className="text-sm">{C.unreadable}</p>
        </>
      ) : (
        <p className="font-mono text-sm uppercase tracking-label text-accent">{C.voidTicket}</p>
      )}
      {isPass && t.used !== null && t.entries !== null && <p className="font-mono text-xs">{C.used(t.used, t.entries)}</p>}
    </li>
  );
}

export interface Contact { email: string; whatsapp: string | null }

function WhatsNext({ isPass, contact }: { isPass: boolean; contact: Contact | null }) {
  const wa = contact ? whatsappUrl(contact.whatsapp) : null;
  const link = 'inline-flex min-h-[44px] items-center underline underline-offset-4 [overflow-wrap:anywhere]';
  return (
    <section aria-labelledby="cs-next" className="border-t-2 border-text pt-4">
      <h2 id="cs-next" className="font-serif text-xl">{C.next.title}</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
        <li>{C.next.mail}</li>
        <li>{C.next.forward(isPass)}</li>
        <li>{C.next.door}</li>
      </ol>
      {contact && (
        <div className="mt-3 flex flex-col items-start text-sm">
          <p>{C.next.help}</p>
          <a href={`mailto:${contact.email}`} className={link}>{contact.email}</a>
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={link}>{C.next.whatsapp}</a>}
        </div>
      )}
    </section>
  );
}

export function TicketsClient({ contact = null }: { contact?: Contact | null } = {}) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [tries, setTries] = useState(0);
  const [stopped, setStopped] = useState(false);
  const link = useRef<ReturnType<typeof readLink>>(null);

  const load = useCallback(async () => {
    const l = link.current;
    if (!l) return setState({ kind: 'badLink' });
    try {
      const order = await fetchCsOrder(l.orderId, l.token);
      setState({ kind: 'ok', order });
    } catch (e) {
      // Token malo o compra ajena ⇒ 404 sin detalles.
      if (e instanceof CardShowApiError && (e.status === 404 || e.status === 400)) return setState({ kind: 'badLink' });
      // Un tropiezo al consultar de nuevo no borra lo que ya se ve.
      setState((s) => (s.kind === 'ok' ? { ...s } : { kind: 'error' }));
    }
  }, []);

  useEffect(() => {
    link.current = readLink();
    void load();
  }, [load]);

  // Con la devolución automática ya no se espera nada: no se vuelve a consultar.
  const pending = state.kind === 'ok' && state.order.status === 'pending' && !state.order.autoRefund;
  useEffect(() => {
    if (!pending) return;
    if (tries >= POLL_DELAYS_MS.length) {
      setStopped(true);
      return;
    }
    const id = window.setTimeout(() => {
      void load().then(() => setTries((n) => n + 1));
    }, POLL_DELAYS_MS[tries]);
    return () => window.clearTimeout(id);
  }, [pending, tries, load]);

  const again = () => {
    setStopped(false);
    setTries(0);
    if (state.kind === 'error') setState({ kind: 'loading' });
    void load();
  };

  let body: React.ReactNode;
  if (state.kind === 'loading') body = <p role="status" className="text-muted">{C.loading}</p>;
  else if (state.kind === 'badLink')
    body = (
      <div className="flex flex-col items-start gap-3">
        <p role="alert">{C.badLink}</p>
        <a href={RESEND_PATH} className="inline-flex min-h-[44px] items-center underline underline-offset-4">{RESEND_COPY.send}</a>
      </div>
    );
  else if (state.kind === 'error')
    body = (
      <div role="alert" className="flex flex-col items-start gap-4">
        <p>{C.loadError}</p>
        <Button variant="secondary" onClick={again}>{C.retry}</Button>
      </div>
    );
  else {
    const { order } = state;
    const text = { expired: C.expired, cancelled: C.cancelled, refunded: C.refunded, disputed: C.disputed }[order.status as string];
    body = (
      <div className="flex flex-col gap-5">
        <p className="font-mono text-xs text-muted">{C.order(order.number)}</p>
        {order.autoRefund && order.status !== 'paid' ? (
          <p role="status" className="border border-accent p-5">{C.autoRefund}</p>
        ) : order.status === 'paid' ? (
          <>
            {order.buyerEmailMasked && <p className="text-sm">{C.sentTo(order.buyerEmailMasked)}</p>}
            <ul className="flex flex-col gap-6">
              {order.tickets.map((t, i) => (
                <Ticket key={`${t.code ?? ''}${i}`} t={t} isPass={order.kind === 'pass'} />
              ))}
            </ul>
            <p className="text-sm text-muted">{C.keep}</p>
            <WhatsNext isPass={order.kind === 'pass'} contact={contact} />
          </>
        ) : order.status === 'pending' ? (
          <div role="status" className="flex flex-col items-start gap-4 border border-border p-5">
            <p>{stopped ? C.pendingStopped : C.pending}</p>
            <Button variant="secondary" onClick={again}>{C.refresh}</Button>
          </div>
        ) : (
          <p role="status" className="border border-accent p-5">{text ?? C.unknown}</p>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="bg-ink text-on-ink">
        <div className="mx-auto flex max-w-md items-center justify-between gap-4 px-5 py-4">
          {/* Enlace con carga completa: de esta pantalla (con secreto) no se navega del lado del cliente. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/card-show" className="inline-flex min-h-[44px] items-center gap-2" aria-label="Volver al Card Show">
            <LogoTcgHunt variant="mark-dark" size={30} decorative className="shrink-0" />
            <span className="font-brand text-sm font-bold uppercase leading-none tracking-wordmark text-on-ink">TCG&nbsp;HUNT</span>
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-md px-5 pb-16 pt-8">
        <h1 className="mb-6 font-serif text-3xl">{C.title}</h1>
        {body}
      </main>
    </div>
  );
}
