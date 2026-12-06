import { describe, it, expect } from 'vitest';
import { failureReasonView } from './order-recovery';

describe('§PEDIDOS-FALLIDOS · failureReasonView', () => {
  it('null/undefined ⇒ «none» (no se infiere el pasado)', () => {
    expect(failureReasonView(null, null).reasonKey).toBe('none');
    expect(failureReasonView(undefined, 'insufficient_funds').reasonKey).toBe('none');
  });
  it('mapea códigos de Stripe a frases y deja el código técnico', () => {
    expect(failureReasonView('bank_declined', 'insufficient_funds')).toEqual({ reasonKey: 'bank_declined', detailKey: 'insufficient_funds', technicalCode: 'insufficient_funds' });
    expect(failureReasonView('bank_declined', 'do_not_honor').detailKey).toBe('card_declined');
    expect(failureReasonView('bank_declined', 'incorrect_cvc').detailKey).toBe('bad_card_data');
  });
  it.each(['lost_card', 'stolen_card', 'fraudulent', 'pickup_card'])('enmascara %s: sin matiz ni código técnico', (c) => {
    expect(failureReasonView('bank_declined', c)).toEqual({ reasonKey: 'bank_declined', detailKey: null, technicalCode: null });
  });
  it('código desconocido ⇒ frase genérica; detalle en otro motivo se ignora', () => {
    expect(failureReasonView('bank_declined', 'weird_code').detailKey).toBeNull();
    expect(failureReasonView('expired', 'insufficient_funds').detailKey).toBeNull();
  });
});
