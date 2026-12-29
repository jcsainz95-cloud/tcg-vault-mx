/** `/card-show/pagar` (§CARDSHOW-PUERTA §3 y §3.2): el celular del cliente. Datos inventados. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

  it('no se indexa ni manda referente', () => {
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
    expect(metadata.referrer).toBe('no-referrer');
  });
});
