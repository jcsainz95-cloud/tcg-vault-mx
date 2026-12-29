/**
 * §CARDSHOW-PUERTA §3 y §3.2 [F] (CSE-4.6, CSE-5.6): alta en la puerta, QR de pago, efectivo en dos pasos y corte.
 * El total que se enseña es el del servidor. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MostradorClient } from './MostradorClient';
import { ORDER_POLL_MS } from './DoorOrderScreen';

vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1' } }));
const qr = vi.hoisted(() => ({ text: '' }));
vi.mock('../boletos/QrCode', () => ({
  QrImage: ({ text, label }: { text: string; label: string }) => {
    qr.text = text;
    return <div role="img" aria-label={label} data-testid="pay-qr" />;
  },
}));

const CONSENT = 'Aceptó el aviso de privacidad y que no hay devoluciones, salvo que el evento se cancele';
const summary = (over: Record<string, unknown> = {}) => ({
  event: { name: 'Card Show de prueba' },
  day: { date: '2027-04-17', opensAt: '2027-04-17T16:00:00.000Z', closesAt: '2027-04-18T01:00:00.000Z' },
  sold: 40, arrived: 12, toArrive: 28, passArrived: 3, door: { card: 2, cash: 3 }, cashCents: 30000, pendingCount: 0, sells: { card: true, cash: true }, ...over,
});
const offer = { days: [{ dayId: 'd1', date: '2027-04-17', unitCents: 10000 }] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const err = (code: string, status = 409, details: unknown = {}) => json({ error: { code, details } }, status);

type Call = { method: string; path: string; body: Record<string, unknown> | undefined };
let calls: Call[];
let answers: Record<string, () => Response | Promise<Response>>;
const sent = (key: string) => calls.filter((c) => `${c.method} ${c.path}` === key);

beforeEach(() => {
  calls = [];
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('es-MX');
  answers = {
    'GET /summary': () => json(summary()),
    'GET /offer': () => json(offer),
    'POST /orders': () => json({ orderId: 'o-1', number: 'CS-000124', accessToken: 'acceso-inventado', totalCents: 10000, reservedUntil: '2027-04-17T17:00:00.000Z' }, 201),
    'GET /orders/o-1': () => json({ number: 'CS-000124', status: 'pending', paymentMethod: null, totalCents: 10000 }),
    'POST /orders/o-1/cash': () => json({ number: 'CS-000124', status: 'paid', totalCents: 10000 }),
    'POST /orders/o-1/cancel': () => json({ status: 'cancelled' }),
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = url.replace('http://api.test/api/v1/card-show', '').replace('/mostrador', '');
    const method = init.method ?? 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const answer = answers[`${method} ${path}`];
    if (!answer) return json({}, 404);
    return answer();
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function openSale() {
  render(<MostradorClient token="enlace-inventado" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Registrar en la puerta' }));
  await screen.findByText(/por persona/);
}
function fill() {
  type('Nombre', 'Persona');
  type('Apellidos', 'Inventada');
  type('Celular', '5500000000');
  type('Correo', 'persona@example.com');
  fireEvent.click(screen.getByRole('checkbox', { name: CONSENT }));
}
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const badge = () => screen.getByTestId('door-pay-state');

describe('alta en la puerta', () => {
  it('manda el cuerpo del anexo, con el precio del servidor, y el doble toque no crea dos ventas', async () => {
    let release!: () => void;
    const made = answers['POST /orders'];
    answers['POST /orders'] = () => new Promise<Response>((r) => (release = () => r(made() as Response)));
    await openSale();
    fill();
    tap('Cobrar en efectivo');
    tap('Registrando…');
    tap('Cobrar con tarjeta');
    await waitFor(() => expect(sent('POST /orders')).toHaveLength(1));
    const body = sent('POST /orders')[0].body!;
    expect(body).toMatchObject({
      attendees: [{ firstName: 'Persona', lastName: 'Inventada', isMinor: false }],
      payer: { attendeeIndex: 0 }, phone: '5500000000', email: 'persona@example.com', expectedTotalCents: 10000, consent: true,
    });
    expect(Object.keys(body).sort()).toEqual(['attendees', 'clientKey', 'consent', 'email', 'expectedTotalCents', 'payer', 'phone']);
    await act(async () => release());
    await screen.findByRole('button', { name: 'Confirma: recibiste MX$100.00 en efectivo' });
  });

  it('sin respuesta, volver a tocar repite el MISMO clientKey', async () => {
    let fail = true;
    const made = answers['POST /orders'];
    answers['POST /orders'] = () => {
      if (fail) throw new TypeError('sin red');
      return made();
    };
    await openSale();
    fill();
    tap('Cobrar con tarjeta');
    await screen.findByText(/Sin conexión/);
    fail = false;
    tap('Cobrar con tarjeta');
    await screen.findByTestId('pay-qr');
    const keys = sent('POST /orders').map((c) => c.body!.clientKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('total cambiado: enseña el del servidor y el siguiente toque lo manda', async () => {
    let first = true;
    const made = answers['POST /orders'];
    answers['POST /orders'] = () => {
      if (!first) return made();
      first = false;
      return err('CS_TOTAL_CHANGED', 409, { totalCents: 12000 });
    };
    await openSale();
    fill();
    tap('Cobrar en efectivo');
    await screen.findByText(/MX\$120\.00/);
    tap('Cobrar en efectivo');
    await waitFor(() => expect(sent('POST /orders')).toHaveLength(2));
    expect(sent('POST /orders')[1].body!.expectedTotalCents).toBe(12000);
  });

  it.each([
    ['CS_SOLD_OUT', 'Ya no quedan lugares para hoy. No se cobró.'],
    ['CS_DOOR_CLOSED', 'La venta en la puerta no está abierta en este momento.'],
  ])('%s dice su texto del anexo', async (code, text) => {
    answers['POST /orders'] = () => err(code);
    await openSale();
    fill();
    tap('Cobrar en efectivo');
    expect((await screen.findByRole('alert')).textContent).toBe(text);
  });

  it('varios asistentes, un menor con su tutor y el pagador mayor', async () => {
    await openSale();
    fill();
    tap('Agregar persona');
    const people = screen.getAllByTestId('door-person');
    fireEvent.change(within(people[1]).getByLabelText('Nombre'), { target: { value: 'Menor' } });
    fireEvent.change(within(people[1]).getByLabelText('Apellidos'), { target: { value: 'Inventado' } });
    fireEvent.click(within(people[1]).getByRole('checkbox', { name: 'Es menor de edad' }));
    tap('Cobrar en efectivo');
    expect(sent('POST /orders')).toHaveLength(0);
    fireEvent.click(within(people[1]).getByRole('checkbox', { name: /tutor/ }));
    tap('Cobrar en efectivo');
    await waitFor(() => expect(sent('POST /orders')).toHaveLength(1));
    expect(sent('POST /orders')[0].body).toMatchObject({
      attendees: [{ isMinor: false }, { isMinor: true, guardianConsent: true }],
      payer: { attendeeIndex: 0 },
      expectedTotalCents: 20000,
    });
  });

  it('al corregir un campo se quitan los avisos; la compra creada se ve desde arriba', async () => {
    await openSale();
    tap('Cobrar en efectivo');
    expect(screen.getByText('Escribe el nombre.')).toBeTruthy();
    fill();
    expect(screen.queryByText('Escribe el nombre.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    document.documentElement.scrollTop = 900;
    tap('Cobrar en efectivo');
    await screen.findByTestId('door-order');
    expect(document.documentElement.scrollTop).toBe(0);
  });

  it('con la tarjeta apagada no se ofrece; sin nada que vender no hay alta', async () => {
    answers['GET /summary'] = () => json(summary({ sells: { card: false, cash: true } }));
    await openSale();
    expect(screen.queryByRole('button', { name: 'Cobrar con tarjeta' })).toBeNull();
    cleanup();
    answers['GET /summary'] = () => json(summary({ sells: { card: false, cash: false } }));
    render(<MostradorClient token="enlace-inventado" />);
    expect(await screen.findByRole('button', { name: 'Registrar en la puerta' })).toHaveProperty('disabled', true);
    expect(screen.getByText('La venta en la puerta no está abierta en este momento.')).toBeTruthy();
  });
});

describe('efectivo: dos pasos y «pagado» frente a «por pagar»', () => {
  it('confirma con el monto del servidor; el doble toque cobra una vez; el cuerpo no lleva monto', async () => {
    await openSale();
    fill();
    tap('Cobrar en efectivo');
    const confirm = await screen.findByRole('button', { name: 'Confirma: recibiste MX$100.00 en efectivo' });
    expect(badge().textContent).toBe('Por pagar');
    expect(sent('POST /orders/o-1/cash')).toHaveLength(0);
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(badge().textContent).toBe('Pagado'));
    expect(sent('POST /orders/o-1/cash')).toHaveLength(1);
    // §11.4: sigue sin monto; viaja solo la etiqueta del aparato.
    expect(sent('POST /orders/o-1/cash')[0].body).toEqual({ deviceLabel: expect.stringMatching(/^AP-[A-Z0-9]{4}$/) });
    expect(screen.getByRole('button', { name: 'Atender al siguiente' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancelar cobro' })).toBeNull();
  });

  it('CS_PAYMENT_IN_PROGRESS: texto del anexo y sigue «por pagar»', async () => {
    answers['POST /orders/o-1/cash'] = () => err('CS_PAYMENT_IN_PROGRESS');
    await openSale();
    fill();
    tap('Cobrar en efectivo');
    fireEvent.click(await screen.findByRole('button', { name: /Confirma: recibiste/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('El pago con tarjeta está en curso o ya se hizo. No cobres efectivo; espera el resultado.');
    expect(badge().textContent).toBe('Por pagar');
  });

  it('CS_ORDER_CLOSED con la compra vencida: texto del anexo', async () => {
    answers['POST /orders/o-1/cash'] = () => err('CS_ORDER_CLOSED');
    await openSale();
    fill();
    tap('Cobrar en efectivo');
    const confirm = await screen.findByRole('button', { name: /Confirma: recibiste/ });
    answers['GET /orders/o-1'] = () => json({ number: 'CS-000124', status: 'expired', paymentMethod: null, totalCents: 10000 });
    fireEvent.click(confirm);
    await screen.findByText('Ese cobro ya venció. Captúralo de nuevo.');
    expect(badge().textContent).toBe('No pagado');
  });
});

describe('tarjeta: QR y consulta cada 3 s', () => {
  it('el QR lleva la compra en la consulta y la llave SOLO en el fragmento; pasa solo a «Pagado»', async () => {
    let status = 'pending';
    answers['GET /orders/o-1'] = () => json({ number: 'CS-000124', status, paymentMethod: status === 'paid' ? 'card' : null, totalCents: 10000 });
    await openSale();
    fill();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    tap('Cobrar con tarjeta');
    await screen.findByTestId('pay-qr');
    expect(qr.text).toBe(`${window.location.origin}/card-show/pagar?o=o-1#t=acceso-inventado`);
    expect(screen.getByText('Que escanee este código con su celular para pagar')).toBeTruthy();
    expect(screen.getByText('Pago con tarjeta pendiente')).toBeTruthy();
    expect(badge().textContent).toBe('Por pagar');
    status = 'paid';
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ORDER_POLL_MS + 100);
    });
    await waitFor(() => expect(badge().textContent).toBe('Pagado'));
    expect(screen.queryByTestId('pay-qr')).toBeNull();
    const asked = sent('GET /orders/o-1').length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ORDER_POLL_MS * 3);
    });
    expect(sent('GET /orders/o-1')).toHaveLength(asked);
    expect(window.sessionStorage.getItem('cs-door-pay-o-1')).toBeNull();
  });

  it('«Atender al siguiente mientras paga» y volver por «pendientes» con el mismo QR', async () => {
    answers['GET /orders/pending'] = () => json({ items: [{ orderId: 'o-1', number: 'CS-000124', label: 'Persona I.', totalCents: 10000, reservedUntil: null }] });
    await openSale();
    fill();
    tap('Cobrar con tarjeta');
    await screen.findByTestId('pay-qr');
    answers['GET /summary'] = () => json(summary({ pendingCount: 1 }));
    tap('Atender al siguiente');
    expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('');
    tap(/Volver/);
    fireEvent.click(await screen.findByRole('button', { name: /Pago con tarjeta pendiente \(1\)/ }));
    const row = await screen.findByRole('button', { name: /Persona I\./ });
    expect(row.textContent).toContain('Por pagar');
    expect(row.textContent).toContain('MX$100.00');
    qr.text = '';
    fireEvent.click(row);
    await screen.findByTestId('pay-qr');
    expect(qr.text).toContain('#t=acceso-inventado');
  });

  it('«Cancelar cobro» pide un segundo toque', async () => {
    await openSale();
    fill();
    tap('Cobrar con tarjeta');
    await screen.findByTestId('pay-qr');
    tap('Cancelar cobro');
    expect(sent('POST /orders/o-1/cancel')).toHaveLength(0);
    answers['GET /orders/o-1'] = () => json({ number: 'CS-000124', status: 'cancelled', paymentMethod: null, totalCents: 10000 });
    tap('Toca otra vez para cancelar');
    await waitFor(() => expect(badge().textContent).toBe('No pagado'));
    expect(screen.queryByTestId('pay-qr')).toBeNull();
  });
});

describe('corte de caja', () => {
  beforeEach(() => {
    answers['GET /cut'] = () => json({ days: [{ dayId: 'd1', date: '2027-04-17', expectedCents: 30000, cashOrders: 3, lastCut: null }] });
    answers['POST /cut'] = () => json({ seq: 1, expectedCents: 30000, countedCents: 25000, diffCents: -5000 }, 201);
  });
  async function openCut() {
    render(<MostradorClient token="enlace-inventado" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Corte de caja' }));
    await screen.findByText('Debía haber');
  }

  it('manda lo contado en centavos, exige nota si el servidor la pide y dice «Faltan»', async () => {
    let note = false;
    const ok = answers['POST /cut'];
    answers['POST /cut'] = () => (note ? ok() : err('CS_CUT_NOTE_REQUIRED', 400));
    await openCut();
    expect(screen.getByTestId('door-cut-expected').textContent).toBe('MX$300.00');
    type('Contado', '250');
    type('Tu nombre', 'Persona de Prueba');
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText('Escribe la nota: lo contado no cuadra.');
    note = true;
    type(/^Nota/, 'billete de menos');
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText('Faltan MX$50.00');
    expect(sent('POST /cut')[1].body).toMatchObject({ dayId: 'd1', countedCents: 25000, closedByName: 'Persona de Prueba', note: 'billete de menos' });
  });

  it.each([
    [0, 'Cuadra'],
    [1500, 'Sobran MX$15.00'],
  ])('diferencia %i ⇒ «%s»', async (diffCents, text) => {
    answers['POST /cut'] = () => json({ seq: 1, expectedCents: 30000, countedCents: 30000 + diffCents, diffCents }, 201);
    await openCut();
    type('Contado', '300');
    type('Tu nombre', 'Persona de Prueba');
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText(text);
  });

  it('sin respuesta, repetir el corte manda el mismo clientKey', async () => {
    let fail = true;
    const ok = answers['POST /cut'];
    answers['POST /cut'] = () => {
      if (fail) throw new TypeError('sin red');
      return ok();
    };
    await openCut();
    type('Contado', '250');
    type('Tu nombre', 'Persona de Prueba');
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText(/Sin conexión/);
    fail = false;
    tap('Cerrar corte');
    tap(/Toca otra vez/);
    await screen.findByText('Faltan MX$50.00');
    const keys = sent('POST /cut').map((c) => c.body!.clientKey);
    expect(keys[0]).toBe(keys[1]);
  });
});
