import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RegistroClient } from './RegistroClient';

function json(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}
vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1' } }));
const lead = { name: 'Ana Ruiz', email: 'ana@correo.com', gameInterest: 'pokemon', isMinor: false };

describe('RegistroClient (público)', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('es-MX');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function fill() {
    await screen.findByLabelText('Nombre');
    expect(document.querySelector('input[name="cs_hp_extra"]')).not.toBeNull();
    await userEvent.type(await screen.findByLabelText('Nombre'), 'Ana Ruiz');
    await userEvent.type(screen.getByLabelText('Correo'), 'ana@correo.com');
    await userEvent.selectOptions(screen.getByLabelText('Juego de interés'), 'pokemon');
    await userEvent.click(screen.getByRole('checkbox', { name: /aceptó el aviso/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar registro' }));
  }

  it('cerrado ⇒ mensaje y sin formulario', async () => {
    fetchMock.mockImplementation(() => json(200, { open: false }));
    render(<RegistroClient />);
    expect(await screen.findByText('El registro en sitio está cerrado')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nombre')).toBeNull();
  });

  it('abierto ⇒ alta sin token ⇒ resumen y «Registrar a otra persona»', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST' ? json(201, { status: 'registered', lead }) : json(200, { open: true }),
    );
    render(<RegistroClient />);
    await fill();
    expect(await screen.findByText('¡Listo! Estos son tus datos')).toBeInTheDocument();
    expect(screen.getByText('Ana Ruiz')).toBeInTheDocument();
    const post = fetchMock.mock.calls.find((c) => c[1]?.method === 'POST')!;
    expect(post[1].headers['X-Mostrador-Token']).toBeUndefined();
    expect(JSON.parse(post[1].body).website).toBe('');
    expect(document.querySelector('input[name="website"], #website')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Registrar a otra persona' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('');
  });

  it('duplicado ⇒ «Ya estaba registrado»', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST' ? json(200, { status: 'already_registered', lead }) : json(200, { open: true }),
    );
    render(<RegistroClient />);
    await fill();
    expect(await screen.findByText('Ya estaba registrado')).toBeInTheDocument();
  });

  it('403 REGISTRO_CERRADO ⇒ pantalla de cerrado; 429 ⇒ espera', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST' ? json(403, { error: { code: 'REGISTRO_CERRADO' } }) : json(200, { open: true }),
    );
    render(<RegistroClient />);
    await fill();
    expect(await screen.findByText('El registro en sitio está cerrado')).toBeInTheDocument();
  });

  it('400 con field=email ⇒ mensaje específico', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST' ? json(400, { error: { code: 'VALIDATION_ERROR', details: { field: 'email' } } }) : json(200, { open: true }),
    );
    render(<RegistroClient />);
    await fill();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Escribe un correo válido.'));
  });

  it('429 ⇒ «Espera un momento»', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST' ? json(429, {}) : json(200, { open: true }),
    );
    render(<RegistroClient />);
    await fill();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Espera un momento y vuelve a intentar'));
  });
});
