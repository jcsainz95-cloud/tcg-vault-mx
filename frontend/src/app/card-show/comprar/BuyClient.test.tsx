/**
 * §CARDSHOW-BOLETOS E2 · comprar y pagar (CSB-5, CSB-7, CSB-13, CSB-14, CSB-25, CSB-34). Se ejercita la pantalla con la
 * API real del navegador (`fetch` de mentira) y el modal de pago de la tienda en su rama real, con Stripe doblado.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import es from '../../../../messages/es.json';
import { config } from '@/lib/config';
import { formTokenTiming } from '../_components/form-shared';
import { BuyClient } from './BuyClient';

const stripe = vi.hoisted(() => ({ confirm: vi.fn(), secrets: [] as string[] }));
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children, options }: { children: React.ReactNode; options: { clientSecret: string } }) => {
    stripe.secrets.push(options.clientSecret);
    return <>{children}</>;
  },
  PaymentElement: ({ onReady }: { onReady?: () => void }) => <button type="button" data-testid="stripe-ready" onClick={() => onReady?.()}>listo</button>,
  useStripe: () => ({ confirmPayment: stripe.confirm }),
  useElements: () => ({}),
}));
vi.mock('@stripe/stripe-js', () => ({ loadStripe: () => Promise.resolve(null) }));
const nav = vi.hoisted(() => vi.fn());
vi.mock('../navigate', async (orig) => ({ ...(await orig<typeof import('../navigate')>()), fullNavigate: nav }));
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));

const D1 = 'd1111111-1111-4111-8111-111111111111';
const D2 = 'd2222222-2222-4222-8222-222222222222';
const PASS = { year: 2027, selling: true, unitCents: 15000, shareCents: 5000, left: 'available', entries: 3, onCancel: 'share', eventId: 'ev-pass' };
const OFFER = {
  eventId: 'ev-1', selling: true, tier: 'early', earlyLastDay: null, maxPerOrder: 6, pass: PASS,
  days: [
    { dayId: D1, date: '2027-04-17', unitCents: 6000, buyable: true, left: 'available' },
    { dayId: D2, date: '2027-04-18', unitCents: 6000, buyable: true, left: 3 },
  ],
};
const CREATED = { orderId: 'o-1', number: 'CS-000001', accessToken: 'TOK-SECRETO', totalCents: 24000, reservedUntil: null as string | null, holdSeconds: null as number | null, clientSecret: 'pi_1_secret_x' };

type Call = { path: string; body?: Record<string, unknown> };
let calls: Call[];
let offers: unknown[];
let posts: (() => Response)[];
let status: string;
let tokens: number;
const json = (b: unknown, s = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(b), { status: s, headers: h });
const fail = (s: number, code: string, details: Record<string, unknown> = {}, h: Record<string, string> = {}) => () => json({ error: { code, details } }, s, h);
const orderPosts = () => calls.filter((c) => c.path === '/orders');

let useMocks: boolean;
beforeEach(() => {
  useMocks = config.useMocks;
  (config as { useMocks: boolean }).useMocks = false;
  Object.assign(formTokenTiming, { minAgeMs: 0, slackMs: 0 });
  calls = [];
  offers = [OFFER];
  posts = [() => json(CREATED, 201)];
  status = 'pending';
  tokens = 0;
  stripe.secrets.length = 0;
  stripe.confirm.mockReset().mockResolvedValue({ paymentIntent: { status: 'succeeded' } });
  nav.mockReset();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/card-show/comprar');
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname.replace(/^.*\/card-show/, '');
    calls.push({ path, body: init?.body ? JSON.parse(init.body as string) : undefined });
    if (path === '/offer') return json(offers.length > 1 ? offers.shift() : offers[0]);
    if (path === '/form-token') return json({ formToken: `tok-${++tokens}` });
    if (path === '/orders') return (posts.length > 1 ? posts.shift()! : posts[0])();
    return json({ number: 'CS-000001', status, kind: 'day', tickets: [] });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  (config as { useMocks: boolean }).useMocks = useMocks;
});

const show = () => render(<BuyClient paymentMessages={es.payment} />);
const people = () => screen.getAllByTestId('cs-person');
const type = (scope: HTMLElement, label: string, value: string) => fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
const name = (i: number, first: string, last: string) => {
  type(people()[i], 'Nombre', first);
  type(people()[i], 'Apellido', last);
};
const day = (i: number, re: RegExp) => fireEvent.click(within(people()[i]).getByRole('checkbox', { name: re }));
const contact = () => {
  fireEvent.change(screen.getByLabelText('Celular (10 dígitos)'), { target: { value: '55 1234 5678' } });
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'ana@ejemplo.test' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Acepto el/ }));
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: /Continuar al pago|Confirmar y pagar/ }));
/** Dos personas, dos días. */
async function fill() {
  show();
  await screen.findByText('A los niños menores de 12 años no se les cobra');
  name(0, 'Ana', 'Prueba');
  day(0, /17 de abril/);
  day(0, /18 de abril/);
  fireEvent.click(screen.getByRole('button', { name: 'Agregar otra persona' }));
  name(1, 'Beto', 'Prueba');
  contact();
}

describe('elegir boletos', () => {
  it('2 personas en 2 días: total a la vista antes de pagar y cuerpo con los días de cada quien', async () => {
    await fill();
    expect(screen.getByTestId('cs-total')).toHaveTextContent('MX$240.00');
    submit();
    await waitFor(() => expect(orderPosts()).toHaveLength(1));
    expect(orderPosts()[0].body).toEqual({
      kind: 'day', eventId: 'ev-1', clientKey: expect.stringMatching(/^[0-9a-f-]{36}$/), formToken: 'tok-1',
      attendees: [
        { firstName: 'Ana', lastName: 'Prueba', isMinor: false, dayIds: [D1, D2] },
        { firstName: 'Beto', lastName: 'Prueba', isMinor: false, dayIds: [D1, D2] },
      ],
      payer: { attendeeIndex: 0 }, phone: '55 1234 5678', email: 'ana@ejemplo.test', expectedTotalCents: 24000, consent: true,
    });
  });

  it('CSB-13: texto de menores sin campos para ellos; ni «gratis», ni «IVA», ni confirmar correo, ni casilla de avisos', async () => {
    show();
    await screen.findByText('A los niños menores de 12 años no se les cobra');
    expect(document.body.textContent).not.toMatch(/gratis|\bIVA\b|confirma tu correo|publicidad|novedades/i);
    expect(screen.queryByLabelText(/nacimiento|edad del niño|dirección|identificación/i)).toBeNull();
    expect(screen.getAllByLabelText(/Correo/)).toHaveLength(1);
    expect(screen.getByTestId('cs-terms')).toHaveTextContent('«Sin devoluciones, salvo que el evento se cancele»');
    expect(screen.getByLabelText('Celular (10 dígitos)')).toHaveAttribute('type', 'tel');
    expect(screen.getByLabelText('Correo')).toHaveAttribute('type', 'email');
  });

  it('menor de 12 a 17: pide la autorización de quien paga y no puede ser quien paga', async () => {
    await fill();
    fireEvent.click(within(people()[0]).getByRole('checkbox', { name: /menor de edad/ }));
    submit();
    expect(await within(people()[0]).findByText('Falta tu autorización para esta persona menor de edad.')).toBeInTheDocument();
    expect(orderPosts()).toHaveLength(0);
    fireEvent.click(within(people()[0]).getByRole('checkbox', { name: /Autorizo su entrada/ }));
    submit();
    await waitFor(() => expect(orderPosts()).toHaveLength(1));
    expect(orderPosts()[0].body).toMatchObject({ payer: { attendeeIndex: 1 }, attendees: [{ isMinor: true, guardianConsent: true }, { isMinor: false }] });
  });

  it('faltan datos: error junto a cada campo, foco al primero y nada se envía', async () => {
    show();
    await screen.findByText('A los niños menores de 12 años no se les cobra');
    submit();
    await waitFor(() => expect(within(people()[0]).getByLabelText('Nombre')).toHaveFocus());
    expect(within(people()[0]).getByLabelText('Nombre')).toHaveAccessibleDescription('Escribe el nombre (solo letras).');
    expect(screen.getByText('Elige al menos un día para esta persona.')).toBeInTheDocument();
    expect(screen.getByText('Escribe un correo válido.')).toBeInTheDocument();
    expect(orderPosts()).toHaveLength(0);
  });

  it('quien paga es otra persona: viaja su nombre', async () => {
    await fill();
    fireEvent.click(screen.getByRole('radio', { name: 'Soy otra persona' }));
    const payer = screen.getByRole('heading', { name: 'Quien paga' }).parentElement as HTMLElement;
    type(payer, 'Nombre', 'Carla');
    type(payer, 'Apellido', 'Prueba');
    submit();
    await waitFor(() => expect(orderPosts()).toHaveLength(1));
    expect(orderPosts()[0].body?.payer).toEqual({ firstName: 'Carla', lastName: 'Prueba' });
  });

  it.each([
    ['share', 'te devolvemos MX$50.00 por esa entrada.'],
    ['all', 'te devolvemos lo que no se te haya devuelto del pase y deja de valer.'],
    ['none', 'Sin devoluciones, aunque una edición se cancele o no se realice.'],
  ])('CSB-25: Pase anual con regla `%s`: su texto, 2 pases sin días y la regla viaja', async (onCancel, text) => {
    offers = [{ ...OFFER, pass: { ...PASS, onCancel } }];
    posts = [() => json({ ...CREATED, totalCents: 30000 }, 201)];
    show();
    fireEvent.click(await screen.findByRole('radio', { name: /Pase anual 2027/ }));
    expect(screen.getByTestId('cs-terms')).toHaveTextContent(text);
    name(0, 'Ana', 'Prueba');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar otra persona' }));
    name(1, 'Beto', 'Prueba');
    contact();
    expect(screen.queryByText('¿Qué día o días?')).toBeNull();
    expect(screen.getByTestId('cs-total')).toHaveTextContent('MX$300.00');
    submit();
    await waitFor(() => expect(orderPosts()).toHaveLength(1));
    expect(orderPosts()[0].body).toMatchObject({ kind: 'pass', eventId: 'ev-pass', expectedOnCancel: onCancel, expectedTotalCents: 30000 });
    expect(JSON.stringify(orderPosts()[0].body)).not.toContain('dayIds');
  });

  it('regla `share` sin el monto del servidor: el pase no se vende (nunca se calcula aquí)', async () => {
    offers = [{ ...OFFER, pass: { ...PASS, shareCents: undefined } }];
    show();
    expect(await screen.findByRole('radio', { name: /Pase anual 2027/ })).toBeDisabled();
    expect(document.body.textContent).not.toContain('MX$50.00');
  });

  it('quien ya compró llega a «Reenviar mis boletos», con o sin venta', async () => {
    show();
    expect(await screen.findByRole('link', { name: 'Reenviar mis boletos' })).toHaveAttribute('href', '/card-show/reenviar');
    cleanup();
    offers = [{ ...OFFER, selling: false, reason: 'closed', pass: null }];
    show();
    expect(await screen.findByRole('link', { name: 'Reenviar mis boletos' })).toBeInTheDocument();
  });

  it('nada a la venta: el texto del motivo y ningún formulario', async () => {
    offers = [{ ...OFFER, selling: false, reason: 'notOpenYet', pass: null }];
    show();
    expect(await screen.findByText('La venta abre pronto')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Continuar/ })).toBeNull();
  });
});

describe('«Comprar Pase anual» y la casilla del texto visto (enmienda 4-ter)', () => {
  const box = () => screen.getByRole('checkbox', { name: /Acepto el/ });
  const passRadio = () => screen.getByRole('radio', { name: /Pase anual 2027/ });
  const PRICIER = { ...OFFER, pass: { ...PASS, unitCents: 16000, shareCents: 5333 } };
  async function accept() {
    show();
    fireEvent.click(await screen.findByRole('radio', { name: /Pase anual 2027/ }));
    name(0, 'Ana', 'Prueba');
    contact();
    expect(box()).toBeChecked();
  }

  it('`?pase` abre con el pase elegido, también sobre un borrador guardado de boleto del día', async () => {
    show();
    await screen.findByText('A los niños menores de 12 años no se les cobra');
    name(0, 'Ana', 'Prueba');
    expect(passRadio()).not.toBeChecked();
    cleanup();
    window.history.replaceState(null, '', '/card-show/comprar?pase');
    show();
    await waitFor(() => expect(passRadio()).toBeChecked());
    expect(within(people()[0]).getByLabelText('Nombre')).toHaveValue('Ana');
  });

  it('CSB-25: el precio cambia tras marcar (15000 → 16000) ⇒ casilla vacía y el monto nuevo del servidor', async () => {
    offers = [OFFER, PRICIER];
    posts = [fail(409, 'CS_TOTAL_CHANGED', { totalCents: 16000 })];
    await accept();
    submit();
    await screen.findByText('El precio cambió. El total ahora es MX$160.00. Revísalo y confirma.');
    expect(screen.getByTestId('cs-terms')).toHaveTextContent('te devolvemos MX$53.33 por esa entrada.');
    expect(box()).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y pagar MX$160.00' }));
    expect(await screen.findByText('Marca la casilla para continuar.')).toBeInTheDocument();
    expect(orderPosts()).toHaveLength(1);
    fireEvent.click(box());
    expect(box()).toBeChecked();
  });

  it.each([
    ['otro monto', PRICIER],
    ['otra regla', { ...OFFER, pass: { ...PASS, onCancel: 'none' } }],
  ])('CSB-25: al recargar un borrador marcado, con %s se desmarca', async (_n, next) => {
    await accept();
    cleanup();
    offers = [next];
    show();
    await screen.findByTestId('cs-terms');
    await waitFor(() => expect(box()).not.toBeChecked());
  });

  it('CSB-25: al recargar con el mismo texto, sigue marcada', async () => {
    await accept();
    cleanup();
    show();
    await screen.findByTestId('cs-terms');
    expect(box()).toBeChecked();
  });

  it('cambiar de producto cambia el texto ⇒ se desmarca, y volver no la marca sola', async () => {
    await accept();
    fireEvent.click(screen.getByRole('radio', { name: /Boleto del día/ }));
    expect(box()).not.toBeChecked();
    fireEvent.click(passRadio());
    expect(box()).not.toBeChecked();
  });
});

describe('respuestas del servidor: cada una con su salida y sin perder lo escrito', () => {
  const kept = () => {
    expect(within(people()[1]).getByLabelText('Nombre')).toHaveValue('Beto');
    expect(screen.getByLabelText('Correo')).toHaveValue('ana@ejemplo.test');
  };

  it('CSB-5 precio cambiado: enseña el nuevo, pide confirmar y manda el nuevo total', async () => {
    offers = [OFFER, { ...OFFER, tier: 'day', days: OFFER.days.map((d) => ({ ...d, unitCents: 10000 })) }];
    posts = [fail(409, 'CS_TOTAL_CHANGED', { totalCents: 40000, tier: 'day' }), () => json({ ...CREATED, totalCents: 40000 }, 201)];
    await fill();
    submit();
    expect(await screen.findByText('El precio cambió. El total ahora es MX$400.00. Revísalo y confirma.')).toBeInTheDocument();
    expect(orderPosts()).toHaveLength(1);
    kept();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y pagar MX$400.00' }));
    await waitFor(() => expect(orderPosts()).toHaveLength(2));
    expect(orderPosts()[1].body?.expectedTotalCents).toBe(40000);
    expect(orderPosts()[1].body?.clientKey).not.toBe(orderPosts()[0].body?.clientKey);
  });

  it('condiciones cambiadas: avisa y desmarca la casilla', async () => {
    offers = [OFFER];
    posts = [fail(409, 'CS_TERMS_CHANGED', { onCancel: 'none' })];
    await fill();
    submit();
    expect(await screen.findByText('Cambiaron las condiciones de devolución. Léelas y acéptalas de nuevo.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Acepto el/ })).not.toBeChecked();
    kept();
  });

  it.each([
    [fail(409, 'CS_SOLD_OUT', { dayId: D2, left: 1 }), 'No alcanzan los lugares para el domingo, 18 de abril: queda 1. Cambia tu selección.'],
    [fail(409, 'CS_SOLD_OUT', { left: 0 }), 'Se agotaron los lugares.'],
    [fail(409, 'CS_DAY_CLOSED', { dayId: D1 }), 'La venta del sábado, 17 de abril ya cerró. Elige otro día.'],
    [fail(429, 'RATE_LIMITED', {}, { 'Retry-After': '540' }), 'Hiciste muchos intentos. Espera 9 minutos e inténtalo de nuevo.'],
    [fail(429, 'RATE_LIMITED', { retryAfterSeconds: 61 }), 'Hiciste muchos intentos. Espera 2 minutos e inténtalo de nuevo.'],
    [fail(400, 'PHONE_INVALID', { field: 'phone' }), 'Escribe tu celular a 10 dígitos.'],
    [fail(400, 'CS_PAYER_MINOR'), 'Quien paga debe ser mayor de edad.'],
    [fail(400, 'VALIDATION_ERROR', { field: 'lastName' }), 'Hay un dato que no pudimos aceptar. Revísalo e inténtalo de nuevo.'],
  ])('%#: «%s»', async (res, text) => {
    posts = [res];
    await fill();
    submit();
    expect(await screen.findByText(text as string)).toBeInTheDocument();
    kept();
    expect(screen.queryByTestId('cs-pay-total')).toBeNull();
  });

  it('CS_NOT_ON_SALE: vuelve a pedir la oferta y dice por qué no se vende', async () => {
    offers = [OFFER, { ...OFFER, selling: false, reason: 'closed', pass: null }];
    posts = [fail(409, 'CS_NOT_ON_SALE')];
    await fill();
    submit();
    expect(await screen.findByText('La venta ya cerró')).toBeInTheDocument();
  });

  it.each([
    ['FORM_EXPIRED', fail(400, 'FORM_EXPIRED')],
    ['formToken rechazado', fail(400, 'VALIDATION_ERROR', { field: 'formToken' })],
  ])('CSB-34 %s: pide otro token y reintenta solo, con el mismo clientKey', async (_n, res) => {
    posts = [res, () => json(CREATED, 201)];
    await fill();
    submit();
    expect(await screen.findByTestId('cs-pay-total')).toBeInTheDocument();
    const [a, b] = orderPosts();
    expect(b.body?.formToken).not.toBe(a.body?.formToken);
    expect(b.body?.clientKey).toBe(a.body?.clientKey);
  });

  it('503: «Reintentar» repite la MISMA compra (mismo clientKey)', async () => {
    posts = [fail(503, 'PAYMENT_PROVIDER_UNAVAILABLE'), () => json(CREATED, 200)];
    await fill();
    submit();
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId('cs-pay-total')).toHaveTextContent('MX$240.00');
    expect(orderPosts()[1].body?.clientKey).toBe(orderPosts()[0].body?.clientKey);
  });

  const LIMIT = (what: 'boletos' | 'pases') =>
    `Con ese correo se pueden tener máximo 5 ${what} y con esta compra te pasarías. Si llevas más de uno, quita alguno; si dejaste un pago sin terminar, espera hasta 1 hora. Lo que escribiste sigue aquí.`;
  const limit = fail(409, 'CS_ACCOUNT_LIMIT', { max: 5 });

  it('CSB-71 CS_ACCOUNT_LIMIT en boletos: su texto y lo escrito sigue', async () => {
    posts = [limit];
    await fill();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(LIMIT('boletos'));
    expect(document.body.textContent).not.toMatch(/Hiciste muchos intentos|Hay un dato que no pudimos aceptar/);
    kept();
    expect(screen.getByRole('checkbox', { name: /Acepto el/ })).toBeChecked();
    expect(screen.queryByTestId('cs-pay-total')).toBeNull();
  });

  it('CSB-71 CS_ACCOUNT_LIMIT en pases: habla de pases y lo escrito sigue', async () => {
    posts = [limit];
    show();
    await screen.findByText('A los niños menores de 12 años no se les cobra');
    fireEvent.click(screen.getByRole('radio', { name: /Pase anual/ }));
    name(0, 'Ana', 'Prueba');
    contact();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(LIMIT('pases'));
    expect(within(people()[0]).getByLabelText('Nombre')).toHaveValue('Ana');
    expect(screen.getByLabelText('Correo')).toHaveValue('ana@ejemplo.test');
    expect(orderPosts()[0].body?.kind).toBe('pass');
  });

  it('CSB-71: con `maxPerOrder` 5 el selector no pasa de 5 boletos (persona × día)', async () => {
    offers = [{ ...OFFER, maxPerOrder: 5 }];
    show();
    await screen.findByText('A los niños menores de 12 años no se les cobra');
    const add = () => screen.getByRole('button', { name: 'Agregar otra persona' });
    // 1, 2 y 3 personas × 2 días: a la tercera ya van 6 y se avisa; con 5 personas tampoco se agrega otra.
    for (let i = 0; i < 4; i += 1) fireEvent.click(add());
    expect(people()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Agregar otra persona' })?.hasAttribute('disabled') ?? true).toBe(true);
    for (let i = 0; i < 3; i += 1) {
      name(i, 'Ana', 'Prueba');
      day(i, /17 de abril/);
      day(i, /18 de abril/);
    }
    contact();
    submit();
    expect(await screen.findByText('Máximo 5 por compra. Quita alguno para continuar.')).toBeInTheDocument();
    expect(orderPosts()).toHaveLength(0);
  });

  it('`429` sin `Retry-After`: «Hiciste muchos intentos» (ya no habla del correo)', async () => {
    posts = [fail(429, 'RATE_LIMITED')];
    await fill();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Hiciste muchos intentos. Espera 10 minutos e inténtalo de nuevo.');
    expect(document.body.textContent).not.toMatch(/con ese correo/);
    kept();
  });

  it('§12.4 CS_BUSY (503): «Reintentar» repite la MISMA compra (mismo clientKey) y no borra nada', async () => {
    posts = [fail(503, 'CS_BUSY', {}, { 'Retry-After': '5' }), () => json(CREATED, 201)];
    await fill();
    submit();
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    kept();
    fireEvent.click(retry);
    expect(await screen.findByTestId('cs-pay-total')).toBeInTheDocument();
    expect(orderPosts()[1].body?.clientKey).toBe(orderPosts()[0].body?.clientKey);
  });

  it('`clientSecret: null`: esa compra cerró sin cobro; empezar otra usa un clientKey nuevo', async () => {
    posts = [() => json({ ...CREATED, clientSecret: null }, 200), () => json(CREATED, 201)];
    await fill();
    submit();
    expect(await screen.findByText('Esa compra se cerró sin cobrarte.')).toBeInTheDocument();
    kept();
    fireEvent.click(screen.getByRole('button', { name: 'Empezar otra compra' }));
    await waitFor(() => expect(screen.queryByText('Esa compra se cerró sin cobrarte.')).toBeNull());
    submit();
    await waitFor(() => expect(orderPosts()).toHaveLength(2));
    expect(orderPosts()[1].body?.clientKey).not.toBe(orderPosts()[0].body?.clientKey);
  });

  it('CSB-14: doble toque ⇒ un solo envío; recargar conserva lo escrito y el clientKey', async () => {
    posts = [fail(503, 'PAYMENT_PROVIDER_UNAVAILABLE'), () => json(CREATED, 200)];
    await fill();
    const button = screen.getByRole('button', { name: /Continuar al pago/ });
    // Dos envíos del formulario (Enter repetido): el botón desactivado no alcanza, cuenta el candado.
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    await screen.findByRole('button', { name: 'Reintentar' });
    expect(orderPosts()).toHaveLength(1);
    cleanup(); // recarga
    show();
    await screen.findByText('A los niños menores de 12 años no se les cobra');
    kept();
    submit();
    await waitFor(() => expect(orderPosts()).toHaveLength(2));
    expect(orderPosts()[1].body?.clientKey).toBe(orderPosts()[0].body?.clientKey);
  });
});

describe('pagar con tarjeta', () => {
  async function toPay() {
    await fill();
    submit();
    fireEvent.click(await screen.findByTestId('stripe-ready'));
  }
  const pay = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Pagar MX$240.00' }));

  it('tarjeta rechazada: se reintenta sobre la misma compra; pagada, se va a «mis boletos» con el token en el fragmento', async () => {
    stripe.confirm.mockResolvedValueOnce({ error: { message: 'Tu tarjeta fue rechazada.' } });
    await toPay();
    pay();
    expect(await screen.findByText('Tu tarjeta fue rechazada.')).toBeInTheDocument();
    pay();
    await waitFor(() => expect(nav).toHaveBeenCalledWith('/card-show/boletos?o=o-1#t=TOK-SECRETO'));
    expect(orderPosts()).toHaveLength(1);
    expect(new Set(stripe.secrets)).toEqual(new Set(['pi_1_secret_x']));
    // Al proveedor de pago no le llega el token; en el navegador no queda guardado.
    expect(stripe.confirm.mock.calls[0][0].confirmParams.return_url).not.toContain('TOK-SECRETO');
    expect(JSON.stringify([{ ...window.sessionStorage }, { ...window.localStorage }])).not.toMatch(/TOK-SECRETO|pi_1_secret/);
    expect(window.sessionStorage.getItem('cs-buy-v1')).toBeNull();
  });

  const EXPIRED = 'Se acabó el tiempo del apartado. Toca «Empezar otra compra».';
  /** Adelanta la hora del teléfono; la cuenta atrás de la pantalla la nota en su siguiente segundo. */
  const realNow = Date.now.bind(Date);
  const phoneAhead = (ms: number) => vi.spyOn(Date, 'now').mockImplementation(() => realNow() + ms);
  const held = (holdSeconds: number | null) => () =>
    json({ ...CREATED, reservedUntil: new Date(realNow() + (holdSeconds ?? 0) * 1000).toISOString(), holdSeconds }, 201);
  const expiredText = () => screen.findByText(EXPIRED, {}, { timeout: 2500 });
  const noPay = () => {
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Pagar/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Empezar otra compra' })).toBeInTheDocument();
    expect(screen.queryByTestId('cs-hold')).toBeNull();
    expect(document.body.textContent).not.toMatch(/te devolvemos el dinero/);
  };

  it('con lugar apartado se ve cuánto queda (según `holdSeconds`)', async () => {
    posts = [held(900)];
    await fill();
    submit();
    expect(await screen.findByTestId('cs-hold')).toHaveTextContent(/Tienes (15:00|14:5\d) para pagar/);
  });

  it('CSB-73: ventana abierta y el apartado se agota ⇒ se cierra, sin «Pagar», y se lee que se acabó', async () => {
    posts = [held(900)];
    await toPay();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    phoneAhead(901_000);
    expect(await expiredText()).toBeInTheDocument();
    noPay();
    expect(stripe.confirm).not.toHaveBeenCalled();
  });

  it('CSB-73: ya llega sin tiempo (`holdSeconds` 0) ⇒ la ventana no se abre', async () => {
    posts = [held(0)];
    await fill();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(EXPIRED);
    noPay();
    expect(stripe.secrets).toHaveLength(0);
  });

  it('CSB-73: con el reloj del teléfono 20 min adelantado y `holdSeconds` 900, se puede pagar', async () => {
    const server = realNow();
    phoneAhead(20 * 60_000);
    posts = [() => json({ ...CREATED, reservedUntil: new Date(server + 900_000).toISOString(), holdSeconds: 900 }, 201)];
    await toPay();
    expect(screen.getByTestId('cs-hold')).toHaveTextContent(/Tienes (15:00|14:5\d) para pagar/);
    expect(screen.queryByText(EXPIRED)).toBeNull();
    pay();
    await waitFor(() => expect(nav).toHaveBeenCalled());
  });

  type Confirmed = { paymentIntent?: { status: string }; error?: { message: string } };
  /** Paga y deja la confirmación (o la verificación del banco) a medias hasta que la prueba la resuelva. */
  async function confirming() {
    let finish!: (r: Confirmed) => void;
    stripe.confirm.mockReturnValueOnce(new Promise<Confirmed>((r) => (finish = r)));
    posts = [held(900)];
    await toPay();
    pay();
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalled());
    phoneAhead(901_000);
    // Dos segundos de reloj real: la cuenta atrás ya vio el cero.
    await act(() => new Promise((r) => setTimeout(r, 1200)));
    // Ni el reloj ni la X ni Esc la cierran a media confirmación.
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText(EXPIRED)).toBeNull();
    return finish;
  }

  const ON_PAYMENT =
    'Hay muchas compras en curso: tu lugar queda asegurado hasta que se confirme tu pago. Si se agota antes, te devolvemos todo.';

  // `holdSeconds: 0` a propósito: aunque llegara un número, sin apartado no hay reloj que cierre nada.
  it.each([null, 0])('CSB-76 `placeOnPayment` (holdSeconds %s): su texto, sin reloj ni «Te apartamos», y se puede pagar', async (holdSeconds) => {
    posts = [() => json({ ...CREATED, holdSeconds, placeOnPayment: true }, 201)];
    await toPay();
    expect(screen.getByTestId('cs-on-payment')).toHaveTextContent(ON_PAYMENT);
    expect(screen.queryByTestId('cs-hold')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Te apartamos tu lugar|Si el tiempo se vence|Se acabó el tiempo/);
    phoneAhead(3600_000);
    await act(() => new Promise((r) => setTimeout(r, 1200)));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    pay();
    await waitFor(() => expect(nav).toHaveBeenCalledWith('/card-show/boletos?o=o-1#t=TOK-SECRETO'));
  });

  it('CSB-76: con apartado (`placeOnPayment:false`) no sale el aviso de «muchas compras»', async () => {
    posts = [() => json({ ...CREATED, holdSeconds: 900, placeOnPayment: false }, 201)];
    await fill();
    submit();
    expect(await screen.findByTestId('cs-hold')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(ON_PAYMENT);
  });

  it('CSB-74: vence mientras confirma ⇒ sigue abierta; si sale bien, «mis boletos»', async () => {
    const finish = await confirming();
    await act(async () => finish({ paymentIntent: { status: 'succeeded' } }));
    expect(nav).toHaveBeenCalledWith('/card-show/boletos?o=o-1#t=TOK-SECRETO');
    expect(screen.queryByText(EXPIRED)).toBeNull();
  });

  it('CSB-74: vence mientras confirma y la tarjeta se rechaza ⇒ se cierra y se lee que se acabó', async () => {
    const finish = await confirming();
    await act(async () => finish({ error: { message: 'Tu tarjeta fue rechazada.' } }));
    expect(await expiredText()).toBeInTheDocument();
    noPay();
    expect(nav).not.toHaveBeenCalled();
  });

  it('recargar después de pagar: la compra ya no está pendiente ⇒ no se cobra otra vez, se enseña', async () => {
    status = 'paid';
    await fill();
    submit();
    await waitFor(() => expect(nav).toHaveBeenCalledWith('/card-show/boletos?o=o-1#t=TOK-SECRETO'));
    expect(stripe.confirm).not.toHaveBeenCalled();
  });
});

describe('CSB-78 lo apartado llena el cupo (`pending`): nunca «Agotado» (§12.1 b)', () => {
  const PENDING = (day: string) =>
    `Por ahora no quedan lugares${day}: hay compras sin terminar de pagar. Inténtalo en unos minutos. No se te cobró y lo que escribiste sigue aquí.`;
  const noSoldOut = () => expect(document.body.textContent).not.toMatch(/Agotado|Se agotaron/);
  const full = { ...OFFER, days: OFFER.days.map((d) => ({ ...d, left: 0, pending: true })) };

  it('409 con `pending` de un día: su texto, el día marcado «Sin lugares por ahora» y lo escrito sigue', async () => {
    offers = [OFFER, { ...OFFER, days: [OFFER.days[0], { ...OFFER.days[1], left: 0, pending: true }] }];
    posts = [fail(409, 'CS_SOLD_OUT', { dayId: D2, left: 0, pending: true })];
    await fill();
    submit();
    expect(await screen.findByText(PENDING(' para el domingo, 18 de abril'))).toBeInTheDocument();
    expect(await screen.findAllByText('Sin lugares por ahora')).toHaveLength(2); // una por persona
    noSoldOut();
    expect(screen.getByLabelText('Correo')).toHaveValue('ana@ejemplo.test');
    expect(screen.getAllByLabelText('Nombre').map((i) => (i as HTMLInputElement).value)).toEqual(['Ana', 'Beto']);
    expect(screen.queryByTestId('cs-pay-total')).toBeNull();
  });

  it('409 con `pending` en pases (sin día): sin «para el»', async () => {
    window.history.replaceState(null, '', '/card-show/comprar?pase');
    offers = [OFFER, { ...OFFER, pass: { ...PASS, left: 0, pending: true } }];
    posts = [fail(409, 'CS_SOLD_OUT', { left: 0, pending: true })];
    render(<BuyClient paymentMessages={es as never} />);
    await screen.findAllByTestId('cs-person');
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('Apellido'), { target: { value: 'Prueba' } });
    fireEvent.change(screen.getByLabelText('Celular (10 dígitos)'), { target: { value: '5512345678' } });
    fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'ana@example.com' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Acepto el/ }));
    submit();
    expect(await screen.findByText(PENDING(''))).toBeInTheDocument();
    expect(await screen.findByText('Sin lugares por ahora')).toBeInTheDocument();
    noSoldOut();
    expect(screen.getByLabelText('Correo')).toHaveValue('ana@example.com');
  });

  it('todos los días en 0 con `pending` (y pase igual): «Sin lugares por ahora», sin formulario ni botón', async () => {
    offers = [{ ...full, pass: { ...PASS, left: 0, pending: true } }];
    render(<BuyClient paymentMessages={es as never} />);
    expect(await screen.findByText('Sin lugares por ahora')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    noSoldOut();
  });

  it('`pending:false` con 0 lugares sigue diciendo «Agotado»', async () => {
    offers = [{ ...full, pass: null, days: full.days.map((d) => ({ ...d, pending: false })) }];
    render(<BuyClient paymentMessages={es as never} />);
    expect(await screen.findByText('Agotado')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Sin lugares por ahora');
  });
});

describe('CSB-QA-6: nadie paga un día que no eligió', () => {
  const soldOut = (d: typeof OFFER.days[number], pending = false) => ({ ...d, left: 0, pending });
  const D1_FULL = { ...OFFER, days: [soldOut(OFFER.days[0]), OFFER.days[1]] };
  const box = (i: number, re: RegExp) => within(people()[i]).getByRole('checkbox', { name: re });
  /** Una persona que elige solo el sábado, con los dos días abiertos. */
  async function onlySaturday() {
    show();
    await screen.findByText('A los niños menores de 12 años no se les cobra');
    name(0, 'Ana', 'Prueba');
    day(0, /17 de abril/);
    contact();
  }

  it.each([
    ['agotado', false, 'Se agotaron los lugares para el sábado, 17 de abril.'],
    ['con `pending`', true, 'Por ahora no quedan lugares para el sábado, 17 de abril: hay compras sin terminar de pagar. Inténtalo en unos minutos. No se te cobró y lo que escribiste sigue aquí.'],
  ])('409 %s: el otro día NO se marca solo y sin elegirlo no nace otra compra', async (_n, pending, text) => {
    offers = [OFFER, { ...OFFER, days: [soldOut(OFFER.days[0], pending), OFFER.days[1]] }];
    posts = [fail(409, 'CS_SOLD_OUT', { dayId: D1, left: 0, ...(pending ? { pending } : {}) }), () => json(CREATED, 201)];
    await onlySaturday();
    submit();
    expect(await screen.findByText(text)).toBeInTheDocument();
    await waitFor(() => expect(box(0, /17 de abril/)).toBeDisabled());
    expect(box(0, /18 de abril/)).not.toBeChecked();
    expect(screen.queryByTestId('cs-total')).toBeNull();
    expect(screen.getAllByText(text)).toHaveLength(1);
    submit();
    expect(await screen.findByText('Elige al menos un día para esta persona.')).toBeInTheDocument();
    expect(orderPosts()).toHaveLength(1);
    expect(within(people()[0]).getByLabelText('Nombre')).toHaveValue('Ana');
    expect(screen.getByLabelText('Correo')).toHaveValue('ana@ejemplo.test');
    day(0, /18 de abril/);
    submit();
    await waitFor(() => expect(orderPosts()).toHaveLength(2));
    expect(orderPosts()[1].body?.attendees).toEqual([{ firstName: 'Ana', lastName: 'Prueba', isMinor: false, dayIds: [D2] }]);
  });

  it.each([
    ['se agotó', D1_FULL, 'Se agotaron los lugares para el sábado, 17 de abril.'],
    ['cerró', { ...OFFER, days: [{ ...OFFER.days[0], buyable: false }, OFFER.days[1]] }, 'La venta del sábado, 17 de abril ya cerró. Elige otro día.'],
  ])('al recargar, si el día elegido %s: se dice y no se marca el otro', async (_n, next, text) => {
    await onlySaturday();
    cleanup();
    offers = [next];
    show();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(box(0, /18 de abril/)).not.toBeChecked();
    day(0, /18 de abril/);
    expect(screen.queryByText(text)).toBeNull();
  });

  it('con UN solo día abierto desde el principio sí llega marcado, y día y total se leen antes de pagar', async () => {
    offers = [D1_FULL];
    show();
    await screen.findByText('A los niños menores de 12 años no se les cobra');
    expect(box(0, /18 de abril/)).toBeChecked();
    expect(screen.getByRole('region', { name: 'Tu compra' })).toHaveTextContent('Domingo, 18 de abril');
    expect(screen.getByTestId('cs-total')).toHaveTextContent('MX$60.00');
  });

  it('el paso de pago dice qué día paga cada persona, también dentro de la ventana de la tarjeta', async () => {
    await fill();
    fireEvent.click(box(1, /17 de abril/));
    submit();
    await screen.findByTestId('cs-pay-total');
    const expected = [
      'Ana PruebaSábado, 17 de abril',
      'Ana PruebaDomingo, 18 de abril',
      'Beto PruebaDomingo, 18 de abril',
    ];
    const lists = [screen.getByTestId('cs-pay-days'), within(screen.getByRole('dialog')).getByRole('list', { name: 'Tu compra' })];
    for (const list of lists) expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(expected);
  });
});
