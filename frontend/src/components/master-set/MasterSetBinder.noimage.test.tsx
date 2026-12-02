import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type {
  MasterSetBinderResponse,
  MasterSetCardCellDTO,
  MasterSetSummaryDTO,
} from '@/types/contract';

// El binder consume `@/lib/api`; se mockea el módulo entero y cada test alimenta el DTO del
// endpoint de la vista `platform` (getMasterSetBinder).
vi.mock('@/lib/api', () => ({
  getMasterSetBinder: vi.fn(),
  getAdminVaultMasterSetBinder: vi.fn(),
  getVaultMasterSetBinder: vi.fn(),
  searchBuylistCards: vi.fn(),
  batchQuote: vi.fn(),
  BUYLIST_QUOTE_BATCH_MAX: 50,
}));

import { MasterSetBinder } from './MasterSetBinder';
import { getMasterSetBinder } from '@/lib/api';

// `@/i18n/navigation` (next-intl) no resuelve bajo vitest; se stubea a un <a> que preserva href.
// Lo necesita el enlace del guardarraíl («Ver en la cola de pendientes») de la consola de precios.
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

const set: MasterSetSummaryDTO = {
  setId: 'sv08',
  name: 'Surging Sparks',
  logoUrl: null,
  ptcgoCode: null,
  catalogCardCount: 1,
  distinctCardsOwned: 1,
  completionPct: 50,
  totalPieces: 2,
  catalogVariantCount: 2,
  distinctVariantsOwned: 1,
  variantCompletionPct: 50,
};
const response: MasterSetBinderResponse = {
  set: { id: 'sv08', name: 'Surging Sparks', ptcgoCode: 'SSP' },
  printedTotal: 191,
  catalogCardCount: 1,
  cells: [],
  scope: 'platform',
};

const cell: MasterSetCardCellDTO = {
  cardId: 'sv08-064', number: '064', name: 'Spinarak', rarity: 'Common',
  availableFinishes: ['normal'], displayFinishes: ['normal'], countsByFinish: [], totalCount: 0, isSecretRare: false,
  expectedVariantCount: 1, coveredVariantCount: 0, variants: [{ finish: 'normal', count: 0, covered: false }],
};

describe('MasterSetBinder · carta sin imagen (§IMAGENES-REPARA)', () => {
  beforeEach(() => {
    vi.mocked(getMasterSetBinder).mockReset();
    vi.mocked(getMasterSetBinder).mockResolvedValue({ ...response, cells: [cell] });
  });

  it('pinta un recuadro con nombre y número en vez de una teja en blanco', async () => {
    renderWithProviders(<MasterSetBinder mode="platform" set={set} onBack={() => {}} onOpenCell={() => {}} />);
    const box = await screen.findAllByTestId('card-no-image');
    expect(box.length).toBeGreaterThan(0);
    expect(box[0].textContent).toContain('Spinarak');
    expect(box[0].textContent).toContain('064');
  });
});
