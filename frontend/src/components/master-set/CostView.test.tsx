import { describe, it, expect } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { CellDrawer } from './CellDrawer';
import { CostByVariant, CostCellBadge } from './CostView';
import type { MasterSetCardCellDTO, MasterSetVariantDTO, SkuCostDTO, VariantCostViewDTO } from '@/types/contract';

/** §MS-9 (front): celda y cajón con normal, negativo, «—», frenada y varios idiomas; sin costView no hay nada. */
const sku = (o: Partial<SkuCostDTO>): SkuCostDTO => ({
  skuKey: 'k', language: 'en', ligaLabel: null, piecesCount: 2, zeroCostPieces: 0, avgCostNetCents: 7_000, minCostCents: 7_000, maxCostCents: 7_000,
  displayPriceCents: 11_600, refPriceCents: 11_600, netSaleCents: 8_000, marginCents: 1_000, marginBps: 1_429, ownPricedPieces: 0, costFloor: null, suspect: false, ...o,
});
const NORMAL = sku({ skuKey: 'normal' });
const NEG = sku({ skuKey: 'neg', language: 'es', avgCostNetCents: 9_000, minCostCents: 8_000, maxCostCents: 10_000, marginCents: -1_000, marginBps: -1_111 });
const NULLS = sku({ skuKey: 'nulls', language: 'en', ligaLabel: 'Liga X', avgCostNetCents: null, minCostCents: null, maxCostCents: null, displayPriceCents: null, refPriceCents: null, netSaleCents: null, marginCents: null, marginBps: null });
const BLOCKED = sku({ skuKey: 'blk', language: 'es', ligaLabel: 'Liga Y', displayPriceCents: null, refPriceCents: 6_000, marginCents: -3_000, marginBps: -4_285, costFloor: { status: 'blocked', heldPieces: 2, mode: 'on' } });
const view = (skus: SkuCostDTO[], worst: number | null): VariantCostViewDTO => ({ skus, worstMarginBps: worst });
const variant = (costView?: VariantCostViewDTO): MasterSetVariantDTO => ({ finish: 'normal', count: 1, covered: true, ...(costView ? { costView } : {}) }) as MasterSetVariantDTO;

describe('MS-9 · celda', () => {
  it('peor margen en %, rojo si es negativo, «—» si null, chip si hay SKU frenado', () => {
    renderWithProviders(<CostCellBadge costView={view([NORMAL, NEG, BLOCKED], -4_285)} />, 'es');
    const c = screen.getByTestId('ms-cost-cell');
    expect(c).toHaveTextContent('Peor margen');
    expect(c).toHaveTextContent('−42.9 %');
    expect(c).toHaveTextContent('Frenada por costo');
    expect(within(c).getByText('−42.9 %')).toHaveAttribute('data-negative', 'true');
  });
  it('null ⇒ «—»', () => {
    renderWithProviders(<CostCellBadge costView={view([NULLS], null)} />, 'es');
    expect(screen.getByTestId('ms-cost-cell')).toHaveTextContent('—');
  });
  it('sin costView no existe ningún elemento', () => {
    const { container } = renderWithProviders(<CostCellBadge costView={undefined} />, 'es');
    expect(container).toBeEmptyDOMElement();
  });
});

describe('MS-9 · cajón', () => {
  it('una fila por SKU: normal, negativo, «—» y frenada (sin precio de venta, con la pérdida a mercado)', () => {
    renderWithProviders(<CostByVariant variants={[variant(view([NORMAL, NEG, NULLS, BLOCKED], -4_285))]} />, 'es');
    const n = screen.getByTestId('ms-cost-sku-normal');
    expect(n).toHaveTextContent('MX$70.00');
    expect(within(n).getByTestId('ms-sale')).toHaveTextContent('MX$116.00');
    expect(within(n).getByTestId('ms-margin')).toHaveTextContent('MX$10.00 · 14.3 %');
    const g = screen.getByTestId('ms-cost-sku-neg');
    expect(g).toHaveTextContent('(MX$80.00 – MX$100.00)');
    expect(within(g).getByTestId('ms-margin')).toHaveAttribute('data-negative', 'true');
    expect(within(g).getByTestId('ms-margin')).toHaveTextContent('−MX$10.00 · −11.1 %');
    const z = screen.getByTestId('ms-cost-sku-nulls');
    expect(within(z).getByTestId('ms-sale')).toHaveTextContent('—');
    expect(within(z).getByTestId('ms-margin')).toHaveTextContent('—');
    expect(z).not.toHaveTextContent('MX$0.00');
    const b = screen.getByTestId('ms-cost-sku-blk');
    expect(within(b).getByTestId('ms-sale')).toHaveTextContent('No se ofrece');
    expect(b).toHaveTextContent('Pérdida a mercado');
    expect(within(b).getByTestId('ms-margin')).toHaveTextContent('−MX$30.00');
  });
  it('enlace a «Frenadas por costo» solo si algún SKU está frenado/liberado', () => {
    const { unmount } = renderWithProviders(<CostByVariant variants={[variant(view([NORMAL], 1_429))]} />, 'es');
    expect(screen.queryByTestId('ms-cost-floor-link')).toBeNull();
    unmount();
    renderWithProviders(<CostByVariant variants={[variant(view([BLOCKED], -4_285))]} />, 'es');
    expect(screen.getByTestId('ms-cost-floor-link')).toHaveAttribute('href', expect.stringContaining('/admin/m1?tab=costFloor'));
  });
  it('en inglés existen los textos', () => {
    renderWithProviders(<CostByVariant variants={[variant(view([BLOCKED], -4_285))]} />, 'en');
    expect(screen.getByTestId('ms-cost-drawer')).toHaveTextContent('Cost and margin');
    expect(screen.getByTestId('ms-cost-sku-blk')).toHaveTextContent('Loss at market');
  });
  it('sin costView no pinta nada', () => {
    const { container } = renderWithProviders(<CostByVariant variants={[variant()]} />, 'es');
    expect(container).toBeEmptyDOMElement();
  });
});

describe('MS-9 · solo platform', () => {
  const cell = {
    cardId: 'c1', number: '4', name: 'Charizard', availableFinishes: ['normal'], countsByFinish: [], totalCount: 1, isSecretRare: false,
    expectedVariantCount: 1, coveredVariantCount: 1, variants: [variant(view([NORMAL], 1_429))],
  } as unknown as MasterSetCardCellDTO;
  it.each(['user_vault_self', 'user_vault_admin'] as const)('%s: 0 elementos de costo aunque llegara costView', (mode) => {
    renderWithProviders(<CellDrawer mode={mode} cell={cell} onClose={() => {}} />, 'es');
    expect(screen.queryByTestId('ms-cost-drawer')).toBeNull();
    expect(screen.queryByText('Costo y margen')).toBeNull();
  });
});
