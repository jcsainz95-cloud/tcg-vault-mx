import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { CellDrawer } from './CellDrawer';
import type { CaptureBatchState, CaptureLine } from './capture';
import type { MasterSetCardCellDTO } from '@/types/contract';

/**
 * §PISO-COSTO F0 / F0b (front): MP-5 (sin precio ⇒ «—», nunca 0), MP-1 (el CTA pinta el precio del servidor tal cual)
 * y CB-1 (alta «compra» del cajón del master set exige costo; «regalo» = 0 explícito).
 */
function cell(buyable: { inventoryItemId: string; salePriceCents: number | null } | null): MasterSetCardCellDTO {
  return {
    cardId: 'c1',
    number: '4',
    name: 'Charizard',
    availableFinishes: ['normal'],
    countsByFinish: [],
    totalCount: 0,
    isSecretRare: false,
    expectedVariantCount: 1,
    coveredVariantCount: 0,
    variants: [{ finish: 'normal', count: 0, covered: false, buyable }],
  } as MasterSetCardCellDTO;
}

function batchStub() {
  const queueAndSubmit = vi.fn<(line: CaptureLine) => void>();
  return {
    lines: [],
    totalPieces: 0,
    isPending: false,
    isError: false,
    error: null,
    result: null,
    queue: vi.fn(),
    queueAndSubmit,
    submit: vi.fn(),
    clear: vi.fn(),
    removeLine: vi.fn(),
  } satisfies CaptureBatchState;
}

beforeEach(() => vi.restoreAllMocks());

describe('MP-1 / MP-5 · CTA de compra del binder', () => {
  it('pinta el precio final que manda el servidor, sin recalcular (MX$116.00 se queda MX$116.00)', () => {
    renderWithProviders(<CellDrawer mode="user_vault_self" cell={cell({ inventoryItemId: 'i1', salePriceCents: 11_600 })} onClose={() => {}} />, 'es');
    expect(screen.getByRole('button', { name: /MX\$116\.00/ })).toBeInTheDocument();
  });
  it.each([null, 0])('precio %s ⇒ «—», sin botón y sin MX$0', (price) => {
    renderWithProviders(<CellDrawer mode="user_vault_self" cell={cell({ inventoryItemId: 'i1', salePriceCents: price })} onClose={() => {}} />, 'es');
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Agregar al carrito/ })).toBeNull();
    expect(screen.queryByText(/MX\$0\.00/)).toBeNull();
  });
});

describe('CB-1 · alta «compra» desde el cajón del master set', () => {
  async function openCompra(batch: ReturnType<typeof batchStub>) {
    renderWithProviders(<CellDrawer mode="platform" cell={cell(null)} onClose={() => {}} batch={batch} />, 'es');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Tipo de adquisición'), { target: { value: 'compra' } });
    return dialog;
  }

  it('sin costo y sin «regalo» el alta queda bloqueada', async () => {
    const batch = batchStub();
    const dialog = await openCompra(batch);
    expect(within(dialog).getByRole('button', { name: 'Dar de alta al inventario' })).toBeDisabled();
  });

  it('con importe: viaja `acquisitionCostCents` en centavos enteros', async () => {
    const batch = batchStub();
    const dialog = await openCompra(batch);
    fireEvent.change(within(dialog).getByLabelText('Lo que pagamos por pieza (MXN, con IVA)'), { target: { value: '87.50' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dar de alta al inventario' }));
    const line = batch.queueAndSubmit.mock.calls[0][0];
    expect(line.acquisitionType).toBe('compra');
    expect(line.acquisitionCostCents).toBe(8_750);
  });

  it('«0» tecleado no basta; «regalo» manda 0 explícito', async () => {
    const batch = batchStub();
    const dialog = await openCompra(batch);
    fireEvent.change(within(dialog).getByLabelText('Lo que pagamos por pieza (MXN, con IVA)'), { target: { value: '0' } });
    expect(within(dialog).getByRole('button', { name: 'Dar de alta al inventario' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /regalo o promo/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dar de alta al inventario' }));
    const line = batch.queueAndSubmit.mock.calls[0][0];
    expect(line.acquisitionCostCents).toBe(0);
  });
});
