import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { CostFloorChip } from './inventory-cost-floor-chip';

/** §PISO-COSTO §5: chip en el inventario del panel; en modo prueba aclara que no se oculta nada. */
const mode = vi.hoisted(() => ({ value: 'on' as 'on' | 'shadow' }));
vi.mock('@/hooks/useCostFloorCount', () => ({ useCostFloorMode: () => mode.value }));

describe('CostFloorChip', () => {
  it('sin dato no pinta nada', () => {
    const { container } = renderWithProviders(<CostFloorChip costFloor={null} />, 'es');
    expect(container).toBeEmptyDOMElement();
  });
  it('frenada con freno activo y liberada', () => {
    mode.value = 'on';
    const { unmount } = renderWithProviders(<CostFloorChip costFloor={{ kind: 'piece', status: 'blocked' }} />, 'es');
    expect(screen.getByTestId('cost-floor-chip')).toHaveTextContent('Frenada por costo');
    unmount();
    renderWithProviders(<CostFloorChip costFloor={{ kind: 'sku', status: 'released' }} />, 'es');
    expect(screen.getByTestId('cost-floor-chip')).toHaveTextContent('Liberada');
  });
  it('en modo prueba dice «Se frenaría» y que no se oculta nada', () => {
    mode.value = 'shadow';
    renderWithProviders(<CostFloorChip costFloor={{ kind: 'sku', status: 'blocked' }} />, 'en');
    const c = screen.getByTestId('cost-floor-chip');
    expect(c).toHaveTextContent('Would be held (test)');
    expect(c).toHaveAttribute('title', expect.stringContaining('nothing is hidden'));
  });
});
