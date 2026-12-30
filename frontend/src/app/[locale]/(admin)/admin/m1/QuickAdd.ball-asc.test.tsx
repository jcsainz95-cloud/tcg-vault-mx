/**
 * §BALL-ASC · alta rápida de una carta SIN reverse normal (`reverseNormal:false`): el selector no ofrece «Reverse normal»,
 * idiomas y botón salen de los combos CON patrón y la falta de combo base no salta a una liga.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { CardVersionsResponse, VersionComboDTO } from '@/types/contract';
import { QuickAddSection } from './QuickAdd';
import { captureModel } from './ids-capture';

vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
beforeEach(() => vi.restoreAllMocks());

const PB = { code: 'poke_ball', label: 'Poke Ball Pattern' };
const DB = { code: 'dusk_ball', label: 'Dusk Ball Pattern' };
const LEAGUE = { type: 'league' as const, label: null, productId: 651001 };
const combo = (o: Partial<VersionComboDTO>): VersionComboDTO => ({
  finish: 'reverse_holo',
  finishLabel: 'reverse_holo',
  language: 'en',
  stamp: null,
  previewPriceCents: 8000,
  baseReferenceMxnCents: 8000,
  appliedMarketPct: null,
  buySuggestedCents: 4800,
  unavailableReason: null,
  ...o,
});
const patternCombos = (p: typeof PB) => [
  combo({ pattern: p }),
  combo({ pattern: p, language: 'es', previewPriceCents: 6000, appliedMarketPct: 75, buySuggestedCents: 3600 }),
];
const data = (patterns: (typeof PB)[], extra: VersionComboDTO[] = []): CardVersionsResponse => ({
  combos: [combo({ finish: 'holofoil', finishLabel: 'holo' }), ...patterns.flatMap(patternCombos), ...extra],
  candidates: [],
  reverseNormal: false,
});
const target = { cardId: 'asc-1', productType: 'raw' as const, finish: 'reverse_holo' as const };

function render(versions: CardVersionsResponse) {
  vi.spyOn(api, 'getCardVersions').mockResolvedValue(versions);
  const spy = vi.spyOn(api, 'batchCreateItems').mockResolvedValue({
    batchKey: 'k',
    idempotentReplay: false,
    summary: { requested: 1, createdItems: 1, failedLines: 0 },
    results: [{ index: 0, ok: true, folios: ['INV-1'], inventoryItemIds: ['id-1'] }],
  });
  renderWithProviders(<QuickAddSection target={target} buyEffectiveCents={null} buySource={null} marketRefCents={null} />, 'es');
  return spy;
}
const radio = (name: string) => screen.getByRole('radio', { name });
const cta = () => screen.getByRole('button', { name: /Dar de alta/ });

describe('§BALL-ASC · alta rápida sin reverse normal', () => {
  it('un solo patrón: preseleccionado, sin «Reverse normal», Inglés y Español vivos y el POST lleva el patrón', async () => {
    const spy = render(data([PB]));
    const select = (await screen.findByLabelText(/^Dibujo del reverso/)) as HTMLSelectElement;
    expect(select.value).toBe('poke_ball');
    expect(within(select).queryByRole('option', { name: 'Reverse normal' })).toBeNull();
    expect(radio('Inglés')).not.toHaveAttribute('aria-disabled');
    expect(radio('Español')).not.toHaveAttribute('aria-disabled');
    await waitFor(() => expect(cta()).toBeEnabled());
    fireEvent.click(radio('Español'));
    // BASC-Q3: la base del precio nombra el dibujo elegido, no «Sin liga».
    const base = screen.getByTestId('ids-breakdown').textContent;
    expect(base).toContain('Base: Poké Ball en inglés');
    expect(base).not.toContain('Sin liga');
    fireEvent.click(cta());
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].items[0]).toMatchObject({
      finish: 'reverse_holo',
      pattern: 'poke_ball',
      language: 'es',
      acquisitionCostCents: 3600,
    });
  });

  it('varios patrones: nada preseleccionado y el botón espera; al elegir se habilita', async () => {
    render(data([PB, DB]));
    const select = (await screen.findByLabelText(/^Dibujo del reverso/)) as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(cta()).toBeDisabled();
    expect(radio('Inglés')).not.toHaveAttribute('aria-disabled');
    expect(radio('Español')).not.toHaveAttribute('aria-disabled');
    fireEvent.change(select, { target: { value: 'dusk_ball' } });
    await waitFor(() => expect(cta()).toBeEnabled());
  });

  it('patrón sin precio: el botón queda apagado y no se crea nada', async () => {
    const no = { previewPriceCents: null, unavailableReason: 'no_stamped_market' as const, pattern: PB };
    const spy = render({ combos: [combo(no), combo({ ...no, language: 'es' })], candidates: [], reverseNormal: false });
    await screen.findByLabelText(/^Dibujo del reverso/);
    expect(cta()).toBeDisabled();
    fireEvent.click(cta());
    expect(spy).not.toHaveBeenCalled();
  });

  it('modelo: con una liga en la carta, la falta de combo base NO salta a la liga ni apaga idiomas', () => {
    const all = data([PB], [combo({ stamp: LEAGUE })]).combos;
    const base = { combos: all.filter((c) => !c.pattern), candidates: [] };
    const patternOnly = { combos: all.filter((c) => !!c.pattern), code: undefined };
    const fixed = captureModel(base, ['reverse_holo'], 'reverse_holo', 'en', null, { chosenFinish: null }, patternOnly);
    expect(fixed.stampProductId).toBeNull();
    expect(fixed.languageOptions.map((o) => o.disabledReason)).toEqual([null, null]);
    expect(fixed.canCreate).toBe(false);
    // Sin el dato del patrón (lo que pasaba antes) la selección se iba sola a la liga.
    expect(captureModel(base, ['reverse_holo'], 'reverse_holo', 'en', null, { chosenFinish: null }).stampProductId).toBe(651001);
  });

  it('carta con reverse normal (sin `reverseNormal:false`): «Reverse normal» sigue y nada va preseleccionado', async () => {
    render({ combos: [combo({}), combo({ language: 'es' }), ...patternCombos(PB)], candidates: [], reverseNormal: true });
    const select = (await screen.findByLabelText(/^Dibujo del reverso/)) as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(within(select).getByRole('option', { name: 'Reverse normal' })).toBeInTheDocument();
  });
});
