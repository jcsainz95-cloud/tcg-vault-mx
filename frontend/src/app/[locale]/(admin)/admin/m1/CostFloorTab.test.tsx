import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { CostFloorTab } from './CostFloorTab';
import * as cf from '@/lib/api/cost-floor';
import { ApiClientError } from '@/lib/api-client';

/** §PISO-COSTO F3 (front) — PC-14 (solo dueño), PC-20 (el modal usa `simulate`), PC-7 (confirmLoss), PC-11 (llave), PC-13 (modo prueba dicho). */
const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));

const SKU: cf.CostFloorSkuDTO = {
  kind: 'sku',
  id: 'c1|raw|normal|en|',
  skuKey: 'c1|raw|normal|en|',
  card: { id: 'c1', name: 'Charizard', setName: null, imageUrl: null },
  finish: 'normal',
  language: 'en',
  piecesCount: 3,
  avgCostNetCents: 10_000,
  minCostCents: 8_000,
  maxCostCents: 12_000,
  zeroCostPieces: 1,
  marketPriceCents: 9_000,
  marketNetCents: 7_000,
  estLossPerPieceCents: 3_000,
  estLossTotalCents: 9_000,
  breakevenCents: 13_000,
  suggestedPriceCents: 13_900,
  status: 'blocked',
  blockedSince: '2026-11-29T10:00:00.000Z',
  suspect: false,
};
const list = (mode: cf.CostFloorMode, items: cf.CostFloorItemDTO[] = [SKU]): cf.CostFloorListDTO => ({
  items,
  totals: { blocked: items.length, released: 0, estLossTotalCents: 9_000 },
  mode,
  page: 1,
  pageSize: 50,
  total: items.length,
});
const sim = (priceCents: number, marginCents: number, marginBps: number): cf.CostFloorSimulationDTO => ({
  avgCostNetCents: 10_000, piecesCount: 3, marketPriceCents: 9_000, breakevenCents: 13_000, suggestedPriceCents: 13_900, suggestMarginBps: 1000,
  at: { priceCents, netCents: 10_000 + marginCents, marginCents, marginBps, positive: marginCents >= 0 },
});
const simulate = (skuKey: string, p: number) =>
  Promise.resolve(p === 13_900 ? sim(p, 1_055, 1055) : p === 8_000 ? sim(p, -3_500, -3500) : sim(p, 500, 500));

beforeEach(() => {
  vi.restoreAllMocks();
  roleState.role = 'super_admin';
});

describe('PISO-COSTO F3 · pestaña «Frenadas por costo»', () => {
  it('PC-13: en modo prueba lo dice claro y lista el SKU con costo, mercado y pérdida del servidor', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('shadow'));
    renderWithProviders(<CostFloorTab />, 'es');
    expect(await screen.findByText('Modo prueba')).toBeInTheDocument();
    expect(screen.getByTestId('cost-floor-mode')).toHaveTextContent(/NO se oculta ninguna pieza ni cambia ningún precio/);
    const row = await screen.findByTestId(`cost-floor-row-${SKU.skuKey}`);
    expect(row).toHaveTextContent('MX$100.00');
    expect(row).toHaveTextContent('MX$80.00 – MX$120.00');
    expect(row).toHaveTextContent('Frenada');
    expect(screen.getByTestId('cost-floor-totals')).toHaveTextContent('1 producto frenado');
  });

  it('PC-14: un operador no pide nada', () => {
    roleState.role = 'vault_operator';
    const spy = vi.spyOn(cf, 'getCostFloorSkus');
    renderWithProviders(<CostFloorTab />, 'es');
    expect(screen.getByText(/Solo el dueño/)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('PC-20/PC-21: el modal precarga el sugerido y pinta margen $ y % que devuelve simulate (sin cálculo local)', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on'));
    const spy = vi.spyOn(cf, 'simulateCostFloor').mockImplementation(simulate);
    renderWithProviders(<CostFloorTab />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar con precio…' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByLabelText('Precio de venta (MXN, con IVA)')).toHaveValue('139');
    const s = await within(dlg).findByTestId('cost-floor-margin-suggested');
    expect(s).toHaveTextContent('Margen MX$10.55 (10.6 %)');
    expect(spy).toHaveBeenCalledWith(SKU.skuKey, 13_900);
    expect(await within(dlg).findByTestId('cost-floor-margin-typed')).toHaveAttribute('data-positive', 'true');
    expect(within(dlg).queryByTestId('cost-floor-loss')).toBeNull();
  });

  it('PC-7/PC-11: bajo costo pide confirmar (rojo); manda confirmLoss y la llave cambia al cambiar el precio', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on'));
    vi.spyOn(cf, 'simulateCostFloor').mockImplementation(simulate);
    const rel = vi
      .spyOn(cf, 'releaseCostFloorSku')
      .mockRejectedValueOnce(new ApiClientError(503, { code: 'INTERNAL', message: 'x' }))
      .mockResolvedValue({ status: 'released', minPriceCents: 8_000, belowCost: true, estLossPerPieceCents: 3_500, marginCents: -3_500, marginBps: -3500 });
    renderWithProviders(<CostFloorTab />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar con precio…' }));
    const dlg = await screen.findByRole('dialog');
    const input = within(dlg).getByLabelText('Precio de venta (MXN, con IVA)');
    fireEvent.change(input, { target: { value: '80' } });
    const typed = await within(dlg).findByTestId('cost-floor-margin-typed');
    await waitFor(() => expect(typed).toHaveAttribute('data-positive', 'false'));
    const confirm = within(dlg).getByRole('button', { name: 'Liberar con este precio' });
    expect(confirm).toBeDisabled();
    fireEvent.click(within(dlg).getByRole('checkbox', { name: /vendo con pérdida/ }));
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(rel).toHaveBeenCalledTimes(1));
    expect(rel.mock.calls[0][1]).toMatchObject({ priceCents: 8_000, confirmLoss: true });
    await waitFor(() => expect(within(dlg).getByRole('button', { name: 'Liberar con este precio' })).toBeEnabled());
    // reintento idéntico ⇒ misma llave
    fireEvent.click(within(dlg).getByRole('button', { name: 'Liberar con este precio' }));
    await waitFor(() => expect(rel).toHaveBeenCalledTimes(2));
    expect(rel.mock.calls[1][1].idempotencyKey).toBe(rel.mock.calls[0][1].idempotencyKey);
    expect(await screen.findByText('Liberada: Charizard.')).toBeInTheDocument();
  });

  it('SKU liberado: muestra el mínimo y permite quitarlo con confirmación', async () => {
    const released = { ...SKU, status: 'released' as const, minPriceCents: 13_900, belowCost: true, expiresInDays: 12 };
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on', [released]));
    const revoke = vi.spyOn(cf, 'revokeCostFloorSku').mockResolvedValue({});
    renderWithProviders(<CostFloorTab />, 'es');
    const row = await screen.findByTestId(`cost-floor-row-${SKU.skuKey}`);
    expect(row).toHaveTextContent('MX$139.00');
    expect(row).toHaveTextContent('El mínimo vence en 12 días');
    fireEvent.click(within(row).getByRole('button', { name: 'Quitar el mínimo' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Sí, quitar' }));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith(SKU.skuKey));
  });

  it('PC-28: más de 50 SKU ⇒ anterior/siguiente y «Página 1 de 3 · 120 productos»; pide la página 2', async () => {
    const spy = vi.spyOn(cf, 'getCostFloorSkus').mockImplementation(async (_s, page = 1) => ({
      ...list('shadow'),
      page,
      total: 120,
    }));
    renderWithProviders(<CostFloorTab />, 'es');
    const pager = await screen.findByTestId('cost-floor-pager');
    expect(pager).toHaveTextContent('Página 1 de 3 · 120 productos');
    expect(within(pager).getByRole('button', { name: 'Anterior' })).toBeDisabled();
    fireEvent.click(within(pager).getByRole('button', { name: 'Siguiente' }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('all', 2, 'all'));
    expect(await screen.findByText(/Página 2 de 3/)).toBeInTheDocument();
  });

  it('PC-28: precio con centavos no se envía (campo en pesos enteros) y el 422 del servidor se muestra', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on'));
    vi.spyOn(cf, 'simulateCostFloor').mockImplementation(simulate);
    const rel = vi
      .spyOn(cf, 'releaseCostFloorSku')
      .mockRejectedValue(new ApiClientError(422, { code: 'COST_FLOOR_PRICE_INVALID', message: 'x' }));
    renderWithProviders(<CostFloorTab />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar con precio…' }));
    const dlg = await screen.findByRole('dialog');
    const input = within(dlg).getByLabelText('Precio de venta (MXN, con IVA)');
    fireEvent.change(input, { target: { value: '139.50' } });
    expect(within(dlg).getByText('Escribe pesos enteros, sin centavos.')).toBeInTheDocument();
    expect(within(dlg).getByRole('button', { name: 'Liberar con este precio' })).toBeDisabled();
    fireEvent.change(input, { target: { value: '139' } });
    await within(dlg).findByTestId('cost-floor-margin-typed');
    fireEvent.click(within(dlg).getByRole('button', { name: 'Liberar con este precio' }));
    await waitFor(() => expect(rel.mock.calls[0][1].priceCents).toBe(13_900));
    expect(await within(dlg).findByText(/Escribe pesos enteros \(sin centavos\)/)).toBeInTheDocument();
  });

  it('PC-30: «Informativo» plegado solo con descuentos bajo costo, sin botones', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue({
      ...list('shadow'),
      totals: { blocked: 1, released: 0, estLossTotalCents: 9_000, discountBelowCostCount: 3 },
      discountBelowCost: [
        { orderId: 'o1', code: 'HUNT10', skuKey: SKU.skuKey, cardName: 'Mew', paidCents: 9_000, netCents: 7_000, costCents: 10_000, lossCents: 3_000, at: '2026-11-29T10:00:00.000Z' },
      ],
    });
    renderWithProviders(<CostFloorTab />, 'es');
    const info = await screen.findByTestId('cost-floor-info');
    expect(info).not.toHaveAttribute('open');
    expect(info).toHaveTextContent('Informativo (3)');
    expect(within(info).queryByTestId('cost-floor-info-owner')).toBeNull();
    expect(info).toHaveTextContent('código HUNT10');
    expect(info).toHaveTextContent('y 2 más');
    expect(within(info).queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('cost-floor-owner')).toBeNull();
  });

  const PIECE: cf.CostFloorPieceDTO = {
    kind: 'piece', id: 'p3', skuKey: 'c9|raw|normal|en|', card: { id: 'c9', name: 'Eevee', setName: null, imageUrl: null }, finish: 'normal', language: 'en',
    avgCostNetCents: 10_000, marketPriceCents: 9_000, marketNetCents: 7_000, estLossPerPieceCents: 6_000, estLossTotalCents: 6_000, status: 'blocked',
    source: 'piece', ownPriceCents: 6_000, netCents: 4_000,
  };
  const mixed = (piece: cf.CostFloorPieceDTO, mode: cf.CostFloorMode = 'on'): cf.CostFloorListDTO => ({
    ...list(mode, [SKU, piece]),
    totals: { blocked: 1, released: 0, blockedPieces: piece.status === 'blocked' ? 1 : 0, releasedPieces: piece.status === 'released' ? 1 : 0, estLossTotalCents: 9_000 },
  });

  it('lista única: SKU y pieza mezclados, la pieza con chip «Precio tuyo», su precio y fuente; filtro de tipo pide kind', async () => {
    const spy = vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(mixed(PIECE, 'shadow'));
    renderWithProviders(<CostFloorTab />, 'es');
    const row = await screen.findByTestId('cost-floor-row-p3');
    expect(row).toHaveAttribute('data-kind', 'piece');
    expect(row).toHaveTextContent('Precio tuyo');
    expect(row).toHaveTextContent('MX$60.00 (precio de la pieza)');
    expect(screen.getByTestId(`cost-floor-row-${SKU.id}`)).toHaveAttribute('data-kind', 'sku');
    expect(screen.getByTestId('cost-floor-mode')).toHaveTextContent(/NO se oculta ninguna pieza/);
    expect(screen.getByTestId('cost-floor-totals')).toHaveTextContent('1 pieza con tu precio frenada');
    fireEvent.click(screen.getByRole('button', { name: 'Piezas con tu precio' }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('all', 1, 'piece'));
  });

  it('PC-26b: «Liberar con precio…» de una pieza usa el mismo modal: sugerido vía simulate?pieceId, manda priceCents y confirmLoss', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on', [PIECE]));
    const simSpy = vi.spyOn(cf, 'simulateCostFloor').mockImplementation(async (_k, p) => ({ ...sim(p, p === 13_900 ? 1_055 : -3_500, p === 13_900 ? 1055 : -3500), suggestedPriceCents: 13_900, breakevenCents: 13_000 }));
    const rel = vi.spyOn(cf, 'releaseCostFloorPiece').mockResolvedValue({ status: 'released', minPriceCents: 8_000, belowCost: true, estLossPerPieceCents: 3_500, marginCents: -3_500, marginBps: -3500 });
    renderWithProviders(<CostFloorTab />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar con precio…' }));
    const dlg = await screen.findByRole('dialog');
    expect(simSpy.mock.calls[0][2]).toBe('p3');
    const input = within(dlg).getByLabelText('Precio de venta (MXN, con IVA)');
    await waitFor(() => expect(input).toHaveValue('139'));
    expect(dlg.textContent).not.toMatch(/a mi precio/);
    fireEvent.change(input, { target: { value: '80' } });
    await waitFor(() => expect(within(dlg).getByTestId('cost-floor-margin-typed')).toHaveAttribute('data-positive', 'false'));
    const confirm = within(dlg).getByRole('button', { name: 'Liberar con este precio' });
    expect(confirm).toBeDisabled();
    fireEvent.click(within(dlg).getByRole('checkbox', { name: /vendo con pérdida/ }));
    fireEvent.click(confirm);
    await waitFor(() => expect(rel).toHaveBeenCalledTimes(1));
    expect(rel.mock.calls[0][0]).toBe('p3');
    expect(rel.mock.calls[0][1]).toMatchObject({ priceCents: 8_000, confirmLoss: true });
    expect(await screen.findByText('Liberada: Eevee.')).toBeInTheDocument();
  });

  it('PC-26c: si la pieza sigue el mínimo de su SKU (minSource=sku), el modal solo lo muestra y NO envía priceCents', async () => {
    const p: cf.CostFloorPieceDTO = { ...PIECE, minPriceCents: 9_000, minSource: 'sku', belowCost: false };
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on', [p]));
    const simSpy = vi.spyOn(cf, 'simulateCostFloor');
    const rel = vi.spyOn(cf, 'releaseCostFloorPiece').mockResolvedValue({ status: 'released', minPriceCents: 9_000, belowCost: false, estLossPerPieceCents: 0, marginCents: 1, marginBps: 1 });
    renderWithProviders(<CostFloorTab />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar con precio…' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByTestId('cost-floor-owner-fixed-min')).toHaveTextContent('MX$90.00');
    expect(within(dlg).queryByLabelText('Precio de venta (MXN, con IVA)')).toBeNull();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Liberar al mínimo' }));
    await waitFor(() => expect(rel).toHaveBeenCalledTimes(1));
    expect(rel.mock.calls[0][1]).not.toHaveProperty('priceCents');
    expect(simSpy).not.toHaveBeenCalled();
  });

  it('quitar liberación va a pieces/ o skus/ según kind; el revoke del SKU avisa que quita la de sus piezas', async () => {
    const piece: cf.CostFloorPieceDTO = { ...PIECE, status: 'released', minSource: 'own', minPriceCents: 9_000 };
    const sku: cf.CostFloorSkuDTO = { ...SKU, status: 'released', minPriceCents: 9_000 };
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on', [sku, piece]));
    const rp = vi.spyOn(cf, 'revokeCostFloorPiece').mockResolvedValue({ status: 'held' });
    const rs = vi.spyOn(cf, 'revokeCostFloorSku').mockResolvedValue({ status: 'blocked' });
    renderWithProviders(<CostFloorTab />, 'es');
    const prow = await screen.findByTestId('cost-floor-row-p3');
    fireEvent.click(within(prow).getByRole('button', { name: 'Quitar liberación' }));
    fireEvent.click(within(prow).getByRole('button', { name: 'Sí, quitar' }));
    await waitFor(() => expect(rp).toHaveBeenCalledWith('p3'));
    const srow = screen.getByTestId(`cost-floor-row-${SKU.id}`);
    fireEvent.click(within(srow).getByRole('button', { name: 'Quitar el mínimo' }));
    expect(srow).toHaveTextContent(/también quita la liberación de sus piezas con «Precio tuyo»/i);
    fireEvent.click(within(srow).getByRole('button', { name: 'Sí, quitar' }));
    await waitFor(() => expect(rs).toHaveBeenCalledWith(SKU.skuKey));
  });

  it('PC-28: simulate sobre SKU sin fila (409) dice claro que ya no está frenado', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on'));
    vi.spyOn(cf, 'simulateCostFloor').mockRejectedValue(new ApiClientError(409, { code: 'COST_FLOOR_NOT_BLOCKED', message: 'x' }));
    renderWithProviders(<CostFloorTab />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar con precio…' }));
    const dlg = await screen.findByRole('dialog');
    expect(await within(dlg).findAllByText(/ya no está frenado ni liberado por costo/)).not.toHaveLength(0);
  });

  it('PC-33: en modo prueba (shadow) no hay «Liberar» ni «Revocar» (SKU y pieza) y la lista solo informa', async () => {
    const piece: cf.CostFloorPieceDTO = { ...PIECE, status: 'released', minSource: 'own', minPriceCents: 9_000 };
    const sku: cf.CostFloorSkuDTO = { ...SKU, status: 'released', minPriceCents: 9_000 };
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('shadow', [SKU, piece, sku, { ...PIECE, id: 'p4' }]));
    renderWithProviders(<CostFloorTab />, 'es');
    await screen.findByTestId('cost-floor-row-p3');
    expect(screen.queryByRole('button', { name: /Liberar|Quitar|Editar/ })).toBeNull();
    expect(screen.getByTestId('cost-floor-mode')).toHaveTextContent(/Solo informa/);
  });

  it('PC-33: 409 COST_FLOOR_NOT_BLOCKED con reason=shadow se explica claro (sin «ya no está frenado»)', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on'));
    vi.spyOn(cf, 'simulateCostFloor').mockRejectedValue(new ApiClientError(409, { code: 'COST_FLOOR_NOT_BLOCKED', message: 'x', details: { reason: 'shadow' } }));
    renderWithProviders(<CostFloorTab />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar con precio…' }));
    const dlg = await screen.findByRole('dialog');
    expect((await within(dlg).findAllByText(/El modo prueba solo informa/)).length).toBeGreaterThan(0);
    expect(dlg.textContent).not.toMatch(/ya no está frenado/);
  });

  it('PC-32 (B4): pieza held con SKU liberado (skuStatus=released, minSource=sku) ⇒ solo muestra el mínimo; 0 simulate, sin priceCents', async () => {
    const p: cf.CostFloorPieceDTO = { ...PIECE, skuStatus: 'released', minPriceCents: 9_500, minSource: 'sku' };
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on', [p]));
    const simSpy = vi.spyOn(cf, 'simulateCostFloor');
    const rel = vi.spyOn(cf, 'releaseCostFloorPiece').mockResolvedValue({ status: 'released', minPriceCents: 9_500, belowCost: false, estLossPerPieceCents: 0, marginCents: 1, marginBps: 1 });
    renderWithProviders(<CostFloorTab />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar con precio…' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByTestId('cost-floor-owner-fixed-min')).toHaveTextContent('MX$95.00');
    fireEvent.click(within(dlg).getByRole('button', { name: 'Liberar al mínimo' }));
    await waitFor(() => expect(rel).toHaveBeenCalledTimes(1));
    expect(rel.mock.calls[0][1]).not.toHaveProperty('priceCents');
    expect(simSpy).not.toHaveBeenCalled();
  });

  it('M1: «Al sugerido» de la pieza se simula con el sugerido del servidor, no con su precio a mano', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on', [PIECE]));
    const simSpy = vi.spyOn(cf, 'simulateCostFloor').mockImplementation(async (_k, p) => ({ ...sim(p, 1_055, 1055), suggestedPriceCents: 13_900 }));
    renderWithProviders(<CostFloorTab />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar con precio…' }));
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByTestId('cost-floor-margin-suggested');
    expect(simSpy.mock.calls.map((c) => c[1])).toContain(13_900);
    expect(simSpy.mock.calls.map((c) => c[1])).not.toContain(PIECE.ownPriceCents);
  });

  it('M4: sin mercado (null) pinta «—», nunca 0; M5: descuento con código null y misma orden/sku no repite key', async () => {
    const noMkt: cf.CostFloorSkuDTO = { ...SKU, marketPriceCents: null, marketNetCents: null, estLossPerPieceCents: null, estLossTotalCents: null };
    const d = { orderId: 'o1', code: null, skuKey: 's', cardName: 'X', paidCents: 100, netCents: 90, costCents: 120, lossCents: 30 };
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue({
      ...list('on', [noMkt]),
      totals: { blocked: 1, released: 0, estLossTotalCents: 0, discountBelowCostCount: 2 },
      discountBelowCost: [{ ...d, at: '2026-11-01T00:00:00Z' }, { ...d, at: '2026-11-02T00:00:00Z' }],
    });
    renderWithProviders(<CostFloorTab />, 'es');
    const row = await screen.findByTestId(`cost-floor-row-${SKU.id}`);
    expect(row).toHaveTextContent(/Precio de mercado—/);
    expect(row).not.toHaveTextContent('MX$0.00');
    expect(warn.mock.calls.some((c) => String(c[0]).includes('same key'))).toBe(false);
  });

  it('en inglés existe todo el texto', async () => {
    vi.spyOn(cf, 'getCostFloorSkus').mockResolvedValue(list('on'));
    renderWithProviders(<CostFloorTab />, 'en');
    expect(await screen.findByText('Hold active')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Release with a price…' })).toBeInTheDocument();
  });
});
