import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CardShowApiError } from '@/lib/card-show-api';
import { formTokenTiming } from '../_components/form-shared';
import { NotifyForm } from './NotifyForm';
import { UnsubscribeNotices } from './UnsubscribeNotices';

const { getFormToken, postNotify, postNoticeUnsubscribe } = vi.hoisted(() => ({ getFormToken: vi.fn(), postNotify: vi.fn(), postNoticeUnsubscribe: vi.fn() }));
vi.mock('@/lib/card-show-api', async (orig) => ({ ...(await orig<typeof import('@/lib/card-show-api')>()), getFormToken }));
vi.mock('@/lib/api/card-show-page', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-page')>()), postNotify, postNoticeUnsubscribe }));
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));

beforeEach(() => {
  formTokenTiming.minAgeMs = 0;
  formTokenTiming.slackMs = 0;
  getFormToken.mockResolvedValue('tok');
  postNotify.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  formTokenTiming.minAgeMs = 2_000;
  formTokenTiming.slackMs = 150;
});

describe('«Avísame del próximo»', () => {
  it('sin correo válido o sin consentimiento no envía y avisa por campo', async () => {
    const u = userEvent.setup();
    render(<NotifyForm />);
    await u.type(screen.getByLabelText(/Correo/), 'no-es-correo');
    await u.click(screen.getByRole('button', { name: 'Avísame' }));
    expect(postNotify).not.toHaveBeenCalled();
    expect(screen.getByText('Escribe un correo válido.')).toBeInTheDocument();
    expect(screen.getByText('Marca la casilla del aviso de privacidad para continuar.')).toBeInTheDocument();
  });

  it('envía correo + consentimiento + token + honeypot vacío y muestra el mismo mensaje de éxito', async () => {
    const u = userEvent.setup();
    render(<NotifyForm />);
    await u.type(screen.getByLabelText(/Correo/), ' ana@correo.mx ');
    await u.click(screen.getByRole('checkbox'));
    await u.click(screen.getByRole('button', { name: 'Avísame' }));
    await waitFor(() => expect(postNotify).toHaveBeenCalledWith({ email: 'ana@correo.mx', consent: true, formToken: 'tok', website: '' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Listo. Te avisaremos al correo cuando se anuncie.');
  });

  it('un honeypot lleno viaja en `website` y el mensaje sigue siendo el mismo', async () => {
    const u = userEvent.setup();
    const { container } = render(<NotifyForm />);
    await u.type(screen.getByLabelText(/Correo/), 'bot@correo.mx');
    await u.click(screen.getByRole('checkbox'));
    await u.type(container.querySelector('input[name="website"]') as HTMLInputElement, 'http://spam');
    await u.click(screen.getByRole('button', { name: 'Avísame' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Listo. Te avisaremos');
    expect(postNotify.mock.calls[0][0].website).toBe('http://spam');
  });

  it('429 ⇒ mensaje de espera, sin mensaje de éxito', async () => {
    postNotify.mockRejectedValueOnce(new CardShowApiError(429, 'RATE_LIMITED', 'x'));
    const u = userEvent.setup();
    render(<NotifyForm />);
    await u.type(screen.getByLabelText(/Correo/), 'ana@correo.mx');
    await u.click(screen.getByRole('checkbox'));
    await u.click(screen.getByRole('button', { name: 'Avísame' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Demasiados intentos/);
    expect(screen.queryByText(/Listo\./)).toBeNull();
  });

  it('declara la finalidad y la baja junto a la casilla; no promete confirmar el correo', () => {
    const { container } = render(<NotifyForm />);
    expect(container.textContent).toMatch(/próximos Card Show.*dar de baja con un clic/s);
    expect(container.textContent).not.toMatch(/confirma tu correo|gratis|\bIVA\b/i);
  });

  it('vista previa: no envía ni pide token', async () => {
    const u = userEvent.setup();
    render(<NotifyForm preview />);
    await u.type(screen.getByLabelText(/Correo/), 'ana@correo.mx');
    await u.click(screen.getByRole('checkbox'));
    await u.click(screen.getByRole('button', { name: 'Avísame' }));
    expect(postNotify).not.toHaveBeenCalled();
    expect(getFormToken).not.toHaveBeenCalled();
  });
});

describe('Baja de avisos (`/card-show/avisos/baja?t=`)', () => {
  it('sin token explica que el enlace está incompleto y no ofrece el botón', () => {
    render(<UnsubscribeNotices />);
    expect(screen.getByRole('alert')).toHaveTextContent(/incompleto/);
    expect(screen.queryByRole('button', { name: 'Darme de baja' })).toBeNull();
  });
  it('un clic confirma la baja con el token del enlace', async () => {
    postNoticeUnsubscribe.mockResolvedValue(undefined);
    const u = userEvent.setup();
    render(<UnsubscribeNotices token="firmado.abc" />);
    expect(postNoticeUnsubscribe).not.toHaveBeenCalled(); // el GET no muta
    await u.click(screen.getByRole('button', { name: 'Darme de baja' }));
    expect(postNoticeUnsubscribe).toHaveBeenCalledWith('firmado.abc');
    expect(await screen.findByRole('status')).toHaveTextContent('Ya no recibirás avisos');
  });
  it('si falla la red lo dice y deja reintentar', async () => {
    postNoticeUnsubscribe.mockRejectedValueOnce(new Error('net'));
    const u = userEvent.setup();
    render(<UnsubscribeNotices token="t" />);
    await u.click(screen.getByRole('button', { name: 'Darme de baja' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/No pudimos procesar/);
    expect(screen.getByRole('button', { name: 'Darme de baja' })).toBeEnabled();
  });
});
