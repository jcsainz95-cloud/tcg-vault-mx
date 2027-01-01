import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { CreditOfTotal, ManualRefundCredit, RefundCredit } from '@/components/domain/store-credit/OrderCredit';

/** §CREDITO-TIENDA §6 ⊕ · con las dos cifras del servidor se dicen las dos; sin el campo, el texto de antes. */
describe('reparto de un reembolso', () => {
  it('panel: con cardCents dice tarjeta y crédito; sin él, solo la parte de crédito', () => {
    const { unmount } = renderWithProviders(<CreditOfTotal cents={3_000} total={10_000} card={7_000} />, 'es');
    expect(screen.getByTestId('credit-of-total')).toHaveTextContent('MX$70.00 a tarjeta · MX$30.00 a crédito');
    unmount();
    renderWithProviders(<CreditOfTotal cents={3_000} total={10_000} />, 'es');
    expect(screen.getByTestId('credit-of-total')).toHaveTextContent('De ese total, MX$30.00 es crédito');
  });

  it('cliente: tarjeta y transferencia', () => {
    renderWithProviders(
      <>
        <RefundCredit cents={3_000} card={7_000} />
        <ManualRefundCredit cents={2_000} transfer={5_000} />
      </>,
      'es',
    );
    expect(screen.getByTestId('refund-credit')).toHaveTextContent('MX$70.00 volvió a tu tarjeta y MX$30.00 a tu crédito');
    expect(screen.getByTestId('manual-refund-credit')).toHaveTextContent('MX$50.00 va por transferencia y MX$20.00 volvió a tu crédito');
  });
});
