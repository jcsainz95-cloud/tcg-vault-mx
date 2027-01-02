import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithIntl, renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import * as linkRepair from '@/lib/api/catalog-link-repair';
import { parseSealedSearchParams, sealedHref } from '@/lib/sealed-url';
import { parseUrlFilters, serializeCatalogFilters } from '@/app/[locale]/(storefront)/catalog/catalog-url';
import { ShopFilters } from '@/components/domain/ShopFilters';
import { MasterSetIndex } from '@/components/master-set/MasterSetIndex';
import { MasterSetBinder } from '@/components/master-set/MasterSetBinder';
import { CatalogSyncSection } from '@/app/[locale]/(admin)/admin/m2/sections/CatalogSyncSection';
import { useCatalogSync } from '@/app/[locale]/(admin)/admin/m2/sections/useCatalogSync';
import type { CatalogFacetsDTO, MasterSetSummaryDTO, RemoteSetsResponse } from '@/types/contract';
import es from '../../messages/es.json';
import en from '../../messages/en.json';

/**
 * §MOTOR-CARTAS lote 1 · §Frontend: una expansión nacida de TCGCSV (id `tcgcsv:<n>`, sin logo, sin símbolo,
 * `series: null`) se pinta y sus botones/enlaces funcionan.
 */
const ID = 'tcgcsv:24688';

const SUMMARY = {
  setId: ID,
  name: 'Pitch Black',
  series: null,
  releaseDate: '2026/07/17',
  year: 2026,
  logoUrl: null,
  ptcgoCode: null,
  catalogCardCount: 120,
  distinctCardsOwned: 0,
  completionPct: 0,
  totalPieces: 0,
  catalogVariantCount: 180,
  distinctVariantsOwned: 0,
  variantCompletionPct: 0,
} as unknown as MasterSetSummaryDTO;

beforeEach(() => vi.restoreAllMocks());

describe('§MOTOR-CARTAS · id `tcgcsv:<n>` en URLs', () => {
  it('sellado por set: `/sellado?setId=` conserva el id con `:`', () => {
    const href = sealedHref({ setId: ID });
    expect(parseSealedSearchParams(new URLSearchParams(href.split('?')[1]))).toEqual({ setId: ID });
  });

  it('catálogo: el filtro de colección va y vuelve por la URL', () => {
    const qs = serializeCatalogFilters({ setId: ID });
    expect(parseUrlFilters(new URLSearchParams(qs.toString())).setId).toBe(ID);
  });

  it('filtro por colección del catálogo: la opción manda el id entero', () => {
    const onChange = vi.fn();
    const facets = {
      rarities: [],
      sets: [{ id: ID, name: 'Pitch Black', releaseDate: '2026/07/17', year: 2026 }],
      productTypes: ['raw'],
      sealedSubtypes: [],
      finishes: ['normal'],
      price: { minCents: 0, maxCents: 100, currency: 'MXN' },
    } as CatalogFacetsDTO;
    renderWithIntl(<ShopFilters facets={facets} filters={{}} onChange={onChange} />, 'es');
    fireEvent.click(screen.getByRole('option', { name: /Pitch Black/ }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ setId: ID }));
  });
});

describe('§MOTOR-CARTAS · Master Set sin logo y con `series` null', () => {
  it('índice: monograma, subtítulo solo con el año y la teja abre ese set', async () => {
    vi.spyOn(api, 'getMasterSets').mockResolvedValue({ data: [SUMMARY], page: 1, pageSize: 20, total: 1, scope: 'platform' });
    const onOpen = vi.fn();
    renderWithProviders(<MasterSetIndex mode="platform" onOpenSet={onOpen} />, 'es');
    const tile = await screen.findByRole('button', { name: /Pitch Black/ });
    expect(tile.querySelector('img')).toBeNull();
    expect(within(tile).getByText('2026')).toBeInTheDocument();
    expect(tile.textContent).not.toMatch(/null|undefined/);
    fireEvent.click(tile);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ setId: ID }));
  });

  it('binder: pide el set por su id y pinta el nombre sin «null»', async () => {
    const base = await api.getMasterSetBinder('base1');
    const get = vi.spyOn(api, 'getMasterSetBinder').mockResolvedValue({
      ...base,
      set: { ...base.set, id: ID, name: 'Pitch Black', series: null as unknown as string },
    });
    const { container } = renderWithProviders(<MasterSetBinder mode="platform" set={SUMMARY} onBack={() => {}} onOpenCell={() => {}} />, 'es');
    await waitFor(() => expect(get).toHaveBeenCalledWith(ID));
    expect(await screen.findAllByText(/Pitch Black/)).not.toHaveLength(0);
    expect(container.textContent).not.toMatch(/null|undefined/);
  });
});

describe('§MOTOR-CARTAS · lista de sets de M2 (`degraded:false`, `source:local`)', () => {
  function Harness() {
    return <CatalogSyncSection catalog={useCatalogSync()} />;
  }

  it('pinta la expansión sin aviso de lista incompleta y su botón liga con el UUID local', async () => {
    vi.spyOn(api, 'getRemoteSets').mockResolvedValue({
      data: [{ id: ID, name: 'Pitch Black', series: null, releaseDate: '2026/07/17', printedTotal: 84, imported: true, cardCount: 120, localSetId: 'loc-pb' }],
      degraded: false,
      source: 'local',
    } as unknown as RemoteSetsResponse);
    const sync = vi.spyOn(api, 'syncCatalog');
    const repair = vi.spyOn(linkRepair, 'repairCatalogLinks').mockResolvedValue({
      linked: 1, priced: 1, groupUsed: null, reason: null, nextAttemptAt: null, reasons: [], piecesCorrected: 0, piecesExcluded: [],
    });
    renderWithProviders(<Harness />, 'es');
    const [btn] = await screen.findAllByRole('button', { name: /Actualizar Pitch Black/ });
    expect(screen.queryByText(es.admin.m2.catalog.degradedBody)).toBeNull();
    fireEvent.click(btn);
    await waitFor(() => expect(repair).toHaveBeenCalledWith('loc-pb'));
    expect(sync).not.toHaveBeenCalled();
  });
});

describe('§MOTOR-CARTAS · textos es/en', () => {
  it('«grupo ya cubierto» y subtítulo de promos ya no nombran pokemontcg.io', () => {
    expect(es.error.TCGCSV_GROUP_COVERED).toBe('Ese grupo ya está en tu catálogo.');
    expect(en.error.TCGCSV_GROUP_COVERED).toBe('That group is already in your catalog.');
    for (const m of [es, en]) expect(m.admin.m2.tcgcsvPromos.subtitle).not.toMatch(/pokemontcg/i);
  });
});
