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
        <RefundCredit state="succeeded" cents={3_000} card={7_000} />
        <ManualRefundCredit cents={2_000} transfer={5_000} />
      </>,
      'es',
    );
    expect(screen.getByTestId('refund-credit')).toHaveTextContent('MX$70.00 volvió a tu tarjeta y MX$30.00 a tu crédito');
    expect(screen.getByTestId('manual-refund-credit')).toHaveTextContent('MX$50.00 va por transferencia y MX$20.00 volvió a tu crédito');
  });
});

/** CT-5 · solo una fila `succeeded` puede decir que el dinero volvió. */
describe('CT-5 · reembolso no completado', () => {
  const back = /volvió|volvieron|went back|returned/i;

  it.each([
    ['es', 'De esto, la devolución de MX$117.09 a tu tarjeta falló. La parte de MX$0.71 en crédito no está confirmada: revisa tu saldo en tu cuenta.'],
    ['en', 'Of this, the MX$117.09 refund to your card failed. The MX$0.71 store credit part is not confirmed: check your balance in your account.'],
  ] as const)('%s · fila `failed` mixta: qué falló y qué no está confirmado', (locale, text) => {
    renderWithProviders(<RefundCredit state="failed" cents={71} card={11_709} />, locale);
    expect(screen.getByTestId('refund-credit').textContent).toBe(text);
    expect(screen.getByTestId('refund-credit').textContent).not.toMatch(back);
  });

  it('`failed` sin parte de tarjeta: solo habla del crédito', () => {
    renderWithProviders(<RefundCredit state="failed" cents={71} card={0} />, 'es');
    expect(screen.getByTestId('refund-credit').textContent).toBe(
      'La parte de MX$0.71 en crédito no está confirmada: revisa tu saldo en tu cuenta.',
    );
  });

  it.each(['pending', 'requested'])('fila `%s`: en futuro, nunca «volvió»', (state) => {
    const { unmount } = renderWithProviders(<RefundCredit state={state} cents={71} card={11_709} />, 'es');
    expect(screen.getByTestId('refund-credit').textContent).toBe('De esto, MX$117.09 va a tu tarjeta y MX$0.71 a tu crédito.');
    unmount();
    renderWithProviders(<RefundCredit state={state} cents={71} />, 'en');
    expect(screen.getByTestId('refund-credit').textContent).toBe('Of this, MX$0.71 goes to your store credit.');
  });
});
