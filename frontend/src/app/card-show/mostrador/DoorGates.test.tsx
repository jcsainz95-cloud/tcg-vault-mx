/**
 * §CARDSHOW-PUERTA §11 [F] (arreglos tras compuertas): reintento con `attemptId` (CSB-95), corte que se refresca (CSB-96),
 * búsqueda y etiqueta del aparato (CSB-97) y cobro pendiente sin QR (CSB-98). Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MostradorClient } from './MostradorClient';
import { CUT_POLL_MS } from './DoorCut';

vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1' } }));
vi.mock('../boletos/QrCode', () => ({ QrImage: ({ label }: { label: string }) => <div role="img" aria-label={label} data-testid="pay-qr" /> }));
vi.mock('./Scanner', () => ({
  Scanner: ({ onRead }: { onRead: (t: string) => void }) => (
    <button type="button" onClick={() => onRead('zUWwgLxDBYpKmWcG29L4uQ')}>
      leer-qr
    </button>
  ),
}));

const summary = (over: Record<string, unknown> = {}) => ({
  event: { name: 'Card Show de prueba' },
  day: { date: '2027-04-17', opensAt: '2027-04-17T16:00:00.000Z', closesAt: '2027-04-18T01:00:00.000Z' },
  sold: 40, arrived: 12, toArrive: 28, passArrived: 3, door: { card: 0, cash: 0 }, cashCents: 0, pendingCount: 1, sells: { card: true, cash: true }, ...over,
});
const OK = { result: 'ok', kind: 'day', id: 't-1', attendee: 'Persona Inventada', isMinor: false, number: 'CS-000123', date: '2027-04-17' };
const ITEM = { kind: 'day', id: 't-1', attendee: 'Persona Inventada', isMinor: false, number: 'CS-000123', origin: 'online', date: '2027-04-17', arrivedAt: null, used: null, entries: null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const err = (code: string, status = 409, details: unknown = {}) => json({ error: { code, details } }, status);

type Call = { method: string; path: string; body: Record<string, unknown> | undefined };
let calls: Call[];
let answers: Record<string, () => Response | Promise<Response>>;
const sent = (key: string) => calls.filter((c) => `${c.method} ${c.path}` === key);
const searched = () => calls.filter((c) => c.path.startsWith('/tickets'));

beforeEach(() => {
  calls = [];
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('es-MX');
  answers = {
    'GET /summary': () => json(summary()),
    'GET /offer': () => json({ days: [] }),
    'POST /scan': () => json(OK),
    'POST /checkin': () => json(OK),
    'GET /orders/pending': () => json({ items: [{ orderId: 'o-9', number: 'CS-000130', label: 'Persona I.', totalCents: 10000, reservedUntil: null }] }),
    'GET /orders/o-9': () => json({ number: 'CS-000130', status: 'pending', paymentMethod: null, totalCents: 10000 }),
    'POST /orders/o-9/cash': () => json({ number: 'CS-000130', status: 'paid', totalCents: 10000 }),
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = url.replace('http://api.test/api/v1/card-show', '').replace('/mostrador', '');
    const method = init.method ?? 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const answer = answers[`${method} ${path.split('?')[0]}`];
    if (path.startsWith('/tickets')) return json({ items: [ITEM] });
    return answer ? answer() : json({}, 404);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const mount = () => render(<MostradorClient token="enlace-inventado" />);
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const UUID = /^[0-9a-f-]{36}$/;

describe('CSB-95 · attemptId', () => {
  it('«Reintentar» repite el mismo `attemptId`; otra lectura lleva otro', async () => {
    let fail = true;
    answers['POST /scan'] = () => {
      if (fail) throw new TypeError('respuesta perdida');
      return json(OK);
    };
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Escanear' }));
    tap('leer-qr');
    fail = false;
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('heading', { name: 'Pasa' });
    tap('Siguiente');
    tap('leer-qr');
    await screen.findByRole('heading', { name: 'Pasa' });
    const ids = sent('POST /scan').map((c) => c.body!.attemptId as string);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toMatch(UUID);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('«Marcar llegada» manda `attemptId`, nuevo en cada toque', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Buscar por nombre o número de compra' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'per' } });
    for (let i = 0; i < 2; i++) {
      fireEvent.click(await screen.findByRole('button', { name: /Marcar llegada/ }));
      await screen.findByRole('heading', { name: 'Pasa' });
      tap('Siguiente');
      if (i === 0) fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'per' } });
    }
    const ids = sent('POST /checkin').map((c) => c.body!.attemptId as string);
    expect(ids[0]).toMatch(UUID);
    expect(ids[1]).toMatch(UUID);
    expect(ids[1]).not.toBe(ids[0]);
  });
});

describe('CSB-97 · búsqueda', () => {
  const open = async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Buscar por nombre o número de compra' }));
    return screen.getByRole('searchbox');
  };

  it('con 2 letras no pregunta y la pantalla lo dice; con 3 sí', async () => {
    const box = await open();
    expect(screen.getByText('Al menos 3 letras, o el número de compra.')).toBeTruthy();
    fireEvent.change(box, { target: { value: 'pe' } });
    await wait(450);
    expect(searched()).toHaveLength(0);
    fireEvent.change(box, { target: { value: 'per' } });
    await screen.findByTestId('door-row');
  });

  it.each(['1', '12', 'CS-7', 'cs000123'])('el número de compra «%s» busca', async (q) => {
    const box = await open();
    fireEvent.change(box, { target: { value: q } });
    await screen.findByTestId('door-row');
    expect(searched().at(-1)!.path).toBe(`/tickets?q=${q}`);
  });

  it('sin día de evento hoy no hay búsqueda, y se dice', async () => {
    answers['GET /summary'] = () => json(summary({ event: null, day: null, pendingCount: 0, sells: { card: false, cash: false } }));
    mount();
    const button = await screen.findByRole('button', { name: 'Buscar por nombre o número de compra' });
    expect(button).toHaveProperty('disabled', true);
    expect(screen.getByText('Hoy no hay día de evento: no se busca por nombre y los escaneos no registran entrada.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Escanear' }));
    expect(screen.getByRole('button', { name: 'Buscar por nombre o número de compra' })).toHaveProperty('disabled', true);
  });
});

describe('CSB-97 · etiqueta del aparato', () => {
  it('se genera sola, se muestra, se conserva y viaja en `cash`', async () => {
    mount();
    const label = (await screen.findByTestId('door-device')).textContent!.match(/AP-[A-Z0-9]{4}/)![0];
    expect(window.localStorage.getItem('cs-door-device')).toBe(label);
    cleanup();
    mount();
    expect((await screen.findByTestId('door-device')).textContent).toContain(label);
    fireEvent.click(screen.getByRole('button', { name: /Pago con tarjeta pendiente \(1\)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Persona I\./ }));
    tap('Cobrar en efectivo');
    tap(/Confirma: recibiste/);
    await waitFor(() => expect(sent('POST /orders/o-9/cash')).toHaveLength(1));
    expect(sent('POST /orders/o-9/cash')[0].body).toEqual({ deviceLabel: label });
  });

  it('dos aparatos, dos etiquetas', async () => {
    mount();
    const first = (await screen.findByTestId('door-device')).textContent;
    cleanup();
    window.localStorage.clear();
    mount();
    expect((await screen.findByTestId('door-device')).textContent).not.toBe(first);
  });
});

describe('CSB-98 · pendiente abierto en un teléfono sin su QR', () => {
  const WARN = 'Si está pagando con tarjeta, no cobres efectivo.';
  const open = async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /Pago con tarjeta pendiente \(1\)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Persona I\./ }));
    await screen.findByTestId('door-order');
  };
  const primary = () => screen.queryAllByRole('button').filter((b) => b.className.split(' ').includes('bg-text'));

  it('dice el aviso, no hay botón principal y el efectivo conserva el segundo toque', async () => {
    await open();
    expect(screen.getByText(WARN)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Confirma: recibiste/ })).toBeNull();
    expect(primary()).toHaveLength(0);
    tap('Cobrar en efectivo');
    expect(sent('POST /orders/o-9/cash')).toHaveLength(0);
    expect(primary()).toHaveLength(0);
    tap('Confirma: recibiste MX$100.00 en efectivo');
    await waitFor(() => expect(sent('POST /orders/o-9/cash')).toHaveLength(1));
  });

  it('en inglés', async () => {
    window.localStorage.setItem('cs-mostrador-lang', 'en');
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /Card payment pending \(1\)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Persona I\./ }));
    expect(await screen.findByText('If they are paying by card, do not take cash.')).toBeTruthy();
  });

  it('en el teléfono que capturó (con QR) no sale el aviso', async () => {
    window.sessionStorage.setItem('cs-door-pay-o-9', 'acceso-inventado');
    await open();
    expect(screen.queryByText(WARN)).toBeNull();
    expect(screen.getByTestId('pay-qr')).toBeTruthy();
  });
});

describe('CSB-96 · el corte ve cada cobro', () => {
  const changed = (amount: string) => `Entró otro cobro en efectivo. Ahora debía haber ${amount}; cuenta otra vez.`;
  let expected: number;
  let orders: number;
  beforeEach(() => {
    expected = 30000;
    orders = 3;
    answers['GET /cut'] = () => json({ days: [{ dayId: 'd1', date: '2027-04-17', expectedCents: expected, cashOrders: orders, lastCut: null }] });
    answers['POST /cut'] = () => json({ seq: 1, expectedCents: expected, countedCents: 25000, diffCents: 25000 - expected }, 201);
  });
  async function openCut() {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Corte de caja' }));
    await screen.findByText('Debía haber');
    type('Contado', '250');
    type('Tu nombre', 'Persona de Prueba');
    type(/^Nota/, 'billete de menos');
  }
  const figure = () => screen.getByTestId('door-cut-expected').textContent;

  it('manda `seenExpectedCents`, el «Debía haber» en pantalla', async () => {
    await openCut();
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText('Faltan MX$50.00');
    expect(sent('POST /cut')[0].body).toMatchObject({ seenExpectedCents: 30000 });
  });

  it('relee cada 5 s: cifra nueva, aviso, confirmación desarmada y lo capturado intacto', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openCut();
    tap('Cerrar corte');
    screen.getByRole('button', { name: /Toca otra vez/ });
    expected = 40000;
    orders = 4;
    expect(CUT_POLL_MS).toBe(5000);
    await act(() => vi.advanceTimersByTimeAsync(CUT_POLL_MS + 100));
    expect(figure()).toBe('MX$400.00');
    expect(screen.getByText(changed('MX$400.00'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Toca otra vez/ })).toBeNull();
    expect((screen.getByLabelText('Contado') as HTMLInputElement).value).toBe('250');
    expect((screen.getByLabelText(/^Nota/) as HTMLInputElement).value).toBe('billete de menos');
    expect(sent('POST /cut')).toHaveLength(0);
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText('Faltan MX$150.00');
    expect(sent('POST /cut')[0].body).toMatchObject({ seenExpectedCents: 40000 });
  });

  it('`409 CS_CUT_EXPECTED_CHANGED` ⇒ cifra del servidor y aviso; ningún corte', async () => {
    let first = true;
    const ok = answers['POST /cut'];
    answers['POST /cut'] = () => {
      if (!first) return ok();
      first = false;
      expected = 45000;
      return err('CS_CUT_EXPECTED_CHANGED', 409, { expectedCents: 45000 });
    };
    await openCut();
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText(changed('MX$450.00'));
    expect(figure()).toBe('MX$450.00');
    screen.getByRole('button', { name: 'Cerrar corte' });
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText('Faltan MX$200.00');
    const [a, b] = sent('POST /cut').map((c) => c.body!);
    expect(b.seenExpectedCents).toBe(45000);
    expect(b.clientKey).not.toBe(a.clientKey);
  });

  it('la primera carga falla y «Reintentar» funciona: el aviso de error se quita', async () => {
    const ok = answers['GET /cut'];
    answers['GET /cut'] = () => {
      throw new TypeError('sin red');
    };
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Corte de caja' }));
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    answers['GET /cut'] = ok;
    fireEvent.click(retry);
    await screen.findByText('Debía haber');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('en inglés', async () => {
    window.localStorage.setItem('cs-mostrador-lang', 'en');
    answers['POST /cut'] = () => err('CS_CUT_EXPECTED_CHANGED', 409, { expectedCents: 45000 });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Cash count' }));
    await screen.findByText('Expected');
    type('Counted', '250');
    type('Your name', 'Test Person');
    tap('Close count');
    tap(/Tap again/);
    await screen.findByText('Another cash payment came in. Expected is now MX$450.00; count again.');
  });

  it('corte guardado con la respuesta perdida: al cambiar la cifra se repite ESE intento y sale su resultado, no un segundo corte', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let lost = true;
    answers['POST /cut'] = () => {
      if (lost) {
        lost = false;
        expected = 0;
        orders = 0;
        throw new TypeError('respuesta perdida');
      }
      return json({ seq: 1, expectedCents: 30000, countedCents: 25000, diffCents: -5000 });
    };
    await openCut();
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText(/Sin conexión/);
    await act(() => vi.advanceTimersByTimeAsync(CUT_POLL_MS + 100));
    await screen.findByText('Faltan MX$50.00');
    const [a, b] = sent('POST /cut').map((c) => c.body!);
    expect(b).toEqual(a);
  });

  it('el día se cortó desde otro teléfono y ya no está: se dice', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openCut();
    answers['GET /cut'] = () => json({ days: [] });
    await act(() => vi.advanceTimersByTimeAsync(CUT_POLL_MS + 100));
    expect(screen.getByText('Ese día ya se cortó desde otro teléfono.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cerrar corte' })).toBeNull();
  });
});
