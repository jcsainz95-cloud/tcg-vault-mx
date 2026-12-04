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

  it('alta duplicada ⇒ muestra la fila existente con «Llegó»', async () => {
    fetchMock.mockImplementation((url: string) =>
      String(url).endsWith('/signups') ? json(409, { error: { code: 'DUPLICATE', details: { existing: item } } }) : json(200, { items: [] }),
    );
    render(<MostradorClient token="X" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo' }));
    await userEvent.selectOptions(screen.getByLabelText('Juego'), 'pokemon');
    await userEvent.type(screen.getByLabelText('Nombre del jugador'), 'Ana Ruiz');
    await userEvent.type(screen.getByLabelText('Player ID'), '1234567');
    await userEvent.type(screen.getByLabelText('Correo'), 'ana@correo.com');
    await userEvent.click(screen.getByRole('checkbox', { name: /aceptó el aviso/ }));
    await userEvent.click(screen.getByRole('button', { name: /Inscribir/ }));
    expect(await screen.findByText(/Ya estaba inscrito/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Llegó' })).toBeEnabled();
  });

  it('alta con búsqueda escrita ⇒ el aviso de éxito sobrevive al reseteo y se borra al teclear', async () => {
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (u.endsWith('/signups')) return json(201, { id: 'n1', status: 'confirmed' });
      if (u.includes('/arrive')) return json(200, { id: 'n1', status: 'checked_in' });
      return json(200, { items: [] });
    });
    render(<MostradorClient token="X" />);
    await userEvent.type(await screen.findByLabelText(/Buscar por nombre/), 'Ana');
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo' }));
    await userEvent.selectOptions(screen.getByLabelText('Juego'), 'pokemon');
    await userEvent.type(screen.getByLabelText('Nombre del jugador'), 'Ana Ruiz');
    await userEvent.type(screen.getByLabelText('Player ID'), '1234567');
    await userEvent.type(screen.getByLabelText('Correo'), 'ana@correo.com');
    await userEvent.click(screen.getByRole('checkbox', { name: /aceptó el aviso/ }));
    await userEvent.click(screen.getByRole('button', { name: /Inscribir/ }));
    expect(await screen.findByText(MOSTRADOR_STRINGS.es.saved)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 500));
    expect(screen.getByText(MOSTRADOR_STRINGS.es.saved)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Buscar por nombre/), 'B');
    expect(screen.queryByText(MOSTRADOR_STRINGS.es.saved)).toBeNull();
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

  it('cupo lleno ⇒ mensaje claro', async () => {
    fetchMock.mockImplementation(() => json(409, { error: { code: 'CUPO_LLENO' } }));
    render(<MostradorClient token="X" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo' }));
    await userEvent.selectOptions(screen.getByLabelText('Juego'), 'pokemon');
    await userEvent.type(screen.getByLabelText('Nombre del jugador'), 'Ana');
    await userEvent.type(screen.getByLabelText('Player ID'), '1');
    await userEvent.type(screen.getByLabelText('Correo'), 'a@b.co');
    await userEvent.click(screen.getByRole('checkbox', { name: /aceptó el aviso/ }));
    await userEvent.click(screen.getByRole('button', { name: /Inscribir/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(MOSTRADOR_STRINGS.es.full));
  });

  it('paridad es/en de claves y sin textos vacíos', () => {
    expect(Object.keys(MOSTRADOR_STRINGS.en).sort()).toEqual(Object.keys(MOSTRADOR_STRINGS.es).sort());
    for (const v of Object.values(MOSTRADOR_STRINGS.en)) expect(v.length).toBeGreaterThan(0);
  });
});
