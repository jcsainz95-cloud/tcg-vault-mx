import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { MissingCostTab } from './MissingCostTab';
import { AddGradedModal } from './AddGradedModal';
import { QuickAddSection } from './QuickAdd';
import * as api from '@/lib/api';
import * as costApi from '@/lib/api/inventory-cost';
import { ApiClientError } from '@/lib/api-client';
import { useErrorMessage } from '@/components/ui/QueryState';

/**
 * §PISO-COSTO F0b (front) — CB-1 (alta compra pide costo; 0 solo explícito), CB-3/CB-4 (pestaña «Piezas sin costo»:
 * lista, captura con `idempotencyKey` estable, solo super_admin) y el copy del 422 `ACQUISITION_COST_REQUIRED`.
 */
const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({
    role: roleState.role,
    setRole: () => {},
    isSuperAdmin: roleState.role === 'super_admin',
    canSwitchRole: false,
  }),
}));

const ITEM: costApi.MissingCostItemDTO = {
  itemId: 'it-1',
  card: { id: 'c1', name: 'Charizard', setName: 'Base Set', imageUrl: null },
  finish: 'normal',
  language: 'en',
  condition: 'NM',
  acquiredAt: '2026-03-01T12:00:00.000Z',
  source: 'compra',
  currentCostCents: null,
};

beforeEach(() => {
  vi.restoreAllMocks();
  roleState.role = 'super_admin';
});

describe('CB-3/CB-4 · pestaña «Piezas sin costo»', () => {
  it('lista las piezas con su total y captura el costo con idempotencyKey; la misma key en el reintento', async () => {
    vi.spyOn(costApi, 'getMissingCost').mockResolvedValue({ items: [ITEM], total: 1 });
    const patch = vi
      .spyOn(costApi, 'setItemCost')
      .mockRejectedValueOnce(new ApiClientError(503, { code: 'INTERNAL', message: 'x' }))
      .mockResolvedValue({ itemId: 'it-1', costCents: 8_750, netCostCents: 7_543, previous: null });
    renderWithProviders(<MissingCostTab />, 'es');

    const row = await screen.findByTestId('missing-cost-row-it-1');
    expect(screen.getByTestId('missing-cost-total')).toHaveTextContent('1 pieza sin costo');
    const save = within(row).getByRole('button', { name: 'Guardar costo' });
    expect(save).toBeDisabled();
    fireEvent.change(within(row).getByLabelText('Costo por pieza (MXN, con IVA)'), { target: { value: '87.50' } });
    fireEvent.click(save);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(row).getByRole('button', { name: 'Guardar costo' })).toBeEnabled());
    fireEvent.click(within(row).getByRole('button', { name: 'Guardar costo' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    const [id1, body1] = patch.mock.calls[0];
    const [, body2] = patch.mock.calls[1];
    expect(id1).toBe('it-1');
    expect(body1.costCents).toBe(8_750);
    expect(body1.explicitZero).toBeUndefined();
    expect(body2.idempotencyKey).toBe(body1.idempotencyKey);
    expect(await screen.findByText('Costo guardado: Charizard.')).toBeInTheDocument();
  });

  it('«regalo» manda costCents 0 con explicitZero', async () => {
    vi.spyOn(costApi, 'getMissingCost').mockResolvedValue({ items: [ITEM], total: 1 });
    const patch = vi.spyOn(costApi, 'setItemCost').mockResolvedValue({ itemId: 'it-1', costCents: 0, netCostCents: 0, previous: null });
    renderWithProviders(<MissingCostTab />, 'es');
    const row = await screen.findByTestId('missing-cost-row-it-1');
    fireEvent.click(within(row).getByRole('checkbox', { name: /regalo o promo/ }));
    fireEvent.click(within(row).getByRole('button', { name: 'Guardar costo' }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][1]).toMatchObject({ costCents: 0, explicitZero: true });
  });

  it('vacío: «No hay piezas sin costo»', async () => {
    vi.spyOn(costApi, 'getMissingCost').mockResolvedValue({ items: [], total: 0 });
    renderWithProviders(<MissingCostTab />, 'es');
    expect(await screen.findByTestId('missing-cost-empty')).toBeInTheDocument();
  });

  it('un operador no pide la lista (el endpoint es solo del dueño)', () => {
    roleState.role = 'vault_operator';
    const spy = vi.spyOn(costApi, 'getMissingCost');
    renderWithProviders(<MissingCostTab />, 'es');
    expect(screen.getByText('Solo el dueño puede capturar costos.')).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('en inglés el texto también existe', async () => {
    vi.spyOn(costApi, 'getMissingCost').mockResolvedValue({ items: [ITEM], total: 2 });
    renderWithProviders(<MissingCostTab />, 'en');
    expect(await screen.findByTestId('missing-cost-total')).toHaveTextContent('2 pieces without cost');
    expect(screen.getByRole('button', { name: 'Save cost' })).toBeInTheDocument();
  });
});

describe('CB-1 · alta gradeada con costo obligatorio', () => {
  async function fill(price: string | null, gift = false) {
    renderWithProviders(<AddGradedModal open onClose={() => {}} card={{ id: 'c1', name: 'Charizard' }} />, 'es');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Número de certificado'), { target: { value: '12345678' } });
    if (price != null) fireEvent.change(within(dialog).getByLabelText('Costo TOTAL de la factura, IVA incluido (MXN)'), { target: { value: price } });
    if (gift) fireEvent.click(within(dialog).getByRole('checkbox', { name: /regalo o promo/ }));
    return within(dialog).getByRole('button', { name: 'Dar de alta al inventario' });
  }

  it('sin costo ni «regalo» no se puede dar de alta', async () => {
    expect(await fill(null)).toBeDisabled();
  });
  it('con importe viaja en centavos; con «regalo» viaja 0', async () => {
    const spy = vi.spyOn(api, 'createInventoryItem').mockResolvedValue({ folio: 'INV-1', status: 'in_stock' } as never);
    fireEvent.click(await fill('1500.25'));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].acquisitionCostCents).toBe(150_025);
  });
  it('«regalo» ⇒ acquisitionCostCents 0', async () => {
    const spy = vi.spyOn(api, 'createInventoryItem').mockResolvedValue({ folio: 'INV-1', status: 'in_stock' } as never);
    fireEvent.click(await fill(null, true));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].acquisitionCostCents).toBe(0);
  });
});

describe('CB-1 · alta rápida: «regalo» y 422', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getCardVersions').mockResolvedValue({
      combos: [{ finish: 'reverse_holo', finishLabel: 'reverse_holo', language: 'en', stamp: null, previewPriceCents: 1000, baseReferenceMxnCents: 1000, appliedMarketPct: null, buySuggestedCents: null, unavailableReason: null }],
      candidates: [],
    });
  });
  const target = { cardId: 'c1', productType: 'raw' as const, finish: 'reverse_holo' as const };

  it('«regalo» habilita el alta con costo 0', async () => {
    const spy = vi.spyOn(api, 'batchCreateItems').mockResolvedValue({
      batchKey: 'k', idempotentReplay: false, summary: { requested: 1, createdItems: 1, failedLines: 0 },
      results: [{ index: 0, ok: true, folios: ['INV-1'], inventoryItemIds: ['i1'] }],
    });
    renderWithProviders(<QuickAddSection target={target} buyEffectiveCents={null} buySource={null} marketRefCents={null} />, 'es');
    const cta = screen.getByRole('button', { name: 'Dar de alta al inventario' });
    await waitFor(() => expect(cta).toBeDisabled());
    fireEvent.click(screen.getByRole('checkbox', { name: /regalo o promo/ }));
    await waitFor(() => expect(cta).toBeEnabled());
    fireEvent.click(cta);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].items[0]).toMatchObject({ acquisitionType: 'compra', acquisitionCostCents: 0 });
  });

  it('422 ACQUISITION_COST_REQUIRED por línea se explica en español claro', async () => {
    vi.spyOn(api, 'batchCreateItems').mockResolvedValue({
      batchKey: 'k', idempotentReplay: false, summary: { requested: 1, createdItems: 0, failedLines: 1 },
      results: [{ index: 0, ok: false, error: { code: 'ACQUISITION_COST_REQUIRED', message: 'cost required' } }],
    });
    renderWithProviders(<QuickAddSection target={target} buyEffectiveCents={5000} buySource="market" marketRefCents={5000} />, 'es');
    const cta = screen.getByRole('button', { name: 'Dar de alta al inventario' });
    await waitFor(() => expect(cta).toBeEnabled());
    fireEvent.click(cta);
    expect(await screen.findByText(/Falta el costo de la pieza/)).toBeInTheDocument();
  });
});

describe('CB-2 (front) · 422 BUYLIST_COST_MISSING al convertir una línea de compra sin precio', () => {
  function Probe({ code }: { code: string }) {
    const msg = useErrorMessage('operator');
    return <p>{msg(new ApiClientError(422, { code, message: 'raw english' }))}</p>;
  }
  it.each([
    ['es', /no tiene un precio acordado/],
    ['en', /has no agreed price/],
  ] as const)('%s: texto claro, no el inglés del servidor', (locale, re) => {
    renderWithProviders(<Probe code="BUYLIST_COST_MISSING" />, locale);
    expect(screen.getByText(re)).toBeInTheDocument();
  });
  it('ACQUISITION_COST_REQUIRED también', () => {
    renderWithProviders(<Probe code="ACQUISITION_COST_REQUIRED" />, 'es');
    expect(screen.getByText(/Falta el costo de la pieza/)).toBeInTheDocument();
  });
});
