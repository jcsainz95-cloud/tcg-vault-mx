import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { formatDateTimeMx } from '@/lib/format';
import { ResumePaymentAction } from './ResumePaymentAction';

/** SPEI-PANTALLA SP-5: un SPEI pendiente no se «reanuda». */
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a>,
}));

const until = '2030-01-02T18:00:00.000Z';
const spei = { id: 'ord-s', status: 'pending', paymentMethod: 'spei' as const, reservedUntil: until, paymentExpiresAt: until };

describe('SP-5 · SPEI pendiente', () => {
  it.each([
    ['es', `Esperando tu transferencia · antes del ${formatDateTimeMx(until, 'es')}`, 'Ver datos para transferir', 'Reanudar pago'],
    ['en', `Waiting for your transfer · by ${formatDateTimeMx(until, 'en')}`, 'See transfer details', 'Resume payment'],
  ] as const)('%s: texto, enlace al detalle y sin «Reanudar pago»', (locale, text, link, resume) => {
    renderWithProviders(<ResumePaymentAction order={spei} />, locale);
    expect(screen.getByTestId('spei-waiting')).toHaveTextContent(text);
    expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', '/orders/ord-s');
    expect(screen.queryByRole('button', { name: resume })).toBeNull();
  });

  it('vencido: «no transfieras» y sigue sin «Reanudar pago»', () => {
    renderWithProviders(<ResumePaymentAction order={{ ...spei, paymentExpiresAt: '2020-01-01T00:00:00Z' }} />, 'es');
    expect(screen.getByTestId('spei-waiting')).toHaveTextContent('El plazo venció: no transfieras');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('tarjeta: «Reanudar pago» como siempre', () => {
    renderWithProviders(<ResumePaymentAction order={{ ...spei, paymentMethod: 'card' }} />, 'es');
    expect(screen.getByRole('button', { name: 'Reanudar pago' })).toBeInTheDocument();
    expect(screen.queryByTestId('spei-waiting')).toBeNull();
  });
});
