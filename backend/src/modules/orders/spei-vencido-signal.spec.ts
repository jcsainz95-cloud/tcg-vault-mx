import { closingOutsideTx, NeedsPiClose, PiCloseDeps } from './close-before-supersede';
import { OrdersService, OwnReservation } from './orders.service';

/**
 * §SPEI-ANTES V-2 enmendada / A5 (docs/API_CONTRACT_SPEI_ANTES.md §1): solo el `spei` con el plazo CUMPLIDO cuyo cobro sigue
 * `requires_action` responde `503`; los demás conservan los `409` / `503` de POOL-T1.
 */
describe('sustitución — PI que no queda `canceled`', () => {
  const answer = async (signal: NeedsPiClose, status: string) => {
    const deps: PiCloseDeps = {
      closePaymentIntent: async () => ({ closed: false, status }),
      readOrder: async () => null,
      attachWaitMaxMs: 0,
      totalWaitMs: 1_000,
    };
    const e = await closingOutsideTx(deps, async () => {
      throw signal;
    }).catch((x) => x);
    return `${e.getStatus()}:${e.code}`;
  };

  /** La señal que emite `supersedeOwnOrder` para este pedido. */
  const signalOf = async (paymentMethod: string, expiresInMs: number | null): Promise<NeedsPiClose> => {
    const order = {
      id: 'o1',
      orderNumber: 'TH-1',
      paymentMethod,
      paymentExpiresAt: expiresInMs === null ? null : new Date(Date.now() + expiresInMs),
      stripePaymentIntentId: 'pi_1',
      createdAt: new Date(Date.now() - 3_600_000),
    };
    const tx = { order: { findUnique: async () => null } };
    return OrdersService.prototype.supersedeOwnOrder
      .call({}, tx as never, { order, heldItemIds: [], heldAlive: false } as unknown as OwnReservation)
      .then(() => {
        throw new Error('sin señal');
      })
      .catch((e: NeedsPiClose) => e);
  };

  it('spei vencido + requires_action ⇒ 503', async () => {
    expect(await answer(await signalOf('spei', -1), 'requires_action')).toBe('503:PAYMENT_PROVIDER_UNAVAILABLE');
  });

  it.each(['processing', 'succeeded', 'requires_capture'])('spei vencido + %s ⇒ 409', async (status) => {
    expect(await answer(await signalOf('spei', -1), status)).toBe('409:PAYMENT_IN_PROGRESS');
  });

  it.each([
    ['spei con plazo vigente', 'spei', 60_000],
    ['spei sin fecha', 'spei', null],
    ['tarjeta (voucher vigente)', 'card', null],
  ] as const)('%s + requires_action ⇒ 409', async (_n, method, ms) => {
    expect(await answer(await signalOf(method, ms), 'requires_action')).toBe('409:PAYMENT_IN_PROGRESS');
  });
});
