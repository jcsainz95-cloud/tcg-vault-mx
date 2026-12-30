'use client';

/**
 * El boleto abierto (§CARDSHOW-BOLETOS §4): lo mira el personal de la puerta en un celular, así que el estado va en grande,
 * con texto, signo y color. El código se lee del fragmento y solo sale en el cuerpo de `tickets/check`; ni se guarda ni se
 * pinta. Se enseñan únicamente los campos de §4: nada de correo, celular, monto ni apellido completo.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { CardShowApiError } from '@/lib/card-show-api';
import { checkCsTicket, type CsTicketCheck, type CsTicketState } from '@/lib/api/card-show-tickets';
import { CHECK_COPY as C, RESEND_COPY, RESEND_PATH } from '@/content/card-show-ticket';
import { SecretShell } from '../_components/SecretShell';
import { dayLong } from '../_page/format';
import { DoorEntry } from './DoorEntry';

type State =
  | { kind: 'loading' }
  | { kind: 'noCode' }
  | { kind: 'unknown' }
  | { kind: 'error' }
  | { kind: 'tooMany'; minutes: number | null }
  | { kind: 'ok'; t: CsTicketCheck };

const ZONE = 'America/Mexico_City';

/** Día y hora de entrada, siempre en hora del evento (no la del teléfono). */
function arrival(iso: string): string | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const time = new Intl.DateTimeFormat('es-MX', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  return C.arrived(dayLong(day).toLowerCase(), time);
}

const LOOK: Record<CsTicketState, { box: string; ink: string; sign: string }> = {
  paid: { box: 'border-success bg-success', ink: 'text-on-ink', sign: '✓' },
  pending: { box: 'border-text bg-surface-2', ink: 'text-text', sign: '…' },
  void: { box: 'border-accent bg-accent', ink: 'text-on-ink', sign: '✕' },
};

function Verdict({ status }: { status: CsTicketState }) {
  return (
    <div role="status" className={`flex flex-col items-center gap-2 border-4 px-4 py-8 text-center ${LOOK[status].box}`}>
      <span aria-hidden="true" className={`text-6xl leading-none ${LOOK[status].ink}`}>{LOOK[status].sign}</span>
      <h1 data-testid="cs-state" className={`font-serif text-6xl font-semibold leading-none ${LOOK[status].ink}`}>{C.state[status]}</h1>
    </div>
  );
}

function Ticket({ t }: { t: CsTicketCheck }) {
  const entered = t.arrivedAt ? arrival(t.arrivedAt) : null;
  return (
    <div className="flex flex-col gap-3 text-center [overflow-wrap:anywhere]">
      {t.attendee && <p className="font-serif text-4xl">{t.attendee}</p>}
      {t.kind === 'pass' ? (
        <>
          <p className="border-y-2 border-text py-3 font-mono text-lg uppercase tracking-label">{C.pass}</p>
          {t.used !== null && t.entries !== null && <p className="text-2xl font-semibold tabular">{C.used(t.used, t.entries)}</p>}
        </>
      ) : (
        <div className="flex flex-col gap-1 border-t-2 border-text pt-3 text-xl">
          {t.date && <p className="text-2xl font-semibold">{dayLong(t.date)}</p>}
          {t.event && <p>{t.event}</p>}
          {t.venue && <p className="text-muted">{t.venue}</p>}
          {entered && <p className="mt-2 font-semibold">{entered}</p>}
        </div>
      )}
    </div>
  );
}

const link = 'inline-flex min-h-[44px] items-center justify-center underline underline-offset-4';

/** Salidas cuando no hay boleto que enseñar. Enlaces de carga completa. */
function Exits() {
  return (
    <div className="flex flex-col items-center gap-1">
      <a href={RESEND_PATH} className={link}>{RESEND_COPY.send}</a>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/card-show" className={link}>{C.home}</a>
    </div>
  );
}

export function BoletoClient() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    const code = window.location.hash.slice(1);
    if (!code) return setState({ kind: 'noCode' });
    setState({ kind: 'loading' });
    let next: State;
    try {
      next = { kind: 'ok', t: await checkCsTicket(code) };
    } catch (e) {
      const api = e instanceof CardShowApiError ? e : null;
      if (api?.status === 404 || api?.status === 400) next = { kind: 'unknown' };
      else if (api?.status === 429) next = { kind: 'tooMany', minutes: api.retryAfter ? Math.ceil(api.retryAfter / 60) : null };
      else next = { kind: 'error' };
    }
    // Una respuesta vieja nunca pisa a la del último código.
    if (mine === turn.current) setState(next);
  }, []);

  useEffect(() => {
    const onHash = () => void load();
    void load();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [load]);

  const retry = (label: string) => (
    <Button variant="secondary" className="w-full" onClick={() => void load()}>{label}</Button>
  );
  const problem = (text: string, children: ReactNode) => (
    <div className="flex flex-col gap-5 text-center">
      <p role="alert" className="border-2 border-text p-5 text-xl">{text}</p>
      {children}
    </div>
  );

  let body: ReactNode;
  if (state.kind === 'loading') body = <p role="status" className="py-10 text-center text-xl text-muted">{C.loading}</p>;
  else if (state.kind === 'noCode') body = problem(C.noCode, <Exits />);
  else if (state.kind === 'error') body = problem(C.loadError, retry(C.retry));
  else if (state.kind === 'tooMany') body = problem(C.tooMany(state.minutes), retry(C.retry));
  else if (state.kind === 'unknown')
    body = (
      <div className="flex flex-col gap-5 text-center">
        <Verdict status="void" />
        <p className="text-lg">{C.unknown}</p>
        <Exits />
      </div>
    );
  else
    body = (
      <div className="flex flex-col gap-6">
        <Verdict status={state.t.status} />
        <Ticket t={state.t} />
        {state.t.status === 'pending' && retry(C.again)}
      </div>
    );

  // El botón del personal va antes del veredicto: en la puerta no hay que desplazarse para encontrarlo.
  const hasCode = state.kind !== 'loading' && state.kind !== 'noCode';
  return (
    <SecretShell>
      {hasCode && (
        <div className="mb-4 empty:hidden">
          <DoorEntry />
        </div>
      )}
      {body}
    </SecretShell>
  );
}
