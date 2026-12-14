import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { WhatsappButton } from './WhatsappButton';

/** BWA-1/BWA-2: WhatsApp de bóveda (`variant="vault"`); sin teléfono válido no hay botón ni aviso. */
describe('WhatsappButton · variante bóveda', () => {
  it('con pedido: wa.me/52 + 10 dígitos y el texto de bóveda con el folio', () => {
    renderWithProviders(<WhatsappButton phone="55 1234 5678" recipientName="Misty Waterflower" folio="TCG-000123" variant="vault" testId="wa" />, 'es');
    const a = screen.getByTestId('wa') as HTMLAnchorElement;
    expect(a.href).toBe(`https://wa.me/525512345678?text=${encodeURIComponent('Hola Misty, te escribimos de TCG HUNT sobre tu bóveda (pedido TCG-000123).')}`);
    expect(a.className).toContain('min-h-11');
  });

  it('en la ficha (sin folio): texto sin pedido; en inglés el texto al cliente es el mismo', () => {
    renderWithProviders(<WhatsappButton phone="5512345678" recipientName={null} folio="" variant="vault" testId="wa" />, 'en');
    const a = screen.getByTestId('wa') as HTMLAnchorElement;
    expect(decodeURIComponent(a.href.split('text=')[1])).toBe('Hola cliente, te escribimos de TCG HUNT sobre tu bóveda.');
  });

  it('teléfono ausente o inválido: no pinta nada', () => {
    const { container } = renderWithProviders(<WhatsappButton phone={null} recipientName="A" folio="F" variant="vault" testId="wa" />, 'es');
    expect(container.textContent).toBe('');
    renderWithProviders(<WhatsappButton phone="123" recipientName="A" folio="F" variant="vault" testId="wa2" />, 'es');
    expect(screen.queryByTestId('wa2')).toBeNull();
  });
});
