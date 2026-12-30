/**
 * §BALL-ASC (contrato API_CONTRACT_BALL.md; D22) · M1: carta sin reverse normal y con patrones ⇒ casilla «Reverse · patrón».
 * No cuenta como faltante (ni progreso ni filtro «Con huecos»), no enseña precios y solo existe en scope platform.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { MasterSetBinderResponse, MasterSetCardCellDTO, MasterSetSummaryDTO } from '@/types/contract';

vi.mock('@/lib/api', () => ({
  getMasterSetBinder: vi.fn(),
  getAdminVaultMasterSetBinder: vi.fn(),
  getVaultMasterSetBinder: vi.fn(),
  searchBuylistCards: vi.fn(),
  batchQuote: vi.fn(),
  BUYLIST_QUOTE_BATCH_MAX: 50,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'}>{children}</a>
  ),
}));

import { MasterSetBinder } from './MasterSetBinder';
import { getMasterSetBinder, getVaultMasterSetBinder } from '@/lib/api';

const set: MasterSetSummaryDTO = {
  setId: 'me02pt5',
  name: 'Ascended Heroes',
  logoUrl: null,
  ptcgoCode: 'ASC',
  catalogCardCount: 1,
  distinctCardsOwned: 1,
  completionPct: 50,
  totalPieces: 0,
  catalogVariantCount: 1,
  distinctVariantsOwned: 0,
  variantCompletionPct: 0,
};

function cell(o: Partial<MasterSetCardCellDTO> = {}): MasterSetCardCellDTO {
  return {
    cardId: 'asc-1',
    number: '1',
    name: "Erika's Oddish",
    availableFinishes: ['holofoil'],
    countsByFinish: [],
    totalCount: 0,
    isSecretRare: false,
    expectedVariantCount: 1,
    coveredVariantCount: 0,
    variants: [{ finish: 'holofoil', count: 0, covered: false }],
    patternReverseOnly: true,
    ...o,
  };
}
const response = (c: MasterSetCardCellDTO): MasterSetBinderResponse => ({
  set: { id: 'me02pt5', name: 'Ascended Heroes', ptcgoCode: 'ASC' },
  printedTotal: 217,
  catalogCardCount: 1,
  cells: [c],
  scope: 'platform',
});
const tiles = () => screen.getAllByRole('button').filter((b) => b.getAttribute('aria-haspopup') === 'dialog');
const patternTile = () => tiles().find((b) => b.textContent?.includes('Reverse · patrón'));

beforeEach(() => {
  vi.mocked(getMasterSetBinder).mockReset();
  vi.mocked(getVaultMasterSetBinder).mockReset();
});

async function render(c: MasterSetCardCellDTO, onOpenVariant = vi.fn()) {
  vi.mocked(getMasterSetBinder).mockResolvedValue(response(c));
  renderWithProviders(
    <MasterSetBinder mode="platform" set={set} onBack={() => {}} onOpenCell={() => {}} onOpenVariant={onOpenVariant} />,
    'es',
  );
  await screen.findAllByText("Erika's Oddish");
  return onOpenVariant;
}

describe('§BALL-ASC · casilla «Reverse · patrón» en M1', () => {
  it('se suma a la casilla de siempre, en orden canónico, vacía y sin «Hueco» ni precios', async () => {
    await render(cell());
    expect(tiles()).toHaveLength(2);
    expect(tiles()[0]).toBe(patternTile());
    expect(patternTile()!.textContent).not.toContain('Hueco');
    expect(patternTile()!.textContent).not.toContain('Mercado');
    expect(patternTile()!.textContent).toContain('0 piezas');
  });

  it('cuenta el total reverse del servidor y abre el cajón con reverse_holo, sin decir «Falta inglés sin liga»', async () => {
    const onOpen = await render(
      cell({ versionsByFinish: { reverse_holo: { total: 2, league: 0, pattern: 2, byLanguage: {} } }, totalCount: 2 }),
    );
    expect(patternTile()!.textContent).toContain('2 piezas');
    expect(patternTile()!.textContent).toContain('Patrón 2');
    expect(patternTile()!.textContent).not.toContain('Falta inglés sin liga');
    fireEvent.click(patternTile()!);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ cardId: 'asc-1' }), { finish: 'reverse_holo', count: 2, covered: true });
  });

  it('el filtro «Con huecos» no la lista como faltante y el contador del set no cambia', async () => {
    await render(cell());
    const before = screen.getByText(/0\/1 variantes/).textContent;
    fireEvent.change(screen.getByLabelText('Piezas'), { target: { value: 'gaps' } });
    expect(tiles()).toHaveLength(1);
    expect(patternTile()).toBeUndefined();
    expect(screen.getByText(/0\/1 variantes/).textContent).toBe(before);
  });

  it('sin la marca (ASC 180, PRE 1) las casillas son las de siempre', async () => {
    await render(cell({ patternReverseOnly: undefined }));
    expect(tiles()).toHaveLength(1);
    expect(patternTile()).toBeUndefined();
  });

  it('la bóveda del cliente no la pinta aunque llegara la marca', async () => {
    vi.mocked(getVaultMasterSetBinder).mockResolvedValue({ ...response(cell()), scope: 'user_vault' });
    renderWithProviders(<MasterSetBinder mode="user_vault_self" set={set} onBack={() => {}} onOpenCell={() => {}} />, 'es');
    await screen.findAllByText("Erika's Oddish");
    expect(screen.queryByText('Reverse · patrón')).toBeNull();
  });
});
