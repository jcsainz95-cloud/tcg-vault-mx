import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { BuylistView } from './BuylistView';
import * as api from '@/lib/api';

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...props}>
      {children}
    </a>
  ),
}));

/**
 * §FOTO-STOCK §7.4 (FS-28, I-1 de QA): el binder cotiza en lote SIN `atCap`; al agregar una carta se pregunta SOLO por
 * esa carta (1 ítem) y, si viene `atCap`, se muestra el aviso del cotizador (mismo copy que el carrito).
 */
async function addCharizard() {
  fireEvent.change(screen.getByLabelText('Buscar set o carta'), { target: { value: 'Base' } });
  fireEvent.click(await screen.findByRole('button', { name: /Base Set/ }));
  const add = await screen.findByRole('button', { name: /^Agregar Charizard \(Normal\) a la venta/ });
  await waitFor(() => expect(add).toBeEnabled());
  return add;
}

describe('§FOTO-STOCK · binder agrega con quote/batch de la carta (FS-28)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('cupo 0: llama quote/batch con UN ítem (la carta agregada) y muestra el aviso, es', async () => {
    window.localStorage.setItem('tcg.mock.buylistCap', '0');
    renderWithProviders(<BuylistView />, 'es');
    const add = await addCharizard();
    const batch = vi.spyOn(api, 'batchQuote');
    fireEvent.click(add);
    await waitFor(() => expect(batch).toHaveBeenCalledTimes(1));
    const items = batch.mock.calls[0][0];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ productType: 'raw', rawCondition: 'NM', finish: 'normal' });
    const note = await screen.findByTestId('added-cap-note');
    expect(note.textContent).toContain('Por ahora no compramos más de esta carta');
    expect(note.textContent).not.toMatch(/inventario|existencia/i);
  });

  it('sin tope alcanzado: la misma llamada de 1 ítem y ningún aviso', async () => {
    renderWithProviders(<BuylistView />, 'es');
    const add = await addCharizard();
    const batch = vi.spyOn(api, 'batchQuote');
    fireEvent.click(add);
    await waitFor(() => expect(batch).toHaveBeenCalledTimes(1));
    expect(batch.mock.calls[0][0]).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId('added-cap-note')).toBeNull();
  });

  it('si quote/batch falla, la carta queda en el carrito y no hay aviso (la puerta real es el 409 del envío)', async () => {
    renderWithProviders(<BuylistView />, 'en');
    fireEvent.change(screen.getByLabelText('Search set or card'), { target: { value: 'Base' } });
    fireEvent.click(await screen.findByRole('button', { name: /Base Set/ }));
    const add = await screen.findByRole('button', { name: /^Add Charizard \(Normal\)/ });
    await waitFor(() => expect(add).toBeEnabled());
    vi.spyOn(api, 'batchQuote').mockRejectedValue(new Error('red'));
    fireEvent.click(add);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId('added-cap-note')).toBeNull();
    expect(screen.getByTestId('sell-cart-fab')).toBeInTheDocument();
  });
});
