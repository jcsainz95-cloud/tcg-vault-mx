import { describe, expect, it } from 'vitest';
import { refundOutcome } from './vault-accessory-refund';
import type { PaymentRefundDTO } from '@/types/contract';

const row = (status: PaymentRefundDTO['status']) => ({ status }) as PaymentRefundDTO;

describe('refundOutcome (BWA-35)', () => {
  it('«Reembolsado» con el monto del servidor cuando alguna fila no falló', () => {
    expect(refundOutcome({ refunds: [row('failed'), row('submitted')], missingRefund: { refundCents: 900, state: 'refunded', lastAttemptFailed: false } }, 1)).toEqual({ refundCents: 900, state: 'refunded', lastAttemptFailed: false });
  });
  it('todas las filas failed ⇒ vuelve a ofrecerse con lastAttemptFailed', () => {
    expect(refundOutcome({ refunds: [row('failed')], missingRefund: { refundCents: 900, state: 'refunded', lastAttemptFailed: false } }, 1)).toEqual({ refundCents: 900, state: 'offered', lastAttemptFailed: true });
  });
  it('respuesta sin missingRefund ⇒ nunca «Reembolsado»', () => {
    expect(refundOutcome({} as never, 500).state).toBe('offered');
  });
  it('BWA-41 / FM2: el servidor dice state offered (Stripe falló) ⇒ offered con lastAttemptFailed y el monto congelado, aunque las filas no sean todas failed', () => {
    expect(refundOutcome({ refunds: [], missingRefund: { refundCents: 900, state: 'offered', lastAttemptFailed: true } }, 1)).toEqual({ refundCents: 900, state: 'offered', lastAttemptFailed: true });
    expect(refundOutcome({ refunds: [row('submitted')], missingRefund: { refundCents: 900, state: 'offered' } as never }, 1).state).toBe('offered');
  });
});
