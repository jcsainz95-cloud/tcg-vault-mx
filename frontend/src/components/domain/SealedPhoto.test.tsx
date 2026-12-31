import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SealedPhoto } from './SealedPhoto';

// Proporciones reales de sellados: 1000×953, 682×1000, 1000×525. La caja NO debe fijar 5:7 ni recortar.
describe.each(['/a-1000x953.png', '/b-682x1000.png', '/c-1000x525.png'])('SealedPhoto %s', (src) => {
  it('escenario sin marco ni tarjeta blanca: foto fundida al papel, sin recorte y sin agrandar', () => {
    render(<SealedPhoto src={src} alt="Booster Box" />);
    const stage = screen.getByTestId('sealed-photo');
    expect(stage.className).toMatch(/aspect-square/);
    expect(stage.className).toMatch(/bg-surface-2/);
    expect(stage.className).not.toMatch(/(^|\s)border|bg-photo-mat/);
    const img = screen.getByAltText('Booster Box');
    expect(img.className).toMatch(/mix-blend-multiply/);
    expect(img.className).toMatch(/object-scale-down/);
    expect(img).toHaveAttribute('lang', 'en');
    expect(img).toHaveAttribute('loading', 'lazy');
  });
});

describe('SealedPhoto · prioridad y miniatura del panel', () => {
  it('con `priority` carga ya y con prioridad alta', () => {
    render(<SealedPhoto src="/a.png" alt="x" priority />);
    expect(screen.getByAltText('x')).toHaveAttribute('loading', 'eager');
    expect(screen.getByAltText('x')).toHaveAttribute('fetchpriority', 'high');
  });
  it('`compact` (M3) conserva la tarjeta de 48 px con marco y sin mezcla', () => {
    render(<SealedPhoto src="/a.png" alt="x" compact />);
    const card = screen.getByTestId('sealed-photo');
    expect(card.className).toMatch(/h-12 w-12/);
    expect(card.className).toMatch(/bg-photo-mat/);
    expect(screen.getByAltText('x').className).not.toMatch(/mix-blend/);
    expect(screen.getByAltText('x')).not.toHaveAttribute('loading');
  });
});

describe('SealedPhoto · sin foto o rota', () => {
  it('sin src deja la tarjeta sin imagen', () => {
    render(<SealedPhoto src={null} alt="x" />);
    expect(screen.queryByRole('img')).toBeNull();
  });
  it('si la foto falla no deja imagen rota', () => {
    render(<SealedPhoto src="/rota.png" alt="x" />);
    fireEvent.error(screen.getByAltText('x'));
    expect(screen.queryByAltText('x')).toBeNull();
  });
  it('la teja rota muestra el nombre del producto', () => {
    render(<SealedPhoto src="/rota.png" alt="x" fallbackText="Booster Box" />);
    fireEvent.error(screen.getByAltText('x'));
    expect(screen.getByText('Booster Box')).toBeInTheDocument();
  });
});
