import { BusinessException } from '../../common/business.exception';

/**
 * 💰 API_CONTRACT_POOL_T1 §1 — **ninguna espera a Stripe ni al PaymentIntent de otra petición ocurre con una
 * transacción abierta**. La `tx` del checkout decide; si para sustituir hay que cerrar un PI (o esperar a que se
 * adjunte) lanza {@link NeedsPiClose}: rollback, cero escrituras, sin conexión ni puerta. Aquí, fuera de la `tx`, se
 * espera o se cierra, y se vuelve a intentar **desde cero**.
 */

/** §1.5 — plazo total que una petición puede pasar esperando (a Stripe o al PI de otra petición). */
export const CLOSE_WAIT_TOTAL_MS = 15_000;
/** Cadencia con la que se relee la orden mientras se espera a que la otra petición adjunte su PI. */
const ATTACH_POLL_MS = 100;

/** Señal interna (⛔ no es un error de negocio: nunca debe salir en una respuesta). */
export class NeedsPiClose extends Error {
  constructor(
    readonly orderId: string,
    readonly orderNumber: string | null,
    /** `null` ⇒ orden reciente sin PI adjunto: hay que esperar a que aparezca. */
    readonly paymentIntentId: string | null,
    /** Stripe ya lo reportó `canceled` (reuso, I-8): no hace falta cancelarlo. */
    readonly alreadyCanceled = false,
    /** §SPEI-ANTES V-2: la orden es una transferencia con el plazo cumplido (cambia el error si su PI no se deja cancelar). */
    readonly expiredSpei = false,
  ) {
    super('NEEDS_PI_CLOSE');
    this.name = 'NeedsPiClose';
  }
}

/** Lo que ESTA petición ya resolvió fuera de la `tx` y la siguiente vuelta puede dar por bueno. */
export interface PiCloseState {
  /** PI confirmados `canceled` por esta petición. SOLO estos se sustituyen. */
  readonly closedPaymentIntentIds: Set<string>;
  /** Órdenes sin PI cuya espera ya se agotó: se sustituyen (y se relee el PI tras el CAS). */
  readonly waivedOrderIds: Set<string>;
  /** Órdenes cuyo PI cerró esta petición (I-9: van en `supersededOrderIds` aunque el webhook las suelte antes). */
  readonly closedOrderIds: Set<string>;
}

export function newPiCloseState(): PiCloseState {
  return { closedPaymentIntentIds: new Set(), waivedOrderIds: new Set(), closedOrderIds: new Set() };
}

export interface PiCloseDeps {
  closePaymentIntent(paymentIntentId: string): Promise<{ closed: boolean; status: string | null }>;
  /** Lectura SIN transacción: una conexión por consulta, devuelta en el acto. */
  readOrder(orderId: string): Promise<{ status: string; stripePaymentIntentId: string | null } | null>;
  /** Espera máxima a que aparezca el PI de una orden reciente. */
  attachWaitMaxMs: number;
  totalWaitMs: number;
}

/** El PI no quedó `canceled` ⇒ los mismos `409` / `503` de siempre (§1.2, I-2). */
function notClosed(signal: NeedsPiClose, status: string | null): BusinessException {
  // §SPEI-ANTES V-2: vencida y aún `requires_action` ⇒ no hay nada «en curso o cobrado»: se reintenta.
  if (signal.expiredSpei && status === 'requires_action') return providerUnavailable();
  if (
    status === 'processing' ||
    status === 'succeeded' ||
    status === 'requires_capture' ||
    status === 'requires_action' // voucher / transferencia vigente
  ) {
    return BusinessException.conflict(
      'PAYMENT_IN_PROGRESS',
      `The payment of order ${signal.orderNumber ?? signal.orderId} is in progress; nothing was changed.`,
      { orderId: signal.orderId, orderNumber: signal.orderNumber },
    );
  }
  return providerUnavailable();
}

function providerUnavailable(): BusinessException {
  return BusinessException.retriable(
    'PAYMENT_PROVIDER_UNAVAILABLE',
    'Could not confirm the cancellation of the previous PaymentIntent; nothing was changed. Please retry.',
  );
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** `work` contra el plazo. La llamada abandonada sigue sola y su rechazo queda capturado (§1.5). */
async function beforeDeadline<T>(work: Promise<T>, deadline: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(providerUnavailable()), Math.max(0, deadline - Date.now()));
  });
  work.catch(() => undefined);
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Espera (sin transacción) a que la otra petición adjunte su PI. `null` ⇒ no apareció o la orden ya no es `pending`. */
async function waitForAttach(deps: PiCloseDeps, orderId: string, deadline: number): Promise<{ paymentIntentId: string | null; moved: boolean }> {
  const until = Date.now() + deps.attachWaitMaxMs;
  while (Date.now() < until) {
    if (Date.now() >= deadline) throw providerUnavailable();
    await sleep(ATTACH_POLL_MS);
    const fresh = await deps.readOrder(orderId);
    if (fresh?.status !== 'pending') return { paymentIntentId: null, moved: true };
    if (fresh.stripePaymentIntentId) return { paymentIntentId: fresh.stripePaymentIntentId, moved: false };
  }
  return { paymentIntentId: null, moved: false };
}

/**
 * El bucle. `attempt` es un intento COMPLETO (la `tx` del checkout y, en el reuso, la lectura del PI); recibe lo que ya
 * se cerró. Cada vuelta cierra o dispensa algo nuevo; las esperas comparten el plazo, contado desde la primera señal.
 */
export async function closingOutsideTx<T>(
  deps: PiCloseDeps,
  attempt: (state: PiCloseState) => Promise<T>,
): Promise<{ result: T; state: PiCloseState }> {
  const state = newPiCloseState();
  let deadline: number | null = null;
  for (;;) {
    let signal: NeedsPiClose;
    try {
      return { result: await attempt(state), state };
    } catch (e) {
      if (!(e instanceof NeedsPiClose)) throw e;
      signal = e;
    }
    deadline ??= Date.now() + deps.totalWaitMs;
    if (Date.now() >= deadline) throw providerUnavailable();

    let paymentIntentId = signal.paymentIntentId;
    if (paymentIntentId === null) {
      const waited = await waitForAttach(deps, signal.orderId, deadline);
      // Otro escritor la movió: la siguiente vuelta relee y decide.
      if (waited.moved) continue;
      if (waited.paymentIntentId === null) {
        state.waivedOrderIds.add(signal.orderId);
        continue;
      }
      paymentIntentId = waited.paymentIntentId;
    }
    if (!signal.alreadyCanceled) {
      const closed = await beforeDeadline(deps.closePaymentIntent(paymentIntentId), deadline);
      if (!closed.closed) throw notClosed(signal, closed.status);
    }
    state.closedPaymentIntentIds.add(paymentIntentId);
    state.closedOrderIds.add(signal.orderId);
  }
}
