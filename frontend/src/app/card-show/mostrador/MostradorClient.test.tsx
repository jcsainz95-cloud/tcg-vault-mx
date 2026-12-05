import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MostradorClient } from './MostradorClient';
import { MOSTRADOR_STRINGS } from '@/lib/card-show-mostrador-i18n';

const item = { id: 's1', playerName: 'Ana Ruiz', game: 'pokemon', day: 'sat', status: 'confirmed', playerIdLast4: '1234', isMinor: false };

function json(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1' } }));

describe('MostradorClient', () => {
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

  it('busca con el token en la cabecera (nunca en la URL) y marca «Llegó»', async () => {
    fetchMock.mockImplementation((url: string) =>
      String(url).includes('/search') ? json(200, { items: [item] }) : json(200, { id: 's1', status: 'checked_in' }),
    );
    render(<MostradorClient token="SECRETO" />);
    await userEvent.type(await screen.findByLabelText(/Buscar por nombre/), 'Ana');
    const btn = await screen.findByRole('button', { name: 'Llegó' }, { timeout: 2000 });
    const [searchUrl, searchInit] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1]!;
    expect(String(searchUrl)).not.toContain('SECRETO');
    expect(searchInit.headers['X-Mostrador-Token']).toBe('SECRETO');
    await userEvent.click(btn);
    expect(await screen.findByRole('button', { name: 'Llegó ✓' })).toBeDisabled();
  });

  it('401 al cargar ⇒ «Enlace vencido» de inmediato, sin formulario', async () => {
    fetchMock.mockImplementation(() => json(401, { error: { code: 'MOSTRADOR_LINK_INVALID' } }));
    render(<MostradorClient token="X" />);
    expect(await screen.findByText('Enlace vencido')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Buscar por nombre/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nuevo' })).toBeNull();
  });

  it('409 CUPO_LLENO en «Llegó» ⇒ la fila NO marca ✓ y el mensaje sale junto a la fila', async () => {
    fetchMock.mockImplementation((url: string) =>
      String(url).includes('/search') ? json(200, { items: [item] }) : json(409, { error: { code: 'CUPO_LLENO' } }),
    );
    render(<MostradorClient token="X" />);
    await userEvent.type(await screen.findByLabelText(/Buscar por nombre/), 'Ana');
    await userEvent.click(await screen.findByRole('button', { name: 'Llegó' }, { timeout: 2000 }));
    const row = screen.getByTestId('mostrador-row');
    expect(await within(row).findByText(MOSTRADOR_STRINGS.es.full)).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Llegó' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Llegó ✓' })).toBeNull();
  });

  it('409 DUPLICATE en «Llegó» desde la lista ⇒ mensaje junto a la fila', async () => {
    fetchMock.mockImplementation((url: string) =>
      String(url).includes('/search') ? json(200, { items: [item] }) : json(409, { error: { code: 'DUPLICATE', details: { existing: { ...item, id: 's2' } } } }),
    );
    render(<MostradorClient token="X" />);
    await userEvent.type(await screen.findByLabelText(/Buscar por nombre/), 'Ana');
    await userEvent.click(await screen.findByRole('button', { name: 'Llegó' }, { timeout: 2000 }));
    const row = screen.getByTestId('mostrador-row');
    expect(await within(row).findByText(MOSTRADOR_STRINGS.es.duplicateArrive)).toBeInTheDocument();
  });

  async function fill(game = 'pokemon') {
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo' }));
    await userEvent.type(screen.getByLabelText('Nombre'), 'Ana Ruiz');
    await userEvent.type(screen.getByLabelText('Correo'), 'ana@correo.com');
    await userEvent.selectOptions(screen.getByLabelText('Juego de interés'), game);
    await userEvent.click(screen.getByRole('checkbox', { name: /aceptó el aviso/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar registro' }));
  }
  const lead = { name: 'Ana Ruiz', email: 'ana@correo.com', gameInterest: 'pokemon', isMinor: false };

  it('«Nuevo» no pide día ni Player ID (tampoco Pokémon)', async () => {
    fetchMock.mockImplementation(() => json(200, { items: [] }));
    render(<MostradorClient token="X" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo' }));
    await userEvent.selectOptions(screen.getByLabelText('Juego de interés'), 'pokemon');
    expect(screen.queryByLabelText('Player ID')).toBeNull();
    const form = screen.getByRole('button', { name: 'Guardar registro' }).closest('form')!;
    expect(within(form).queryByText(/Sábado|Domingo/)).toBeNull();
  });

  it('alta OK ⇒ pantalla de resumen y «Nuevo registro» vuelve al formulario vacío', async () => {
    fetchMock.mockImplementation((url: string) =>
      String(url).endsWith('/visitors') ? json(201, { status: 'registered', lead }) : json(200, { items: [] }),
    );
    render(<MostradorClient token="X" />);
    await fill();
    expect(await screen.findByText('Registro capturado')).toBeInTheDocument();
    expect(screen.getByText('Ana Ruiz')).toBeInTheDocument();
    expect(screen.getByText('ana@correo.com')).toBeInTheDocument();
    expect(screen.getByText('No')).toBeInTheDocument();
    const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/visitors'))!;
    expect(JSON.parse(call[1].body)).toEqual({ name: 'Ana Ruiz', email: 'ana@correo.com', gameInterest: 'pokemon', isMinor: false, consent: true });
    await userEvent.click(screen.getByRole('button', { name: 'Nuevo registro' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('');
  });

  it('already_registered ⇒ resumen «Ya estaba registrado»', async () => {
    fetchMock.mockImplementation((url: string) =>
      String(url).endsWith('/visitors') ? json(200, { status: 'already_registered', lead: { ...lead, isMinor: true } }) : json(200, { items: [] }),
    );
    render(<MostradorClient token="X" />);
    await fill();
    expect(await screen.findByText('Ya estaba registrado')).toBeInTheDocument();
    // El resumen muestra lo tecleado (menor = No), no el eco del servidor.
    expect(screen.getByText('No')).toBeInTheDocument();
    expect(screen.queryByText('Sí')).toBeNull();
  });

  it('error genérico ⇒ mensaje y se queda en el formulario', async () => {
    fetchMock.mockImplementation((url: string) =>
      String(url).endsWith('/visitors') ? json(400, { error: { code: 'VALIDATION' } }) : json(200, { items: [] }),
    );
    render(<MostradorClient token="X" />);
    await fill('magic');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(MOSTRADOR_STRINGS.es.generic));
  });

  it('paridad es/en de claves y sin textos vacíos', () => {
    expect(Object.keys(MOSTRADOR_STRINGS.en).sort()).toEqual(Object.keys(MOSTRADOR_STRINGS.es).sort());
    for (const v of Object.values(MOSTRADOR_STRINGS.en)) expect(v.length).toBeGreaterThan(0);
  });
});
