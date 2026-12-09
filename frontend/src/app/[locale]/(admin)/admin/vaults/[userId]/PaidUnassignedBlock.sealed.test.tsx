import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { PaidUnassignedBlock } from './PaidUnassignedBlock';
import type { PaidUnassignedLine } from '@/lib/api/vault-unassigned';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

function line(id: string, card: Record<string, unknown>, extra: Record<string, unknown> = {}): PaidUnassignedLine {
  return {
    orderItemId: id,
    inventoryItemId: id,
    orderId: 'o1',
    orderNumber: 1,
    folio: 'F-1',
    finish: 'normal',
    reason: 'no_match',
    imageUrl: null,
    card,
    ...extra,
  } as unknown as PaidUnassignedLine;
}

/** §BOVEDA-DETALLE B-2: «Pagadas sin asignar» de sellado no pinta número ni colección del ancla. */
describe('PaidUnassignedBlock · BD-8 sellado', () => {
  it('sellado: sin Número ni Colección; carta suelta: sí', () => {
    renderWithProviders(
      <PaidUnassignedBlock
        lines={[
          line('s1', { name: 'ETB Prismatic', setName: 'Ancla Set', number: '12', setCode: 'ANC', productType: 'sealed' }, { isSealed: true }),
          line('c1', { name: 'Pikachu', setName: 'Base Set', number: '58', setCode: 'BS', setPrintedTotal: 102 }),
        ]}
      />,
      'es',
    );
    expect(screen.queryByTestId('paid-unassigned-s1-number')).toBeNull();
    expect(screen.queryByTestId('paid-unassigned-s1-collection')).toBeNull();
    expect(screen.getByTestId('paid-unassigned-c1-number')).toHaveTextContent('58/102');
    expect(screen.getByTestId('paid-unassigned-c1-collection')).toHaveTextContent('Base Set (BS)');
  });
});
