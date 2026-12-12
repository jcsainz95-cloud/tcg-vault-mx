/** §BALL-15/16 (pantalla) · «Revisión de versiones»: solo súper-admin; reclasificar pide confirmación y muestra el precio nuevo. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import type { PatternReviewResponse } from '@/types/contract';

const role = vi.hoisted(() => ({ superAdmin: true }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: role.superAdmin ? 'super_admin' : 'vault_operator', setRole: () => {}, isSuperAdmin: role.superAdmin, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/admin/pattern-review',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
const api = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('@/lib/api/pattern-review', () => ({ getPatternReview: api.get, setItemPattern: api.set }));

import { PatternReviewView } from './PatternReviewView';

const PAGE: PatternReviewResponse = {
  items: [
    { itemId: 'i1', folio: 'INV-1', cardId: 'c1', name: 'Noctowl', setCode: 'PRE', number: '078', language: 'en', finish: 'reverse_holo', status: 'in_stock', unitPriceCents: 1500, reason: 'reverse_in_pattern_set', reverseNormal: true,
      options: [{ pattern: { code: 'poke_ball', label: 'Poke Ball Pattern' }, cardProductId: 7, salePriceCents: 8900 }, { pattern: { code: 'master_ball', label: 'Master Ball Pattern' }, cardProductId: 8, salePriceCents: null }] },
    { itemId: 'i2', folio: 'INV-2', cardId: 'c2', name: 'Gible', setCode: 'WHT', number: '040', language: 'es', finish: 'holofoil', status: 'listed', unitPriceCents: 3000, reason: 'disguised_holofoil', reverseNormal: true,
      options: [{ pattern: { code: 'poke_ball', label: 'Poke Ball Pattern' }, cardProductId: 9, salePriceCents: 5100 }] },
  ],
  nextCursor: null,
  totals: { total: 2, bySet: { PRE: 1, WHT: 1 } },
  customerOwnedExcluded: 3,
};

beforeEach(() => {
  vi.clearAllMocks();
  role.superAdmin = true;
  api.get.mockResolvedValue(PAGE);
});

describe('§BALL · Revisión de versiones', () => {
  it('el operador no ve la lista ni pide nada al servidor (BALL-15, capa de pantalla)', () => {
    role.superAdmin = false;
    renderWithProviders(<PatternReviewView />);
    expect(screen.queryByTestId('review-list')).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('lista las piezas con motivo, precio de hoy, opciones con su precio y las de clientes contadas aparte', async () => {
    renderWithProviders(<PatternReviewView />);
    const rows = await screen.findAllByTestId('review-row');
    expect(rows).toHaveLength(2);
    expect(screen.getByTestId('review-total').textContent).toBe('2 piezas por revisar');
    expect(screen.getByText(/3 piezas de clientes en bóveda no se tocan/)).toBeTruthy();
    expect(within(rows[0]).getByText('Cargada como reverse', { exact: false })).toBeTruthy();
    expect(within(rows[1]).getByText('Cargada como Holofoil', { exact: false })).toBeTruthy();
    expect(within(rows[0]).getAllByTestId('review-option')[0].textContent).toContain('89.00');
    expect(within(rows[0]).getAllByTestId('review-option')[1].textContent).toContain('Sin precio');
  });

  it('CF-1: el filtro de set manda `setCode`, nunca `setId`', async () => {
    renderWithProviders(<PatternReviewView />);
    await screen.findAllByTestId('review-row');
    fireEvent.change(screen.getByLabelText('Set'), { target: { value: 'WHT' } });
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.objectContaining({ setCode: 'WHT' })));
    expect(api.get.mock.calls.every(([q]) => !('setId' in q))).toBe(true);
  });

  it('CF-5: en una pieza Holofoil el botón dice «Es Holofoil»; en reverse, «Es reverse normal»', async () => {
    renderWithProviders(<PatternReviewView />);
    const rows = await screen.findAllByTestId('review-row');
    expect(within(rows[0]).getByTestId('review-normal').textContent).toBe('Es reverse normal');
    expect(within(rows[1]).getByTestId('review-normal').textContent).toBe('Es Holofoil');
    fireEvent.click(within(rows[1]).getByTestId('review-normal'));
    expect(screen.getByTestId('review-confirm-body').textContent).toContain('Holofoil');
  });

  it('reclasificar pide confirmación; al aceptar manda el patrón y muestra el precio nuevo del servidor', async () => {
    api.set.mockResolvedValue({ itemId: 'i1', folio: 'INV-1', from: { cardProductId: null, finish: 'reverse_holo' }, to: { cardProductId: 7, finish: 'reverse_holo' }, unitPriceCents: 8900, priceRefreshQueued: false });
    renderWithProviders(<PatternReviewView />);
    const rows = await screen.findAllByTestId('review-row');
    fireEvent.click(within(rows[0]).getAllByTestId('review-option')[0]);
    expect(api.set).not.toHaveBeenCalled();
    expect(screen.getByTestId('review-confirm-body').textContent).toContain('Poké Ball');
    fireEvent.click(screen.getByTestId('review-confirm'));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith('i1', { pattern: 'poke_ball', expectedCardProductId: null }));
    expect((await screen.findByTestId('review-result')).textContent).toBe('INV-1: ahora es Poké Ball. Precio MX$89.00.');
  });

  it('«Reverse normal» manda null con confirmNormal; un 409 se explica sin jerga', async () => {
    api.set.mockRejectedValue(new ApiClientError(409, { code: 'ITEM_LOCKED', message: 'x' }));
    renderWithProviders(<PatternReviewView />);
    const rows = await screen.findAllByTestId('review-row');
    fireEvent.click(within(rows[1]).getByTestId('review-normal'));
    fireEvent.click(screen.getByTestId('review-confirm'));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith('i2', { pattern: null, expectedCardProductId: null, confirmNormal: true }));
    expect((await screen.findByTestId('review-result')).textContent).toContain('reservada');
  });

  // CF-9 / BALL-27/28/33
  it('CF-9: «Quedaría en» y el botón muestran `salePriceCents` (precio de venta), nunca otro campo', async () => {
    renderWithProviders(<PatternReviewView />);
    const rows = await screen.findAllByTestId('review-row');
    fireEvent.click(within(rows[0]).getAllByTestId('review-option')[0]);
    expect(screen.getByTestId('review-confirm-body').textContent).toContain('Quedaría en MX$89.00');
  });

  it('CF-9: «Deshacer» manda `revert` con el producto en el que quedó la pieza', async () => {
    api.set.mockResolvedValueOnce({ itemId: 'i1', folio: 'INV-1', from: { cardProductId: null, finish: 'holofoil' }, to: { cardProductId: 7, finish: 'reverse_holo' }, unitPriceCents: 8900, priceRefreshQueued: false });
    api.set.mockResolvedValueOnce({ itemId: 'i1', folio: 'INV-1', from: { cardProductId: 7, finish: 'reverse_holo' }, to: { cardProductId: null, finish: 'holofoil' }, unitPriceCents: 3000, priceRefreshQueued: false });
    renderWithProviders(<PatternReviewView />);
    const rows = await screen.findAllByTestId('review-row');
    fireEvent.click(within(rows[0]).getAllByTestId('review-option')[0]);
    fireEvent.click(screen.getByTestId('review-confirm'));
    fireEvent.click(await screen.findByTestId('review-undo'));
    await waitFor(() => expect(api.set).toHaveBeenLastCalledWith('i1', { revert: true, expectedCardProductId: 7 }));
    expect((await screen.findByTestId('review-result')).textContent).toContain('deshecho');
  });

  it('CF-9: «Deshacer» también está tras «Es Holofoil» (producto null)', async () => {
    api.set.mockResolvedValueOnce({ itemId: 'i2', folio: 'INV-2', from: { cardProductId: null, finish: 'holofoil' }, to: { cardProductId: null, finish: 'holofoil' }, unitPriceCents: 3000, priceRefreshQueued: false });
    api.set.mockResolvedValueOnce({ itemId: 'i2', folio: 'INV-2', from: { cardProductId: null, finish: 'holofoil' }, to: { cardProductId: null, finish: 'holofoil' }, unitPriceCents: 3000, priceRefreshQueued: false });
    renderWithProviders(<PatternReviewView />);
    const rows = await screen.findAllByTestId('review-row');
    fireEvent.click(within(rows[1]).getByTestId('review-normal'));
    fireEvent.click(screen.getByTestId('review-confirm'));
    fireEvent.click(await screen.findByTestId('review-undo'));
    await waitFor(() => expect(api.set).toHaveBeenLastCalledWith('i2', { revert: true, expectedCardProductId: null }));
  });

  it('BALL-33: sin «Es normal» si la carta no tiene reverse normal (ASC) o si la pieza es `normal`', async () => {
    api.get.mockResolvedValue({
      ...PAGE,
      items: [
        { ...PAGE.items[0], itemId: 'a1', reverseNormal: false },
        { ...PAGE.items[0], itemId: 'a2', finish: 'normal' },
        { ...PAGE.items[1], itemId: 'a3', reverseNormal: false },
      ],
    });
    renderWithProviders(<PatternReviewView />);
    const rows = await screen.findAllByTestId('review-row');
    expect(within(rows[0]).queryByTestId('review-normal')).toBeNull();
    expect(within(rows[1]).queryByTestId('review-normal')).toBeNull();
    expect(within(rows[2]).getByTestId('review-normal').textContent).toBe('Es Holofoil');
  });

  it.each([
    ['NO_TARGET_PRICE', 409, 'todavía no tiene precio'],
    ['USE_REVERT', 422, 'Deshacer'],
    ['NOTHING_TO_REVERT', 409, 'nada que deshacer'],
  ])('CF-9: %s tiene mensaje propio, no «Intenta de nuevo»', async (code, status, text) => {
    api.set.mockRejectedValue(new ApiClientError(status, { code, message: 'x' }));
    renderWithProviders(<PatternReviewView />);
    const rows = await screen.findAllByTestId('review-row');
    fireEvent.click(within(rows[0]).getAllByTestId('review-option')[0]);
    fireEvent.click(screen.getByTestId('review-confirm'));
    const msg = (await screen.findByTestId('review-result')).textContent ?? '';
    expect(msg).toContain(text);
    expect(msg).not.toContain('Intenta de nuevo');
  });
});
