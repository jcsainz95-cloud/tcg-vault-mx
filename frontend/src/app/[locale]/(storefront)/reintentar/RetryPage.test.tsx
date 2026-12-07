import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { RetryResolveItemDTO } from "@/types/contract";
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import * as rec from '@/lib/api/order-recovery';
import { RetryPage } from './RetryPage';

const replace = vi.fn();
const push = vi.fn();
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/reintentar',
  useRouter: () => ({ push, replace }),
  Link: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));

const item = (o: Partial<RetryResolveItemDTO> = {}) => ({ productRef: 'p1', kind: 'piece' as const, name: 'Charizard ex', qty: 1, available: true, availableQty: 1, ...o });
const at = (s: string) => window.history.replaceState(null, '', `/es/reintentar${s}`);

beforeEach(() => {
  vi.restoreAllMocks();
  replace.mockClear();
  push.mockClear();
  localStorage.clear();
});

describe('§PEDIDOS-FALLIDOS PF-13 · /reintentar', () => {
  it('todo disponible: arma carrito nuevo, quita el token de la URL y va al checkout', async () => {
    at('?t=tok-1');
    const spy = vi.spyOn(rec, 'resolveRetryToken').mockResolvedValue({ items: [item(), item({ productRef: 'p2', name: 'Pikachu' })] });
    renderWithProviders(<RetryPage />, 'es');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/checkout'));
    expect(spy).toHaveBeenCalledWith('tok-1');
    expect(window.location.search).toBe('');
    expect(JSON.parse(localStorage.getItem('tcg.cart')!).ids).toEqual(['p1', 'p2']);
  });

  it('disponibilidad parcial: carrito solo con lo disponible, el resto «Agotado», sin redirigir', async () => {
    at('?t=tok-2');
    vi.spyOn(rec, 'resolveRetryToken').mockResolvedValue({
      items: [item(), item({ productRef: 'p2', name: 'Pikachu', available: false, availableQty: 0 })],
    });
    renderWithProviders(<RetryPage />, 'es');
    expect(await screen.findByText('Algunas cartas ya no están disponibles')).toBeInTheDocument();
    expect(screen.getByText('Agotado')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('tcg.cart')!).ids).toEqual(['p1']);
    screen.getByTestId('retry-continue').click();
    expect(push).toHaveBeenCalledWith('/checkout');
  });

  it('accesorio: usa kind y availableQty (no qty>1)', async () => {
    at('?t=tok-a');
    vi.spyOn(rec, 'resolveRetryToken').mockResolvedValue({ items: [item({ productRef: 'acc-1', kind: 'accessory', name: 'Fundas', qty: 5, availableQty: 3 })] });
    renderWithProviders(<RetryPage />, 'es');
    await screen.findByTestId('retry-continue');
    const c = JSON.parse(localStorage.getItem('tcg.cart')!);
    expect(c.ids).toEqual([]);
    expect(c.accessories).toEqual([{ id: 'acc-1', qty: 3 }]);
  });

  it('NO vacía el carrito existente: suma, salta piezas ya presentes y topa accesorios a availableQty contando lo que hay', async () => {
    at('?t=tok-m');
    localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['other', 'p1'], accessories: [{ id: 'acc-1', qty: 2 }], deckPulls: [], updatedAt: Date.now() }));
    vi.spyOn(rec, 'resolveRetryToken').mockResolvedValue({
      items: [item(), item({ productRef: 'acc-1', kind: 'accessory', name: 'Fundas', qty: 4, availableQty: 3 })],
    });
    renderWithProviders(<RetryPage />, 'es');
    await screen.findByTestId('retry-continue');
    const c = JSON.parse(localStorage.getItem('tcg.cart')!);
    expect(c.ids).toEqual(['other', 'p1']);
    expect(c.accessories).toEqual([{ id: 'acc-1', qty: 3 }]);
  });

  it('todo disponible pero con menos unidades: NO redirige en silencio, muestra la lista con «Continuar al pago»', async () => {
    at('?t=tok-f');
    vi.spyOn(rec, 'resolveRetryToken').mockResolvedValue({
      items: [item({ productRef: 'acc-2', kind: 'accessory', name: 'Fundas', qty: 5, availableQty: 2 })],
    });
    renderWithProviders(<RetryPage />, 'es');
    expect(await screen.findByTestId('retry-continue')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('nada disponible: mensaje y enlace al catálogo; sin botón de pago', async () => {
    at('?t=tok-3');
    vi.spyOn(rec, 'resolveRetryToken').mockResolvedValue({ items: [item({ available: false, availableQty: 0 })] });
    renderWithProviders(<RetryPage />, 'en');
    expect(await screen.findByText('Those cards are no longer available')).toBeInTheDocument();
    expect(screen.getByText('Sold out')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse the catalog' })).toHaveAttribute('href', '/catalog');
    expect(screen.queryByTestId('retry-continue')).toBeNull();
  });

  it('token inválido (404): mensaje genérico con enlace a la tienda, sin PII', async () => {
    at('?t=bad');
    vi.spyOn(rec, 'resolveRetryToken').mockRejectedValue(new ApiClientError(404, { code: 'NOT_FOUND', message: 'x' }));
    renderWithProviders(<RetryPage />, 'es');
    expect(await screen.findByText('Este enlace ya no funciona')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a la tienda' })).toHaveAttribute('href', '/');
    expect(window.location.search).toBe('');
  });

  it('sin token ⇒ inválido sin llamar al servidor', async () => {
    at('');
    const spy = vi.spyOn(rec, 'resolveRetryToken');
    renderWithProviders(<RetryPage />, 'es');
    expect(await screen.findByTestId('retry-invalid')).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});
