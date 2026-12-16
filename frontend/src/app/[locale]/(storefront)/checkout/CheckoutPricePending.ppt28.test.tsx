import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import { useCart } from '@/lib/cart';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';

/**
 * PPT-28 (Lote 1c): carrito de 2 con 1 pieza en precio pendiente ⇒ el aviso dice el NOMBRE de la pieza (de la última
 * cotización buena, guardada localmente), «Quitar» la saca del carrito y la cotización del resto se repite. Mutación:
 * ignorar `details.items` ⇒ vuelve el texto genérico y no hay «Quitar» ⇒ estas pruebas se ponen rojas.
 */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, getGuestCheckoutQuote: vi.fn() };
});

import { getGuestCheckoutQuote } from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { GuestCheckoutView } from './GuestCheckoutView';
import { setCheckoutViewport } from './test-viewport';
import { pricePendingIds } from './price-pending';

setCheckoutViewport('desktop');

const pending = (id: string) =>
  new ApiClientError(422, { code: 'PRICE_PENDING', message: 'pending', details: { items: [{ inventoryItemId: id, version: null }] } });

describe('PPT-28 · pricePendingIds', () => {
  it('solo ids del detalle que siguen en el carrito', () => {
    expect(pricePendingIds(pending('a'), ['a', 'b'])).toEqual(['a']);
    expect(pricePendingIds(pending('zzz'), ['a', 'b'])).toEqual([]);
    expect(pricePendingIds(new ApiClientError(422, { code: 'PRICE_PENDING', message: 'x' }), ['a'])).toEqual([]);
    expect(pricePendingIds(new ApiClientError(409, { code: 'CONFLICT', message: 'x', details: { items: [{ inventoryItemId: 'a' }] } }), ['a'])).toEqual([]);
  });
});

describe('PPT-28 · checkout con una pieza en precio pendiente', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-a', 'inv-b'], updatedAt: Date.now() }));
    window.localStorage.setItem('tcg.cartNames', JSON.stringify({ 'inv-a': 'Charizard ex', 'inv-b': 'Pikachu' }));
    vi.mocked(getGuestCheckoutQuote).mockReset();
  });

  it('nombra la pieza, «Quitar» la saca del carrito y recotiza solo con la otra', async () => {
    vi.mocked(getGuestCheckoutQuote).mockImplementation(async (ids: string[]) => {
      if (ids.includes('inv-a')) throw pending('inv-a');
      throw new ApiClientError(500, { code: 'STOP', message: 'fin de la prueba' });
    });
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    expect(await screen.findByText('Charizard ex ya no tiene precio disponible.')).toBeInTheDocument();
    expect(screen.queryByText(/Esta carta tiene precio pendiente/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Charizard ex del carrito' }));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('tcg.cart')!).ids).toEqual(['inv-b']));
    await waitFor(() => expect(vi.mocked(getGuestCheckoutQuote).mock.calls.some((c) => JSON.stringify(c[0]) === '["inv-b"]')).toBe(true));
    expect(screen.queryByText(/Charizard ex ya no tiene precio/)).not.toBeInTheDocument();
  });

  it('a11y (qa C3): tras «Quitar» el foco va al encabezado del carrito; si queda otra pendiente, a su «Quitar»', async () => {
    vi.mocked(getGuestCheckoutQuote).mockImplementation(async (ids: string[]) => {
      if (ids.includes('inv-a')) throw pending('inv-a');
      if (ids.includes('inv-b')) throw pending('inv-b');
      throw new ApiClientError(500, { code: 'STOP', message: 'fin' });
    });
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    await userEvent.click(await screen.findByRole('button', { name: 'Quitar Charizard ex del carrito' }));
    const next = await screen.findByRole('button', { name: 'Quitar Pikachu del carrito' });
    await waitFor(() => expect(next).toHaveFocus());
    await userEvent.click(next);
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
  });

  it('EN y sin nombre conocido ⇒ texto genérico, pero con «Remove»', async () => {
    window.localStorage.removeItem('tcg.cartNames');
    vi.mocked(getGuestCheckoutQuote).mockRejectedValue(pending('inv-a'));
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'en');
    expect(await screen.findByText('An item in your cart no longer has an available price.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove item from cart' })).toBeInTheDocument();
  });
});

describe('PPT-28 · el nombre se guarda AL AÑADIR al carrito', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(getGuestCheckoutQuote).mockReset();
  });

  it('carrito recién armado (sin cotización buena) ⇒ la primera cotización da PRICE_PENDING y el aviso dice el nombre', async () => {
    const { result } = renderHook(() => useCart());
    act(() => {
      result.current.add('inv-a', 'Charizard ex');
      result.current.add('inv-b', 'Pikachu');
    });
    vi.mocked(getGuestCheckoutQuote).mockRejectedValue(pending('inv-a'));
    renderWithProviders(<GuestCheckoutView onPaid={vi.fn()} onAccountReady={vi.fn()} />, 'es');
    expect(await screen.findByText('Charizard ex ya no tiene precio disponible.')).toBeInTheDocument();
  });

  it('quitar la pieza o vaciar el carrito borra su nombre', () => {
    const { result } = renderHook(() => useCart());
    act(() => {
      result.current.add('inv-a', 'Charizard ex');
      result.current.add('inv-b', 'Pikachu');
    });
    act(() => result.current.remove('inv-a'));
    expect(JSON.parse(window.localStorage.getItem('tcg.cartNames')!)).toEqual({ 'inv-b': 'Pikachu' });
    act(() => result.current.clear());
    expect(window.localStorage.getItem('tcg.cartNames')).toBeNull();
  });
});
