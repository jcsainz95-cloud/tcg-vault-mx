import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { BuylistCardCapNote } from './BuylistCardCapNote';

describe('§FOTO-STOCK §7 · copy del rechazo (FS-20)', () => {
  it('cupo 0 y cupo N, es y en, sin cifras de existencias ni la palabra inventario', () => {
    const a = renderWithProviders(<BuylistCardCapNote maxAcceptable={0} />, 'es');
    expect(screen.getByTestId('card-cap-note').textContent).toBe('Por ahora no compramos más de esta carta');
    a.unmount();
    const b = renderWithProviders(<BuylistCardCapNote maxAcceptable={3} />, 'es');
    expect(screen.getByTestId('card-cap-note').textContent).toBe('Por ahora aceptamos hasta 3 de esta carta');
    expect(screen.getByTestId('card-cap-note').textContent).not.toMatch(/inventario|existencia/i);
    b.unmount();
    const c = renderWithProviders(<BuylistCardCapNote maxAcceptable={3} />, 'en');
    expect(screen.getByTestId('card-cap-note').textContent).toBe('For now we accept up to 3 of this card');
    c.unmount();
    renderWithProviders(<BuylistCardCapNote />, 'en');
    expect(screen.getByTestId('card-cap-note').textContent).toBe('For now we are not buying more of this card');
  });

  it('M-3 · cupo 1 es el borde: «hasta 1», no «no compramos» (y en inglés igual)', () => {
    const a = renderWithProviders(<BuylistCardCapNote maxAcceptable={1} />, 'es');
    expect(screen.getByTestId('card-cap-note').textContent).toBe('Por ahora aceptamos hasta 1 de esta carta');
    a.unmount();
    renderWithProviders(<BuylistCardCapNote maxAcceptable={1} />, 'en');
    expect(screen.getByTestId('card-cap-note').textContent).toBe('For now we accept up to 1 of this card');
  });
});
