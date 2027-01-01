import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { StoreCreditPageDTO } from '@/types/contract';
import { hasStoreCredit, StoreCreditAccountSection } from './StoreCreditSection';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const page = (over: Partial<StoreCreditPageDTO> = {}): StoreCreditPageDTO => ({
  balanceCents: 0, reservedCents: 0, frozen: false, data: [], page: 1, pageSize: 10, total: 0, ...over,
});

describe('§CREDITO-TIENDA · «Mi crédito»', () => {
  it('sin saldo, apartado ni movimientos (o sin respuesta) la sección no existe', () => {
    expect(hasStoreCredit(undefined)).toBe(false);
    expect(hasStoreCredit(page())).toBe(false);
    expect(hasStoreCredit(page({ total: 1 }))).toBe(true);
    expect(hasStoreCredit(page({ reservedCents: 1 }))).toBe(true);
  });

  it('pinta saldo, tipos traducidos y el signo escrito', () => {
    renderWithProviders(
      <StoreCreditAccountSection
        first={page({
          balanceCents: 77000,
          total: 2,
          data: [
            { id: '1', kind: 'abono', amountCents: 92000, createdAt: '2026-12-01T12:00:00Z', sellRequestId: 'sr-1' },
            { id: '2', kind: 'apartado', amountCents: -15000, createdAt: '2026-12-02T12:00:00Z', orderNumber: 'TCG-000001' },
          ],
        })}
      />,
    );
    expect(screen.getByTestId('credit-balance')).toHaveTextContent('MX$770.00');
    expect(screen.getByText('Abono por tus cartas')).toBeInTheDocument();
    expect(screen.getByText('+ MX$920.00')).toBeInTheDocument();
    expect(screen.getByText('− MX$150.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver tu venta' })).toHaveAttribute('href', '/buylist/requests/sr-1');
  });
});

describe('CT-7 · la reversa por cancelar no se lee como devolución', () => {
  it('`devolucion` negativa dice que se retiró; positiva sigue «Devolución»', () => {
    const at = '2026-12-02T12:00:00Z';
    renderWithProviders(
      <StoreCreditAccountSection
        first={page({
          total: 2,
          data: [
            { id: '1', kind: 'devolucion', amountCents: -18284, createdAt: at },
            { id: '2', kind: 'devolucion', amountCents: 500, createdAt: at },
          ],
        })}
      />,
    );
    expect(screen.getByText('Se retiró una devolución cancelada')).toBeInTheDocument();
    expect(screen.getByText('Devolución')).toBeInTheDocument();
  });
});
