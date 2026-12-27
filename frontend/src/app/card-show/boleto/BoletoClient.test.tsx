/**
 * §CARDSHOW-BOLETOS E2 · pantalla 2 (§4, CSB-12, CSB-38): lo que ve quien abre el QR. El código vive en el fragmento y
 * solo viaja en el cuerpo de `POST /card-show/tickets/check`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BoletoClient } from './BoletoClient';
import { metadata } from './page';

const CODE = 'zUWwgLxDBYpKmWcG29L4uQ';
const DAY = { status: 'paid', kind: 'day', attendee: 'Ana P.', event: 'Card Show de prueba', venue: 'Sede de prueba', date: '2027-04-17', arrivedAt: null };
const PASS = { status: 'paid', kind: 'pass', attendee: 'Beto P.', used: 1, entries: 3 };
/** Lo que el servidor NO debe mandar; si lo mandara, la pantalla no lo pinta. */
const EXTRA = { email: 'ana@ejemplo.test', phone: '5512345678', totalCents: 6000, fullName: 'Ana Apellidocompleto', lastName: 'Apellidocompleto' };

let answers: (() => Response | Promise<Response>)[];
let seen: { url: string; init: RequestInit }[];
const json = (b: unknown, s = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(b), { status: s, headers: h });
const open = (hash = `#${CODE}`) => {
  window.history.replaceState(null, '', `/card-show/boleto${hash}`);
  return render(<BoletoClient />);
};
const state = async () => (await screen.findByTestId('cs-state')).textContent;

beforeEach(() => {
  answers = [() => json(DAY)];
  seen = [];
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return (answers.length > 1 ? answers.shift()! : answers[0])();
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('el boleto abierto', () => {
  it('boleto pagado: estado en grande, nombre abreviado, evento, sede y día', async () => {
    open();
    expect(await state()).toBe('Pagado');
    for (const t of ['Ana P.', 'Card Show de prueba', 'Sede de prueba', 'Sábado, 17 de abril']) expect(screen.getByText(t)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Entró|Usadas/);
  });

  it('ya entró: día y hora de la Ciudad de México', async () => {
    answers = [() => json({ ...DAY, arrivedAt: '2027-04-17T16:32:00.000Z' })];
    open();
    expect(await screen.findByText(/Entró el sábado, 17 de abril a las 10:32/)).toBeInTheDocument();
  });

  it('pase: «Pase anual · entrada prioritaria» y entradas usadas', async () => {
    answers = [() => json(PASS)];
    open();
    expect(await screen.findByText('Pase anual · entrada prioritaria')).toBeInTheDocument();
    expect(screen.getByText('Usadas 1 de 3')).toBeInTheDocument();
    expect(screen.getByText('Beto P.')).toBeInTheDocument();
  });

  it.each([
    ['pending', 'Pago pendiente'],
    ['void', 'No válido'],
  ])('estado `%s` ⇒ «%s»', async (status, text) => {
    answers = [() => json({ ...DAY, status })];
    open();
    expect(await state()).toBe(text);
    expect(document.body.textContent).not.toContain('Pagado');
  });

  it.each([
    ['paid', 'text-on-ink'],
    ['pending', 'text-text'],
    ['void', 'text-on-ink'],
  ])('estado `%s`: el título lleva su propio color (la regla global de h1 es tinta)', async (status, cls) => {
    answers = [() => json({ ...DAY, status })];
    open();
    expect(await screen.findByTestId('cs-state')).toHaveClass(cls);
  });

  it.each(['quien-sabe', undefined])('estado que no se entiende (%s): ni «Pagado» ni «No válido», se puede reintentar', async (status) => {
    answers = [() => json({ ...DAY, status })];
    open();
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    expect(screen.queryByTestId('cs-state')).toBeNull();
  });

  it('nunca correo, celular, monto ni apellido completo, aunque el servidor los mande', async () => {
    answers = [() => json({ ...DAY, ...EXTRA })];
    open();
    await state();
    expect(document.body.innerHTML).not.toMatch(/ejemplo\.test|5512345678|Apellidocompleto|MX\$|6000/);
  });

  it('CSB-38: el código viaja solo en el cuerpo; ni en la dirección del pedido, ni guardado, ni pintado', async () => {
    open();
    await state();
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toMatch(/\/card-show\/tickets\/check$/);
    expect(seen[0].init.method).toBe('POST');
    expect(JSON.parse(seen[0].init.body as string)).toEqual({ code: CODE });
    expect(seen[0].init.referrerPolicy).toBe('no-referrer');
    expect(JSON.stringify([{ ...window.sessionStorage }, { ...window.localStorage }])).not.toContain(CODE);
    expect(document.body.innerHTML).not.toContain(CODE);
    expect(window.location.search).toBe('');
  });

  it('código desconocido (404): «No válido», lo explica y ofrece reenviar', async () => {
    answers = [() => json({ error: { code: 'NOT_FOUND' } }, 404)];
    open();
    expect(await state()).toBe('No válido');
    expect(screen.getByText('No encontramos este boleto. Abre la liga tal como te llegó o escanea el QR otra vez.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reenviar mis boletos' })).toHaveAttribute('href', '/card-show/reenviar');
  });

  it('sin código: lo dice, no consulta nada y da salida', async () => {
    open('');
    expect(await screen.findByText('Esta liga no trae ningún boleto. Escanea el QR de tu correo.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reenviar mis boletos' })).toBeInTheDocument();
    expect(seen).toHaveLength(0);
    expect(screen.queryByTestId('cs-state')).toBeNull();
  });

  it.each([
    ['sin conexión', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['503', () => json({}, 503)],
  ])('%s: no dice «No válido»; reintentar consulta otra vez', async (_n, res) => {
    answers = [res, () => json(DAY)];
    open();
    expect(await screen.findByText('No pudimos revisar el boleto. Revisa la conexión e inténtalo de nuevo.')).toBeInTheDocument();
    expect(screen.queryByTestId('cs-state')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await state()).toBe('Pagado');
  });

  it('429: cuánto esperar y reintentar', async () => {
    answers = [() => json({}, 429, { 'Retry-After': '30' }), () => json(DAY)];
    open();
    expect(await screen.findByText('Se revisaron muchos boletos seguidos. Espera 1 minuto y reintenta.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await state()).toBe('Pagado');
  });

  it('otro código en la misma pestaña: se vuelve a consultar y no se queda el anterior', async () => {
    answers = [() => json(DAY), () => json({ ...DAY, status: 'void' })];
    open();
    expect(await state()).toBe('Pagado');
    window.location.hash = 'AAWwgLxDBYpKmWcG29L4_-';
    await waitFor(async () => expect(await state()).toBe('No válido'));
    expect(JSON.parse(seen[1].init.body as string)).toEqual({ code: 'AAWwgLxDBYpKmWcG29L4_-' });
  });

  it('la página va sin indexar, sin referente y sin etiquetas de compartir', () => {
    expect(metadata).toMatchObject({ robots: { index: false, follow: false }, referrer: 'no-referrer', openGraph: null, twitter: null });
  });
});
