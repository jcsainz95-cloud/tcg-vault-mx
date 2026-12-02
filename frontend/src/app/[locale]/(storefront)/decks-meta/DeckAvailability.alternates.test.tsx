/**
 * §DECKS-NOMBRE.7 — línea sin stock de la edición exacta pero con `alternates[]`: sale disponible, con «Agregar»,
 * dice qué edición se lleva el cliente y el carrito recibe las piezas reales del servidor.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { MetaDeckGroupsDTO, MetaDeckLineDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import { DeckAvailability } from './DeckAvailability';

const alt = (qty: number, ids: string[]) => ({
  cardId: 'c-30c', name: 'Ultra Ball', setCode: '30C', number: '128', setName: '30th Celebration', qty, unitPriceMxnCents: 1100, inventoryItemIds: ids,
});
function line(over: Partial<MetaDeckLineDTO>): MetaDeckLineDTO {
  return {
    rawName: 'Ultra Ball', setCode: 'MEG', number: '131', quantity: 4, group: 'trainer', matchStatus: 'matched',
    card: { cardId: 'c-meg', name: 'Ultra Ball', imageUrl: 'https://img/x.png' },
    availableQty: 4, unitPriceMxnCents: 1100, unitInventoryItemIds: ['a1', 'a2', 'a3', 'a4'],
    alternates: [alt(4, ['a1', 'a2', 'a3', 'a4'])],
    ...over,
  };
}
const groups = (l: MetaDeckLineDTO): MetaDeckGroupsDTO => ({ pokemon: [], trainer: [l], energy: [] });

describe('DeckAvailability · alternates (§DECKS-NOMBRE)', () => {
  it('solo otra edición: disponible, «Agregar» y texto de edición (ES)', () => {
    renderWithProviders(<DeckAvailability groups={groups(line({}))} />);
    expect(screen.getByTestId('deck-line-alternate').textContent).toBe('Ultra Ball · otra edición (30C 128)');
    expect(screen.getByText('Disponible')).toBeInTheDocument();
    expect(screen.queryByText('No la tenemos')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Agregar' }).length).toBeGreaterThan(0);
  });
  it('mixto: «1 de MEG 131 + 3 de otra edición (30C 128)»', () => {
    renderWithProviders(<DeckAvailability groups={groups(line({ alternates: [alt(3, ['a2', 'a3', 'a4'])] }))} />);
    expect(screen.getByTestId('deck-line-alternate').textContent).toBe('1 de MEG 131 + 3 de otra edición (30C 128)');
  });
  it('EN y sin alternates no pinta nada', () => {
    const { unmount } = renderWithProviders(<DeckAvailability groups={groups(line({}))} />, 'en');
    expect(screen.getByTestId('deck-line-alternate').textContent).toBe('Ultra Ball · other edition (30C 128)');
    unmount();
    renderWithProviders(<DeckAvailability groups={groups(line({ alternates: undefined }))} />);
    expect(screen.queryByTestId('deck-line-alternate')).toBeNull();
  });
});
