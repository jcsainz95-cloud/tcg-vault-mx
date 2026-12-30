/** `/card-show/pagar` (§CARDSHOW-PUERTA §3 y §3.2): el celular del cliente. Datos inventados. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import es from '../../../../messages/es.json';
import { PayClient } from './PayClient';
import { metadata } from './page';

vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1', stripePublishableKey: 'llave-inventada' } }));
const nav = vi.hoisted(() => ({ to: '' }));
vi.mock('../navigate', async (original) => ({ ...(await original<typeof import('../navigate')>()), fullNavigate: (u: string) => (nav.to = u) }));
const modal = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('@/components/domain/StripePaymentModal', () => ({
  StripePaymentModal: (p: Record<string, unknown>) => {
    modal.props = p;
    return p.open ? <div data-testid="modal">{p.summary as React.ReactNode}</div> : null;
  },
}));

const CLOSED = 'Este cobro ya no está abierto. Pide en la puerta que lo generen de nuevo.';
const REFUND = 'Si ya se te cobró, se devuelve solo a tu tarjeta.';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let calls: { url: string; init: RequestInit }[];
let pay: () => Response;
let view: () => Response;

beforeEach(() => {
  calls = [];
  nav.to = '';
  modal.props = null;
  pay = () => json({ number: 'CS-000124', totalCents: 10000, reservedUntil: '2027-04-17T17:00:00.000Z', holdSeconds: 900, clientSecret: 'pi-inventado' });
  view = () => json({ number: 'CS-000124', status: 'expired', totalCents: 10000, tickets: [] });
  window.history.replaceState(null, '', '/card-show/pagar?o=o-1#t=acceso-inventado');
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return url.endsWith('/pay') ? pay() : view();
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('/card-show/pagar', () => {
  it('pide el cobro con la llave SOLO en la cabecera y enseña el total del servidor', async () => {
    render(<PayClient paymentMessages={es.payment} />);
    expect(await screen.findByRole('heading', { name: 'Paga tu boleto' })).toBeTruthy();
    expect((await screen.findByTestId('cs-pay-total')).textContent).toBe('MX$100.00');
    expect(calls[0].url).toBe('http://api.test/api/v1/card-show/orders/o-1/pay');
    expect(calls[0].init.method).toBe('POST');
    expect((calls[0].init.headers as Record<string, string>)['X-CS-Order-Token']).toBe('acceso-inventado');
    expect(calls.every((c) => !c.url.includes('acceso-inventado'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Pagar MX$100.00' }));
    expect(screen.getByTestId('modal').textContent).toContain('CS-000124');
    expect(modal.props).toMatchObject({ clientSecret: 'pi-inventado', amountLabel: 'MX$100.00' });
    expect(String(modal.props!.returnUrl)).not.toContain('acceso-inventado');
    (modal.props!.onConfirmed as () => void)();
    expect(nav.to).toBe('/card-show/boletos?o=o-1#t=acceso-inventado');
  });

  it.each([
    ['compra cerrada', () => json({ error: { code: 'CS_ORDER_CLOSED' } }, 409)],
    ['llave ajena o compra en línea', () => json({ error: { code: 'NOT_FOUND' } }, 404)],
  ])('%s: texto del anexo, sin botón de pagar', async (_n, answer) => {
    pay = answer;
    render(<PayClient paymentMessages={es.payment} />);
    expect(await screen.findByText(CLOSED)).toBeTruthy();
    expect(screen.getByText(REFUND)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pagar/ })).toBeNull();
    expect(nav.to).toBe('');
  });

  it('ya pagada: abre «mis boletos»', async () => {
    pay = () => json({ error: { code: 'CS_ORDER_CLOSED' } }, 409);
    view = () => json({ number: 'CS-000124', status: 'paid', totalCents: 10000, tickets: [] });
    render(<PayClient paymentMessages={es.payment} />);
    await waitFor(() => expect(nav.to).toBe('/card-show/boletos?o=o-1#t=acceso-inventado'));
  });

  it('liga incompleta: no llama a nadie', async () => {
    window.history.replaceState(null, '', '/card-show/pagar?o=o-1');
    render(<PayClient paymentMessages={es.payment} />);
    expect(await screen.findByText(CLOSED)).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('sin red: se puede reintentar', async () => {
    let fail = true;
    const ok = pay;
    pay = () => {
      if (fail) throw new TypeError('sin red');
      return ok();
    };
    render(<PayClient paymentMessages={es.payment} />);
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    fail = false;
    fireEvent.click(retry);
    expect(await screen.findByTestId('cs-pay-total')).toBeTruthy();
  });

  describe('CSB-94 · el cobro se apaga solo al agotarse `holdSeconds`', () => {
    const PAY = { number: 'CS-000124', totalCents: 10000, reservedUntil: '2027-04-17T17:00:00.000Z', holdSeconds: 30, clientSecret: 'pi-inventado' };
    const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    async function opened() {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      pay = () => json(PAY);
      view = () => json({ number: 'CS-000124', status: 'pending', totalCents: 10000, tickets: [] });
      render(<PayClient paymentMessages={es.payment} />);
      await screen.findByTestId('cs-pay-total');
    }

    it('antes hay botón; después no hay botón ni formulario y se lee el texto de cerrada', async () => {
      await opened();
      await later(25_000);
      fireEvent.click(screen.getByRole('button', { name: 'Pagar MX$100.00' }));
      expect(screen.getByTestId('modal')).toBeTruthy();
      await later(6_000);
      expect(screen.queryByTestId('modal')).toBeNull();
      expect(screen.queryByRole('button', { name: /Pagar/ })).toBeNull();
      expect(screen.getByText(CLOSED)).toBeTruthy();
      expect(screen.getByText(REFUND)).toBeTruthy();
    });

    it('cuenta con `holdSeconds`, no con la hora del celular', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2030-01-01T00:00:00.000Z') });
      pay = () => json(PAY);
      render(<PayClient paymentMessages={es.payment} />);
      await screen.findByTestId('cs-pay-total');
      await later(20_000);
      expect(screen.getByRole('button', { name: 'Pagar MX$100.00' })).toBeTruthy();
    });

    it('al volver a la pantalla (celular dormido, sin temporizadores) se revisa lo transcurrido', async () => {
      await opened();
      vi.setSystemTime(Date.now() + 3_600_000);
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect(screen.queryByRole('button', { name: /Pagar/ })).toBeNull();
    });

    it('con la confirmación en curso no se desmonta; si falla, se cierra', async () => {
      await opened();
      fireEvent.click(screen.getByRole('button', { name: 'Pagar MX$100.00' }));
      act(() => (modal.props!.onConfirmingChange as (v: boolean) => void)(true));
      await later(31_000);
      expect(screen.getByTestId('modal')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Pagar/ })).toBeNull();
      act(() => (modal.props!.onConfirmingChange as (v: boolean) => void)(false));
      expect(screen.queryByTestId('modal')).toBeNull();
      expect(screen.getByText(CLOSED)).toBeTruthy();
    });

    it('`holdSeconds` 0 ⇒ nunca hay botón', async () => {
      pay = () => json({ ...PAY, holdSeconds: 0 });
      render(<PayClient paymentMessages={es.payment} />);
      expect(await screen.findByText(CLOSED)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Pagar/ })).toBeNull();
    });

    it('cobrada en efectivo mientras tanto: al vencer se abren sus boletos', async () => {
      await opened();
      view = () => json({ number: 'CS-000124', status: 'paid', totalCents: 10000, tickets: [] });
      await later(31_000);
      await waitFor(() => expect(nav.to).toBe('/card-show/boletos?o=o-1#t=acceso-inventado'));
    });
  });

  it('cerrada y sin poder leer el estado: se ofrece reintentar, no se promete devolución', async () => {
    pay = () => json({ error: { code: 'CS_ORDER_CLOSED' } }, 409);
    view = () => json({}, 500);
    render(<PayClient paymentMessages={es.payment} />);
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.queryByText(REFUND)).toBeNull();
  });

  it('no se indexa ni manda referente', () => {
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
    expect(metadata.referrer).toBe('no-referrer');
  });
});
