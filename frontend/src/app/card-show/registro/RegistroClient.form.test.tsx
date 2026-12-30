/**
 * El formulario de visitante y la paridad de sus textos. Antes se probaban a través de «Nuevo» en el mostrador de torneos,
 * retirado con la puerta (§CARDSHOW-PUERTA §2); `/card-show/registro` queda igual y se prueban desde aquí.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RegistroClient } from './RegistroClient';
import { MOSTRADOR_STRINGS } from '@/lib/card-show-mostrador-i18n';

vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1' } }));

const lead = { name: 'Persona Inventada', email: 'persona@ejemplo.test', gameInterest: 'pokemon', isMinor: false };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async (url: string) =>
    String(url).endsWith('/estado') ? json({ open: true }) : json({ status: 'registered', lead }, 201),
  );
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('es-MX');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('registro de visitantes', () => {
  it('no pide día ni Player ID; manda el cuerpo exacto y «Registrar a otra persona» vuelve vacío', async () => {
    render(<RegistroClient />);
    await userEvent.type(await screen.findByLabelText('Nombre'), 'Persona Inventada');
    await userEvent.type(screen.getByLabelText('Correo'), 'persona@ejemplo.test');
    await userEvent.selectOptions(screen.getByLabelText('Juego de interés'), 'pokemon');
    expect(screen.queryByLabelText('Player ID')).toBeNull();
    const form = screen.getByRole('button', { name: 'Guardar registro' }).closest('form')!;
    expect(within(form).queryByText(/Sábado|Domingo/)).toBeNull();
    await userEvent.click(screen.getByLabelText(/aceptó el aviso/));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar registro' }));
    expect(await screen.findByText('persona@ejemplo.test')).toBeInTheDocument();
    const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/registro'))!;
    expect(JSON.parse(call[1].body)).toEqual({
      website: '', name: 'Persona Inventada', email: 'persona@ejemplo.test', gameInterest: 'pokemon', isMinor: false, consent: true,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Registrar a otra persona' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('');
  });

  it('paridad es/en de claves y sin textos vacíos', () => {
    expect(Object.keys(MOSTRADOR_STRINGS.en).sort()).toEqual(Object.keys(MOSTRADOR_STRINGS.es).sort());
    for (const v of Object.values(MOSTRADOR_STRINGS.en)) expect(v.length).toBeGreaterThan(0);
  });
});
