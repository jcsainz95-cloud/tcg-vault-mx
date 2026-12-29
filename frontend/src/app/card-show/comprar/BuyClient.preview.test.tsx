// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.tcghunt.mx/card-show/comprar"}
/**
 * §CARDSHOW-BOLETOS §11 (CSB-26, CSB-38, CSB-46): la liga de prueba «Comprar antes de abrir». El token llega en el
 * fragmento, se guarda para la pestaña, sale de la dirección antes de medir y viaja SOLO en `offer` y al crear la compra.
 */
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import es from '../../../../messages/es.json';
import { config } from '@/lib/config';
import { serializeConsent } from '@/lib/measurement/consent';
import { setRuntimeConsent, track } from '@/lib/measurement/track';
import { CardShowMeasurement } from '@/components/consent/CardShowMeasurement';
import { formTokenTiming } from '../_components/form-shared';
import { BuyClient } from './BuyClient';
import { forgetPreviewToken } from './preview';

vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PaymentElement: () => null,
  useStripe: () => null,
  useElements: () => null,
}));
vi.mock('@stripe/stripe-js', () => ({ loadStripe: () => Promise.resolve(null) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
vi.mock('next/navigation', () => ({ usePathname: () => '/card-show/comprar' }));
vi.mock('@/content/legal/measurement-disclosure', () => ({ MEASUREMENT_DISCLOSURE: null }));

const TOKEN = 'liga-de-prueba-inventada';
const OK = 'Compra de prueba: se cobra de verdad.';
const BAD = 'Tu liga de prueba no sirve. Genera otra en el panel.';
const D1 = 'd1111111-1111-4111-8111-111111111111';
const PASS = { year: 2027, selling: true, unitCents: 15000, shareCents: 5000, left: 'available', entries: 3, onCancel: 'share', eventId: 'ev-pass' };
const DAYS = [{ dayId: D1, date: '2027-04-17', unitCents: 6000, buyable: true, left: 'available' }];
const OPEN = { eventId: 'ev-1', selling: true, tier: 'early', maxPerOrder: 6, pass: PASS, days: DAYS };
const CLOSED = {
  eventId: 'ev-1', selling: false, reason: 'notOpenYet', tier: null, maxPerOrder: 6,
  pass: { ...PASS, selling: false, reason: 'notOpenYet' }, days: [{ ...DAYS[0], buyable: false }],
};

type Call = { path: string; headers: Record<string, string>; body: string };
let calls: Call[];
let offer: (preview: string | undefined) => unknown;
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });
const sent = () => JSON.stringify(((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? []).map((a) => Array.from(a)));
const carrying = () => calls.filter((c) => JSON.stringify(c).includes(TOKEN));

let useMocks: boolean;
beforeEach(() => {
  useMocks = config.useMocks;
  (config as { useMocks: boolean }).useMocks = false;
  Object.assign(formTokenTiming, { minAgeMs: 0, slackMs: 0 });
  calls = [];
  offer = (p) => (p === TOKEN ? { ...OPEN, preview: true } : p ? { ...CLOSED, preview: false } : CLOSED);
  window.sessionStorage.clear();
  forgetPreviewToken();
  window.history.replaceState(null, '', '/card-show/comprar');
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const path = url.pathname.replace(/^.*\/card-show/, '');
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ path: path + url.search, headers, body: String(init?.body ?? '') });
    if (path === '/offer') return json(offer(headers['x-cs-preview']));
    if (path === '/form-token') return json({ formToken: 'ft-1' });
    if (path === '/orders') return json({ orderId: 'o-1', number: 'CS-000001', accessToken: 'AT', totalCents: 6000, reservedUntil: null, holdSeconds: null, clientSecret: 'pi_1_secret_x' }, 201);
    return json({ number: 'CS-000001', status: 'pending', kind: 'day', tickets: [] });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  (config as { useMocks: boolean }).useMocks = useMocks;
  setRuntimeConsent(null);
  const w = window as unknown as Record<string, unknown>;
  delete w.gtag;
  delete w.dataLayer;
  delete w.next;
  document.querySelectorAll('script[data-th-measurement]').forEach((s) => s.remove());
});

const open = (tail: string) => window.history.replaceState(null, '', `/card-show/comprar${tail}`);
const show = () => render(<BuyClient paymentMessages={es.payment} />);
function buy() {
  const who = screen.getAllByTestId('cs-person')[0];
  fireEvent.change(within(who).getByLabelText('Nombre'), { target: { value: 'Ana' } });
  fireEvent.change(within(who).getByLabelText('Apellido'), { target: { value: 'Prueba' } });
  fireEvent.change(screen.getByLabelText('Celular (10 dígitos)'), { target: { value: '55 1234 5678' } });
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'ana@ejemplo.test' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Acepto el/ }));
  fireEvent.click(screen.getByRole('button', { name: /Continuar al pago/ }));
}

describe('liga de prueba', () => {
  it('limpia la dirección, avisa que se cobra y manda X-CS-Preview SOLO en offer y al crear la compra', async () => {
    open(`#preview=${TOKEN}`);
    show();
    expect(await screen.findByText(OK)).toBeInTheDocument();
    expect(window.location.href).not.toContain('SECRETO');
    expect(window.location.hash).toBe('');
    buy();
    await waitFor(() => expect(calls.some((c) => c.path === '/orders')).toBe(true));
    // La pantalla de pago consulta la compra: ni esa petición ni el token de formulario llevan la liga.
    await waitFor(() => expect(calls.map((c) => c.path)).toContain('/orders/o-1'));
    expect(calls.map((c) => c.path)).toContain('/form-token?purpose=leads');
    expect(carrying().map((c) => c.path)).toEqual(['/offer', '/orders']);
    for (const c of carrying()) {
      expect(c.headers['x-cs-preview']).toBe(TOKEN);
      expect(c.body).not.toContain('SECRETO');
      expect(c.path).not.toContain('SECRETO');
    }
    expect(window.sessionStorage.getItem('cs-buy-v1')).not.toContain('SECRETO');
  });

  it('CSB-46: la dirección ya está limpia en el primer efecto (antes de medir) y ningún envío a la medición lleva el token', async () => {
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
    vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', 'G-TEST1234');
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_E2E_NOTICE_VERSION', 'e2e-1');
    document.cookie = `th_consent=${serializeConsent({ analytics: true, ads: true, noticeVersion: 'e2e-1', savedOn: '2027-01-20' })}; Path=/`;
    (window as unknown as { next?: unknown }).next = { router: { push: vi.fn(), replace: vi.fn() } };
    open(`?pase#preview=${TOKEN}`);
    const seen: string[] = [];
    function Probe() {
      useEffect(() => {
        seen.push(window.location.href);
      }, []);
      return null;
    }
    render(
      <>
        <Probe />
        <BuyClient paymentMessages={es.payment} />
        <CardShowMeasurement />
      </>,
    );
    expect(seen).toEqual(['https://www.tcghunt.mx/card-show/comprar?pase']);
    await screen.findByText(OK);
    track('page_view', { page_location: window.location.href });
    expect(sent()).not.toContain('SECRETO');
  });

  it('con ?pase la liga abre el pase', async () => {
    open(`?pase#preview=${TOKEN}`);
    show();
    await screen.findByText(OK);
    expect(screen.getByRole('radio', { name: /Pase anual/ })).toBeChecked();
  });

  it('al recargar la pestaña la liga sigue valiendo', async () => {
    open(`#preview=${TOKEN}`);
    show();
    await screen.findByText(OK);
    cleanup();
    calls = [];
    show();
    await screen.findByText(OK);
    expect(calls[0].headers['x-cs-preview']).toBe(TOKEN);
  });

  it('con sessionStorage que lanza (Safari privado) la compra de prueba funciona en esa pestaña', async () => {
    const boom = () => {
      throw new DOMException('denegado', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom);
    open(`#preview=${TOKEN}`);
    show();
    await screen.findByText(OK);
    buy();
    await waitFor(() => expect(carrying().map((c) => c.path)).toEqual(['/offer', '/orders']));
  });

  it('CSB-46: liga vencida o alterada: aviso, se borra y la pantalla se porta como con el público', async () => {
    open('#preview=vencido-SECRETO');
    show();
    expect(await screen.findByText(BAD)).toBeInTheDocument();
    expect(screen.queryByText(OK)).toBeNull();
    expect(screen.queryByRole('button', { name: /Continuar al pago/ })).toBeNull();
    expect(JSON.stringify(window.sessionStorage)).not.toContain('SECRETO');
    cleanup();
    calls = [];
    show();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].headers['x-cs-preview']).toBeUndefined();
  });

  it('pegar otra liga en la misma pestaña la toma y limpia la dirección', async () => {
    open('#preview=vencido');
    show();
    await screen.findByText(BAD);
    window.location.hash = `preview=${TOKEN}`;
    expect(await screen.findByText(OK)).toBeInTheDocument();
    expect(screen.queryByText(BAD)).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('sin liga no hay cabecera ni avisos', async () => {
    offer = () => OPEN;
    show();
    await screen.findByRole('button', { name: /Continuar al pago/ });
    expect(screen.queryByText(OK)).toBeNull();
    expect(screen.queryByText(BAD)).toBeNull();
    expect(calls[0].headers['x-cs-preview']).toBeUndefined();
  });
});
