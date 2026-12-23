import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutSessionResponse, GuestOrderTrackingDTO } from '@/types/contract';
import { mockSpeiOrders, mockSpeiTracking, rememberMockSpeiOrder } from './lak-spei-mock';

/** SPEI-PANTALLA SP-30: el servidor falso tampoco entrega el bloque `payment` de un pendiente vencido. */
const EXPIRES = '2030-01-02T18:00:00.000Z';
const session = {
  orderId: 'ord-1', orderNumber: 'TCG-000001', breakdown: { totalCents: 100_000 },
  payment: { kind: 'spei', clabe: '646180000000000008', bankName: 'STP', reference: '1', amountCents: 100_000, amountRemainingCents: 100_000, expiresAt: EXPIRES },
} as unknown as CheckoutSessionResponse;
const paid = { breakdown: { totalCents: 100_000 } } as unknown as GuestOrderTrackingDTO;

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('mock SPEI · vencido sin datos de pago', () => {
  it('cuenta: vigente con bloque; 1 s tras vencer, sin CLABE y con el plazo', () => {
    vi.useFakeTimers({ now: Date.parse(EXPIRES) - 1000 });
    rememberMockSpeiOrder('u-1', session, ['inv-1']);
    expect(mockSpeiOrders('u-1')[0].payment).toBeDefined();
    vi.setSystemTime(Date.parse(EXPIRES) + 1000);
    const [order] = mockSpeiOrders('u-1');
    expect(order.payment).toBeUndefined();
    expect(order.paymentExpiresAt).toBe(EXPIRES);
    expect(JSON.stringify(order)).not.toContain('646180000000000008');
  });

  it('/pedido: el vencido va sin bloque y con el plazo pasado', () => {
    const data = mockSpeiTracking('mock-spei-lapsed', paid);
    expect(data.status).toBe('pendiente_pago');
    expect(data.payment).toBeUndefined();
    expect(Date.parse(data.paymentExpiresAt!)).toBeLessThan(Date.now());
  });

  it('/pedido: cancelado antes del plazo (`mock-spei-void`)', () => {
    const data = mockSpeiTracking('mock-spei-void', paid);
    expect(data.status).toBe('cancelado');
    expect(data.paidAt).toBeUndefined();
    expect(data.payment).toBeUndefined();
    expect(Date.parse(data.paymentExpiresAt!)).toBeGreaterThan(Date.now());
  });
});
