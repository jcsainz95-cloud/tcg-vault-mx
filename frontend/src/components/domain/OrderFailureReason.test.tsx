import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { OrderFailureReason } from './OrderFailureReason';

describe('§PEDIDOS-FALLIDOS · OrderFailureReason', () => {
  it.each([
    ['expired', null, 'No terminó de pagar'],
    ['canceled', null, 'Pago cancelado'],
    ['superseded', null, 'Volvió a empezar el pago'],
    ['internal_error', null, 'Error interno'],
    [null, null, 'Sin motivo registrado'],
    ['bank_declined', 'insufficient_funds', 'El banco rechazó el pago: fondos insuficientes'],
    ['bank_declined', 'stolen_card', 'El banco rechazó el pago'],
  ] as const)('%s/%s ⇒ %s', (r, d, text) => {
    renderWithProviders(<OrderFailureReason reason={r} detail={d} testId="x" />, 'es');
    expect(screen.getByTestId('x')).toHaveTextContent(new RegExp(`^${text}$`));
    expect(screen.queryByText(/stolen|robad/i)).toBeNull();
  });
  it('en inglés y con código técnico secundario en el detalle', () => {
    renderWithProviders(<OrderFailureReason reason="bank_declined" detail="expired_card" showTechnical testId="x" />, 'en');
    expect(screen.getByTestId('x')).toHaveTextContent('The bank declined the payment: expired card');
    expect(screen.getByText('Technical code: expired_card')).toBeInTheDocument();
  });
  it('el código enmascarado no aparece ni como código técnico', () => {
    renderWithProviders(<OrderFailureReason reason="bank_declined" detail="fraudulent" showTechnical testId="x" />, 'es');
    expect(screen.queryByText(/fraudulent/)).toBeNull();
  });
  it('expired con pista en el detalle', () => {
    renderWithProviders(<OrderFailureReason reason="expired" withHint testId="x" />, 'es');
    expect(screen.getByTestId('x')).toHaveTextContent('No terminó de pagar (venció la reserva de 60 min)');
  });
});
