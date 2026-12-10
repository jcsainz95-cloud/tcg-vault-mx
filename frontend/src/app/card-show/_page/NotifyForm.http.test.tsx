/** Sin simular `postNotify`: el 400 REAL del backend (`error.details.field`) debe llegar al campo (re-gate §CS-RECUPERA). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formTokenTiming } from '../_components/form-shared';
import { NotifyForm } from './NotifyForm';

const { getFormToken } = vi.hoisted(() => ({ getFormToken: vi.fn() }));
vi.mock('@/lib/card-show-api', async (orig) => ({ ...(await orig<typeof import('@/lib/card-show-api')>()), getFormToken }));
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));

beforeEach(() => {
  formTokenTiming.minAgeMs = 0;
  formTokenTiming.slackMs = 0;
  getFormToken.mockResolvedValue('tok');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  formTokenTiming.minAgeMs = 2_000;
  formTokenTiming.slackMs = 150;
});

describe.each(['brand', 'lastName'] as const)('400 HTTP real con details.field=%s', (field) => {
  it('el mensaje sale junto al campo, no el genérico', async () => {
    const body = JSON.stringify({ error: { code: 'VALIDATION_ERROR', details: { field } } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 400, headers: { 'Content-Type': 'application/json' } })));
    const u = userEvent.setup();
    render(<NotifyForm />);
    await u.click(screen.getByLabelText('Vendedor'));
    await u.type(screen.getByLabelText(/Correo/), 'ana@correo.mx');
    await u.type(screen.getByLabelText('Nombre'), 'Ana');
    await u.type(screen.getByLabelText('Apellidos'), 'Pérez');
    await u.type(screen.getByLabelText(/Celular/), '55 1234 5678');
    await u.type(screen.getByLabelText('Nombre del negocio'), 'Tienda');
    await u.click(screen.getByLabelText('Tengo 18 años o más.'));
    await u.click(screen.getByLabelText(/Acepto el/));
    await u.click(screen.getByRole('button', { name: 'Avísame' }));
    const label = field === 'brand' ? 'Nombre del negocio' : 'Apellidos';
    await waitFor(() => expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByLabelText(field === 'brand' ? 'Apellidos' : 'Nombre del negocio')).not.toHaveAttribute('aria-invalid', 'true');
  });
});
