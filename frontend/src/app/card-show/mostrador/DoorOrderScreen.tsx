'use client';

/**
 * Una compra de la puerta: «Por pagar» (QR para que el cliente pague, o confirmación de efectivo) → «Pagado». El estado y
 * el monto son del servidor; se consulta cada 3 s mientras esté pendiente y nunca se regresa de un estado final.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DoorError } from '@/lib/api/card-show-door';
import { doorDeviceLabel } from '@/lib/api/card-show-door-device';
import { cancelDoorOrder, getDoorOrder, payDoorCash, readPayToken, savePayToken, type DoorOrderStatus } from '@/lib/api/card-show-door-sales';
import type { DoorSaleStrings } from '@/lib/card-show-door-sale-i18n';
import { doorTime } from '@/lib/card-show-door-i18n';
import type { MostradorLang } from '@/lib/card-show-mostrador-i18n';
import { formatMoneyCents } from '@/lib/format';
import { QrImage } from '../boletos/QrCode';
import { ALERT_BOX, BIG_BTN, OUT_BTN } from './buttons';
import type { PayMode } from './DoorSale';

export const ORDER_POLL_MS = 3_000;

export interface DoorOrderRef {
  orderId: string;
  number: string;
  totalCents: number;
  reservedUntil: string | null;
  mode: PayMode;
}

/** La liga que se vuelve QR: la compra en la consulta y la llave SOLO en el fragmento, que no sale del celular del cliente. */
export const payUrl = (origin: string, orderId: string, accessToken: string) =>
  `${origin}/card-show/pagar?o=${encodeURIComponent(orderId)}#t=${encodeURIComponent(accessToken)}`;

export function DoorOrderScreen({
  s,
  lang,
  token,
  order,
  sells,
  onNext,
  onLinkDead,
}: {
  s: DoorSaleStrings;
  lang: MostradorLang;
  token: string;
  order: DoorOrderRef;
  sells: { card: boolean; cash: boolean };
  onNext: () => void;
  onLinkDead: () => void;
}) {
  const [mode, setMode] = useState<PayMode>(order.mode);
  const [state, setState] = useState<{ status: DoorOrderStatus; method: 'card' | 'cash' | null; totalCents: number }>({
    status: 'pending',
    method: null,
    totalCents: order.totalCents,
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelArmed, setCancelArmed] = useState(false);
  const [accessToken] = useState(() => readPayToken(order.orderId));
  const [device] = useState(doorDeviceLabel);
  const [cashArmed, setCashArmed] = useState(false);
  const working = useRef(false);
  const asking = useRef(false);
  const due = state.status === 'pending';

  const refresh = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const next = await getDoorOrder(token, order.orderId);
      setStale(false);
      // Un estado final no se pisa con una respuesta atrasada.
      setState((now) => (now.status !== 'pending' ? now : { status: next.status, method: next.paymentMethod, totalCents: next.totalCents }));
    } catch (e) {
      if (e instanceof DoorError && e.kind === 'link') onLinkDead();
      else setStale(true);
    } finally {
      asking.current = false;
    }
  }, [token, order.orderId, onLinkDead]);

  useEffect(() => {
    if (!due) {
      savePayToken(order.orderId, null);
      return;
    }
    const timer = setInterval(() => void refresh(), ORDER_POLL_MS);
    return () => clearInterval(timer);
  }, [due, refresh, order.orderId]);
  // Al entrar desde «pendientes» la compra pudo cambiar en otro teléfono.
  useEffect(() => void refresh(), [refresh]);

  async function act(what: 'cash' | 'cancel') {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNotice(null);
    try {
      if (what === 'cash') {
        const paid = await payDoorCash(token, order.orderId, device);
        setState({ status: 'paid', method: 'cash', totalCents: paid.totalCents });
      } else {
        await cancelDoorOrder(token, order.orderId);
        setState((now) => ({ ...now, status: 'cancelled' }));
      }
    } catch (e) {
      const error = e instanceof DoorError ? e : new DoorError('error');
      if (error.kind === 'link') return onLinkDead();
      if (error.kind === 'offline') setNotice(s.offlineSale);
      else {
        setNotice(
          error.code === 'CS_PAYMENT_IN_PROGRESS' ? s.inProgress
            : error.code === 'CS_ORDER_CLOSED' ? s.orderClosed
              : error.code === 'CS_DOOR_CLOSED' ? s.doorClosed
                : error.kind === 'rate' ? s.rate : s.failed,
        );
        await refresh();
      }
    } finally {
      working.current = false;
      setBusy(false);
      setCancelArmed(false);
      setCashArmed(false);
    }
  }

  const total = formatMoneyCents(state.totalCents, lang);
  const paid = state.status === 'paid';
  const reserved = doorTime(order.reservedUntil);
  /** Sin la llave del QR este teléfono no sabe si el cliente está pagando en el suyo: el efectivo nunca es lo principal. */
  const blind = !accessToken;
  const ended =
    state.status === 'expired' ? s.orderClosed
      : state.status === 'cancelled' ? s.cancelled
        : state.status === 'refunded' ? s.refunded
          : state.status === 'disputed' ? s.disputed : null;

  return (
    <section className="flex flex-col gap-4" data-testid="door-order" data-status={state.status}>
      {/* «Pagado» y «Por pagar» se distinguen por texto, signo, relleno y color. */}
      <div role="status" className={`flex flex-col items-center gap-1 px-4 py-4 text-center ${paid ? 'bg-success text-[#f4f1ea]' : due ? 'border-4 border-dashed border-text text-text' : 'bg-accent text-[#f4f1ea]'}`}>
        <span aria-hidden="true" className={`leading-none ${paid ? 'text-7xl' : 'text-4xl'}`}>{paid ? '✓' : due ? '…' : '✕'}</span>
        <h1 data-testid="door-pay-state" className={`font-serif font-semibold text-inherit ${paid ? 'text-6xl' : 'text-4xl'}`}>
          {paid ? s.statePaid : due ? s.stateDue : s.stateUnpaid}
        </h1>
        <p data-testid="door-order-total" className="font-brand text-5xl font-bold tabular">{total}</p>
        <p className="font-mono text-sm">{s.purchase(order.number)}</p>
        {paid && state.method && <p className="font-mono text-sm">{state.method === 'cash' ? s.paidCash : s.paidCard}</p>}
      </div>

      {paid && <p className="text-lg text-text">{s.inside}</p>}
      {ended && <p role="alert" className={ALERT_BOX}>{ended}</p>}
      {due && notice && <p role="alert" className={ALERT_BOX}>{notice}</p>}
      {due && stale && <p role="status" className="border-2 border-text p-3 text-base text-text">{s.checkingState}</p>}

      {due && blind && (
        <>
          <p role="note" className={ALERT_BOX}>{s.noCashIfCard}</p>
          <p className="border-2 border-text p-4 text-base text-text">{s.noQr}</p>
        </>
      )}
      {due && !blind && mode === 'card' && (
        <>
          <p className="font-mono text-sm uppercase tracking-[0.06em] text-muted">{s.cardPending}</p>
          <p className="font-serif text-2xl text-text">{s.haveThemScan}</p>
          <div className="flex justify-center bg-[#fff] p-2 [&_svg]:max-w-[340px]">
            <QrImage text={payUrl(window.location.origin, order.orderId, accessToken)} label={s.qrAlt} />
          </div>
        </>
      )}
      {due && reserved && <p className="text-base text-muted">{s.dueBy(reserved)}</p>}
      {due && !blind && mode === 'cash' && sells.cash && (
        <button type="button" className={BIG_BTN} disabled={busy} onClick={() => void act('cash')}>
          {s.confirmCash(total)}
        </button>
      )}
      {due && blind && sells.cash && (
        <button type="button" className={OUT_BTN} disabled={busy} onClick={() => (cashArmed ? void act('cash') : setCashArmed(true))}>
          {cashArmed ? s.confirmCash(total) : s.takeCash}
        </button>
      )}
      {due && sells.cash && <p data-testid="door-device" className="text-center font-mono text-xs text-muted">{s.thisDevice(device)}</p>}

      <button type="button" className={due ? OUT_BTN : BIG_BTN} onClick={onNext}>
        {s.nextCustomer}
      </button>
      {due && (
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          {!blind && mode === 'card' && sells.cash && (
            <button type="button" className={OUT_BTN} disabled={busy} onClick={() => { setNotice(null); setMode('cash'); }}>
              {s.takeCash}
            </button>
          )}
          {!blind && mode === 'cash' && sells.card && (
            <button type="button" className={OUT_BTN} disabled={busy} onClick={() => { setNotice(null); setMode('card'); }}>
              {s.card}
            </button>
          )}
          <button type="button" className={OUT_BTN} disabled={busy} onClick={() => (cancelArmed ? void act('cancel') : setCancelArmed(true))}>
            {cancelArmed ? s.cancelAgain : s.cancelCharge}
          </button>
        </div>
      )}
    </section>
  );
}
