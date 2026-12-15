import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test/render';
import { OrderItemStatusLine } from './OrderItemStatusLine';

/** `_BOVEDA_WA_ACC_4` §4.1 (excepción del dueño 2026-12-15): solo el reembolso ejecutado se ve, como «Reembolsada · MX$X», sin razón. */
describe('OrderItemStatusLine · solo «Reembolsada · MX$X»', () => {
  it.each([
    [{ kind: 'missing_at_prep', reason: 'damaged' }, 'es', /^Reembolsada · MX\$314\.58$/],
    [{ reason: 'not_found' }, 'en', /^Refunded · MX\$314\.58$/],
  ] as const)('refund %j (%s) ⇒ monto sin razón ni «no salió / dañada / no encontrada»', (r, loc, re) => {
    const { container } = renderWithIntl(
      <OrderItemStatusLine refund={{ ...r, amountCents: 31458, refundedAt: '2026-10-05T00:00:00Z' } as never} />,
      loc,
    );
    expect(screen.getByTestId('item-refund').textContent).toMatch(re);
    expect(container.textContent).not.toMatch(/no salió|dañad|no la encontramos|llegó|damaged|not found|didn/i);
  });

  it.each([
    [{ kind: 'after_delivery', reason: 'arrived_damaged' }, 'es', /^Reembolsada · MX\$314\.58 · Llegó en mala condición$/],
    [{ kind: 'after_delivery', reason: 'not_arrived' }, 'en', /^Refunded · MX\$314\.58 · Didn't arrive$/],
  ] as const)('BWA-92 item_delivered %j (%s) ⇒ SÍ muestra su motivo', (r, loc, re) => {
    renderWithIntl(<OrderItemStatusLine refund={{ ...r, amountCents: 31458, refundedAt: '2026-10-05T00:00:00Z' }} />, loc);
    expect(screen.getByTestId('item-refund').textContent).toMatch(re);
  });

  it('BWA-92 preparación succeeded (sin kind ni reason) ⇒ solo el monto', () => {
    renderWithIntl(<OrderItemStatusLine refund={{ amountCents: 31458, refundedAt: '2026-10-05T00:00:00Z' }} />, 'es');
    expect(screen.getByTestId('item-refund').textContent).toBe('Reembolsada · MX$314.58');
  });

  it('`refundedCents` (lineStatus=refunded) ⇒ mismo texto', () => {
    renderWithIntl(<OrderItemStatusLine refundedCents={18000} />, 'es');
    expect(screen.getByTestId('item-refund')).toHaveTextContent('Reembolsada · MX$180.00');
  });

  it('sin reembolso ejecutado ⇒ no pinta nada (línea normal)', () => {
    const { container } = renderWithIntl(<OrderItemStatusLine refund={null} />, 'es');
    expect(container.textContent).toBe('');
  });
});
