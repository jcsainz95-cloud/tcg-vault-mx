/**
 * §CARDSHOW-BOLETOS §5 «Reenviar mis boletos»: el servidor responde siempre `202` y la pantalla dice lo mismo haya o no
 * boletos con ese correo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { formTokenTiming } from '../_components/form-shared';
import { ResendClient } from './ResendClient';
import { metadata } from './page';

const DONE =
  'Si hay boletos con ese correo, te los volvemos a enviar; cada correo admite hasta 3 envíos por hora. Revisa tu correo y la carpeta de spam en unos minutos. Si no llega, revisa que sea el correo con el que compraste o inténtalo en 1 hora.';
type Call = { url: string; body?: Record<string, unknown> };
let calls: Call[];
let posts: (() => Response | Promise<Response>)[];
let tokens: number;
const json = (b: unknown, s = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(b), { status: s, headers: h });
const sent = () => calls.filter((c) => c.url.endsWith('/card-show/tickets/resend'));

beforeEach(() => {
  Object.assign(formTokenTiming, { minAgeMs: 0, slackMs: 0 });
  calls = [];
  tokens = 0;
  posts = [() => json({ ok: true }, 202)];
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/card-show/reenviar');
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body as string) : undefined });
    if (url.includes('/form-token')) return json({ formToken: `tok-${++tokens}` });
    return (posts.length > 1 ? posts.shift()! : posts[0])();
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const send = (email = 'ana@ejemplo.test') => {
  fireEvent.change(screen.getByLabelText('Correo de tu compra'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Reenviar mis boletos' }));
};

describe('Reenviar mis boletos', () => {
  it('manda solo correo y formToken; con 202 dice el mensaje neutro y no guarda el correo', async () => {
    render(<ResendClient />);
    send('  ana@ejemplo.test ');
    expect(await screen.findByText(DONE)).toBeInTheDocument();
    expect(sent()).toHaveLength(1);
    expect(sent()[0].body).toEqual({ email: 'ana@ejemplo.test', formToken: 'tok-1' });
    expect(window.location.search).toBe('');
    expect(JSON.stringify([{ ...window.sessionStorage }, { ...window.localStorage }])).not.toContain('ejemplo');
  });

  it('el mensaje no cambia según lo que responda el cuerpo (no confirma si un correo compró)', async () => {
    posts = [() => json({ found: 0 }, 202)];
    render(<ResendClient />);
    send();
    expect(await screen.findByText(DONE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Usar otro correo' }));
    expect(screen.getByLabelText('Correo de tu compra')).toHaveValue('');
  });

  it('correo mal escrito: error junto al campo y nada se envía', async () => {
    render(<ResendClient />);
    send('ana@');
    expect(await screen.findByText('Escribe un correo válido.')).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
  });

  it.each([
    [{ 'Retry-After': '1200' }, 'Hiciste muchos intentos. Espera 20 minutos e inténtalo de nuevo.'],
    // Enmienda 5: no hay `429` de buzón; sin `Retry-After` es un fallo cualquiera y no dice nada del correo.
    [{}, 'No pudimos pedir el reenvío. Revisa tu conexión e inténtalo de nuevo.'],
  ])('429 %o ⇒ «%s», sin perder lo escrito', async (headers, text) => {
    posts = [() => json({}, 429, headers as Record<string, string>)];
    render(<ResendClient />);
    send();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByLabelText('Correo de tu compra')).toHaveValue('ana@ejemplo.test');
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it.each([
    ['sin conexión', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['500', () => json({}, 500)],
  ])('%s: lo dice y se puede volver a tocar', async (_n, res) => {
    posts = [res, () => json({ ok: true }, 202)];
    render(<ResendClient />);
    send();
    expect(await screen.findByText('No pudimos pedir el reenvío. Revisa tu conexión e inténtalo de nuevo.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reenviar mis boletos' }));
    expect(await screen.findByText(DONE)).toBeInTheDocument();
  });

  it('formToken caducado: pide otro y reintenta solo', async () => {
    posts = [() => json({ error: { code: 'VALIDATION_ERROR', details: { field: 'formToken' } } }, 400), () => json({ ok: true }, 202)];
    render(<ResendClient />);
    send();
    expect(await screen.findByText(DONE)).toBeInTheDocument();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1].body?.formToken).not.toBe(sent()[0].body?.formToken);
  });

  it('la página va sin indexar', () => {
    expect(metadata).toMatchObject({ robots: { index: false, follow: false } });
  });
});
