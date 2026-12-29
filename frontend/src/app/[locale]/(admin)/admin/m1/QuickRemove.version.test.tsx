/** §BALL-ASC · baja rápida por versión (`versionKey`): selector sin preselección, cantidad topada y 422 `VERSION_CHOICE_REQUIRED`. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { QuickRemoveSection } from './QuickRemove';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type { BulkRemoveInventoryResponse, InventoryItemDTO, VersionDTO } from '@/types/contract';
import { mockBulkRemove, mockInventory } from '@/lib/mock/fixtures';

beforeEach(() => vi.restoreAllMocks());

const PB = { code: 'poke_ball', label: 'Poke Ball Pattern' };
const EN: VersionDTO = { key: 'en.poke_ball', language: 'en', stamp: null, pattern: PB };
const ES: VersionDTO = { key: 'es.poke_ball', language: 'es', stamp: null, pattern: PB };
const target = { cardId: 'asc-1', productType: 'raw' as const, finish: 'reverse_holo' as const };
const piece = (version: VersionDTO): Pick<InventoryItemDTO, 'version' | 'pattern'> => ({ version, pattern: version.pattern });
const ok = { idempotentReplay: false, removed: 1, requested: 1, reason: 'perdida', toStatus: 'lost', inventoryItemIds: ['a'], folios: ['INV-1'], adjustmentIds: ['b'] } as BulkRemoveInventoryResponse;

function render(pieces: ReturnType<typeof piece>[]) {
  renderWithProviders(<QuickRemoveSection target={target} removableCount={pieces.length} pieces={pieces} />, 'es');
  fireEvent.change(screen.getByLabelText('Nota de la baja'), { target: { value: 'vendida en mostrador' } });
}
const cta = () => screen.getByRole('button', { name: /^Dar de baja/ });
const confirm = () => {
  fireEvent.click(cta());
  fireEvent.click(screen.getByRole('button', { name: /^Confirmar baja/ }));
};
const plus = () => screen.getByRole('button', { name: 'Sumar uno' });

describe('§BALL-ASC · baja rápida por versión', () => {
  it('una sola versión: sin selector y aun así viaja `versionKey`', async () => {
    const spy = vi.spyOn(api, 'bulkRemoveInventory').mockResolvedValue(ok);
    render([piece(EN)]);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    confirm();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][0].versionKey).toBe('en.poke_ball');
  });

  it('varias: sin preselección, botón apagado, tope por versión y se manda la elegida', async () => {
    const spy = vi.spyOn(api, 'bulkRemoveInventory').mockResolvedValue(ok);
    render([piece(EN), piece(EN), piece(ES)]);
    expect(screen.getByRole('radiogroup', { name: '¿Cuál das de baja?' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    expect(cta()).toBeDisabled();
    expect(plus()).toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: 'Inglés · Poké Ball (2)' }));
    fireEvent.click(plus());
    expect(plus()).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Español · Poké Ball (1)' }));
    expect((screen.getByLabelText('Cantidad a dar de baja') as HTMLInputElement).value).toBe('1');
    expect(plus()).toBeDisabled();
    confirm();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][0]).toMatchObject({ versionKey: 'es.poke_ball', quantity: 1 });
  });

  it('cambiar de versión genera otra batchKey; reintentar lo mismo la conserva', async () => {
    const spy = vi.spyOn(api, 'bulkRemoveInventory').mockRejectedValue(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    render([piece(EN), piece(ES)]);
    fireEvent.click(screen.getByRole('radio', { name: 'Inglés · Poké Ball (1)' }));
    confirm();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /^Confirmar baja/ }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('radio', { name: 'Español · Poké Ball (1)' }));
    confirm();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(3));
    const keys = spy.mock.calls.map((c) => c[0].batchKey);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('422 VERSION_CHOICE_REQUIRED: pinta las versiones del servidor y pide elegir', async () => {
    const spy = vi.spyOn(api, 'bulkRemoveInventory').mockRejectedValueOnce(
      new ApiClientError(422, {
        code: 'VERSION_CHOICE_REQUIRED',
        message: 'choose',
        details: { versions: [{ version: EN, available: 1 }, { version: ES, available: 4 }] },
      }),
    );
    render([piece(EN)]);
    confirm();
    expect((await screen.findByRole('alert')).textContent).toContain('Hay varias versiones de esta carta');
    expect(screen.getByRole('radio', { name: 'Español · Poké Ball (4)' })).toBeInTheDocument();
    expect(cta()).toBeDisabled();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('simulador: sin versionKey y con dos versiones no baja nada; con ella solo baja esa', () => {
    const template = mockInventory.find((i) => i.ownerType === 'platform' && i.productType === 'raw')!;
    const mk = (id: string, version: VersionDTO): InventoryItemDTO => ({ ...template, id, folio: id, status: 'in_stock', finish: 'reverse_holo', version });
    const card = template.card.id;
    const added = [mk('asc-en', EN), mk('asc-es', ES)];
    for (const i of added) i.card = { ...template.card };
    mockInventory.unshift(...added);
    const req = { cardId: card, finish: 'reverse_holo' as const, quantity: 1, reason: 'perdida' as const, note: 'n' };
    expect(() => mockBulkRemove(req)).toThrow(expect.objectContaining({ code: 'VERSION_CHOICE_REQUIRED' }));
    expect(added.map((i) => i.status)).toEqual(['in_stock', 'in_stock']);
    expect(mockBulkRemove({ ...req, versionKey: 'es.poke_ball' }).folios).toEqual(['asc-es']);
    expect(added.map((i) => i.status)).toEqual(['in_stock', 'lost']);
    mockInventory.splice(0, 2);
  });

  it('BASC-Q1: 105 EN + 1 ES con 100 cargadas: no asume versión; el selector sale del 422 y la española se puede elegir', async () => {
    const spy = vi.spyOn(api, 'bulkRemoveInventory')
      .mockRejectedValueOnce(
        new ApiClientError(422, {
          code: 'VERSION_CHOICE_REQUIRED',
          message: 'choose',
          details: { versions: [{ version: EN, available: 105 }, { version: ES, available: 1 }] },
        }),
      )
      .mockResolvedValue(ok);
    const loaded = Array.from({ length: 100 }, () => piece(EN));
    renderWithProviders(<QuickRemoveSection target={target} removableCount={100} pieces={loaded} incompleteTotal={106} />, 'es');
    fireEvent.change(screen.getByLabelText('Nota de la baja'), { target: { value: 'vendida' } });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByText(/100 disponible/)).toBeNull();
    confirm();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0]).not.toHaveProperty('versionKey');
    fireEvent.click(await screen.findByRole('radio', { name: 'Español · Poké Ball (1)' }));
    expect(screen.getByRole('radio', { name: 'Inglés · Poké Ball (105)' })).toBeInTheDocument();
    confirm();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][0]).toMatchObject({ versionKey: 'es.poke_ball', quantity: 1 });
    expect(spy.mock.calls[1][0].batchKey).not.toBe(spy.mock.calls[0][0].batchKey);
  });

});
