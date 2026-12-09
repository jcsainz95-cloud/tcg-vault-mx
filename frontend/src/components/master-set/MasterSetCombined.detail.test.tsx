import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { MasterSetBinderResponse, MasterSetCardCellDTO, MasterSetSummaryDTO } from '@/types/contract';
import { MasterSetPanel } from './MasterSetPanel';
import * as api from '@/lib/api';

/**
 * §BOVEDA-DETALLE B-1: en un master set COMBINADO (Celebrations = 25 + 25 de Classic Collection) el detalle de la
 * celda usa la PARTE a la que pertenece, nunca el total sumado (50) ni el nombre del set principal.
 */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));
beforeEach(() => vi.restoreAllMocks());

const cell = (id: string, number: string, name: string, partSetId: string): MasterSetCardCellDTO => ({
  cardId: id,
  number,
  name,
  imageSmallUrl: '',
  availableFinishes: ['normal'],
  displayFinishes: ['normal'],
  countsByFinish: [],
  totalCount: 0,
  isSecretRare: false,
  expectedVariantCount: 1,
  coveredVariantCount: 0,
  variants: [{ finish: 'normal', count: 0, covered: false, displayed: true, marketReferenceMxnCents: null }],
  partSetId,
  partLabel: partSetId,
});

const summary: MasterSetSummaryDTO = {
  setId: 'cel25',
  name: 'Celebrations',
  series: 'Sword & Shield',
  year: 2021,
  logoUrl: null,
  ptcgoCode: 'CEL',
  printedTotal: 50,
  partSetIds: ['cel25', 'cel25c'],
  catalogCardCount: 3,
  distinctCardsOwned: 0,
  completionPct: 0,
  totalPieces: 0,
  catalogVariantCount: 3,
  distinctVariantsOwned: 0,
  variantCompletionPct: 0,
} as MasterSetSummaryDTO;

function binder(withPartTotals: boolean): MasterSetBinderResponse {
  return {
    set: { id: 'cel25', name: 'Celebrations', ptcgoCode: 'CEL' },
    printedTotal: 50,
    catalogCardCount: 3,
    cells: [
      cell('a', '25', 'Pikachu', 'cel25'),
      cell('b', '15', 'Mew', 'cel25c'),
    ],
    scope: 'platform',
    parts: [
      { setId: 'cel25', name: 'Celebrations', isPrimary: true, order: 0, catalogCardCount: 2, ptcgoCode: 'CEL', ...(withPartTotals ? { printedTotal: 25 } : {}) },
      { setId: 'cel25c', name: 'Celebrations: Classic Collection', label: 'Classic Collection', isPrimary: false, order: 1, catalogCardCount: 1, ptcgoCode: 'CLC', ...(withPartTotals ? { printedTotal: 25 } : {}) },
    ],
  } as MasterSetBinderResponse;
}

async function open(withPartTotals: boolean, name: RegExp) {
  vi.spyOn(api, 'getMasterSets').mockResolvedValue({ data: [summary], page: 1, pageSize: 24, total: 1, scope: 'platform' });
  vi.spyOn(api, 'getMasterSetBinder').mockResolvedValue(binder(withPartTotals));
  renderWithProviders(<MasterSetPanel mode="platform" />, 'es');
  fireEvent.click(await screen.findByRole('button', { name: /Celebrations/ }));
  const tiles = await screen.findAllByRole('button', { name });
  fireEvent.click(tiles[0]);
  return within(await screen.findByRole('dialog'));
}

describe('B-1 · master set combinado', () => {
  it('la parte con total y código: «15/25» y su colección, no «15/50» ni el principal', async () => {
    const d = await open(true, /Mew/);
    expect(d.getByTestId('cell-number').textContent).toBe('15/25');
    expect(d.getByTestId('cell-collection').textContent).toBe('Celebrations: Classic Collection (CLC)');
  });

  it('servidor anterior (parte sin printedTotal): número sin total, nunca el sumado', async () => {
    const d = await open(false, /Mew/);
    expect(d.getByTestId('cell-number').textContent).toBe('15');
    expect(d.getByTestId('cell-collection').textContent).toContain('Classic Collection');
  });
});
