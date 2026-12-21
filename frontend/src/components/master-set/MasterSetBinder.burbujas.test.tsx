import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type {
  Finish,
  MasterSetBinderResponse,
  MasterSetCardCellDTO,
  MasterSetSummaryDTO,
} from '@/types/contract';

// §BURBUJAS (HECHOS:591): la casilla enseña UNA cifra grande (el TOTAL con el campo
// `versionsByFinish`) y burbujas de desglose por versión.
vi.mock('@/lib/api', () => ({
  getMasterSetBinder: vi.fn(),
  getAdminVaultMasterSetBinder: vi.fn(),
  getVaultMasterSetBinder: vi.fn(),
  searchBuylistCards: vi.fn(),
  batchQuote: vi.fn(),
  BUYLIST_QUOTE_BATCH_MAX: 50,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

import { MasterSetBinder } from './MasterSetBinder';
import { getMasterSetBinder } from '@/lib/api';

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

type Versions = NonNullable<MasterSetCardCellDTO['versionsByFinish']>;

function cell(opts: {
  counts: Partial<Record<Finish, number>>; // inglés sin liga por acabado
  versions?: Versions;
  finishes?: Finish[];
}): MasterSetCardCellDTO {
  const finishes = opts.finishes ?? (Object.keys(opts.counts) as Finish[]);
  return {
    cardId: 'sv08-064',
    number: '064',
    name: 'Spinarak',
    rarity: 'Common',
    imageSmallUrl: 'https://img.example/spinarak.png',
    availableFinishes: finishes,
    displayFinishes: finishes,
    countsByFinish: finishes
      .filter((f) => (opts.counts[f] ?? 0) > 0)
      .map((f) => ({ finish: f, count: opts.counts[f] as number })),
    totalCount: 0,
    isSecretRare: false,
    expectedVariantCount: finishes.length,
    coveredVariantCount: finishes.filter((f) => (opts.counts[f] ?? 0) > 0).length,
    variants: finishes.map((f) => ({
      finish: f,
      count: opts.counts[f] ?? 0,
      covered: (opts.counts[f] ?? 0) > 0,
    })),
    ...(opts.versions ? { versionsByFinish: opts.versions } : {}),
  };
}

function respond(c: MasterSetCardCellDTO) {
  const response: MasterSetBinderResponse = {
    set: { id: 'sv08', name: 'Surging Sparks', ptcgoCode: 'SSP' },
    printedTotal: 191,
    catalogCardCount: 1,
    cells: [c],
    scope: 'platform',
  };
  vi.mocked(getMasterSetBinder).mockReset();
  vi.mocked(getMasterSetBinder).mockResolvedValue(response);
}

async function open() {
  renderWithProviders(<MasterSetBinder mode="platform" set={set} onBack={() => {}} onOpenCell={() => {}} />);
  await screen.findAllByText('Spinarak');
}

function tileFor(finishLabel: string): HTMLElement {
  const btn = screen
    .getAllByRole('button')
    .find((b) => b.textContent?.includes(finishLabel) && b.getAttribute('aria-haspopup') === 'dialog');
  if (!btn) throw new Error(`sin teja ${finishLabel}`);
  return btn;
}

const bubbles = (tile: HTMLElement) => tile.querySelectorAll('[data-testid="version-bubble"]');

describe('§BURBUJAS · total + desglose por versión en la casilla', () => {
  beforeEach(() => vi.clearAllMocks());

  it('BURB-1: 1 inglesa + 1 de liga ⇒ insignia 2, «2 piezas», Total 2 / De liga 1 / Inglés 1', async () => {
    respond(
      cell({
        counts: { normal: 1 },
        versions: { normal: { total: 2, league: 1, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    const tile = tileFor('Normal');
    expect(within(tile).getByTitle('Tengo 2 piezas de este acabado')).toBeInTheDocument();
    expect(within(tile).getAllByText('2 piezas')).toHaveLength(1); // renglón «N piezas» bajo la carta
    expect(within(tile).queryByText(/^Total/)).toBeNull(); // el total es el globo de arriba-izquierda
    expect(within(tile).getByTitle('Tengo 2 piezas de este acabado').textContent).toBe('2');
    expect(within(tile).getByText('De liga 1')).toBeInTheDocument();
    expect(within(tile).getByText('Inglés 1')).toBeInTheDocument();
    expect(within(tile).queryByText('1 pieza')).toBeNull();
    expect(bubbles(tile)).toHaveLength(2);
  });

  it('BURB-3: sin el campo ⇒ 0 burbujas, como hoy', async () => {
    respond(cell({ counts: { normal: 2 } }));
    await open();
    const tile = tileFor('Normal');
    expect(bubbles(tile)).toHaveLength(0);
    expect(within(tile).getByText('2 piezas')).toBeInTheDocument();
    expect(within(tile).getByText('Mercado')).toBeInTheDocument();
    expect(within(tile).queryByText(/Inglés sin liga/)).toBeNull();
  });

  it('BURB-4: 0 inglesas + 1 de liga ⇒ insignia 1, «1 pieza», «Falta inglés sin liga», sin «Hueco»', async () => {
    respond(
      cell({
        counts: { normal: 0 },
        finishes: ['normal'],
        versions: { normal: { total: 1, league: 1, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    const tile = tileFor('Normal');
    expect(within(tile).getByTitle('Tengo 1 pieza de este acabado')).toBeInTheDocument();
    expect(within(tile).getByText('1 pieza')).toBeInTheDocument();
    expect(within(tile).getByText('Falta inglés sin liga')).toBeInTheDocument();
    expect(within(tile).queryByText('Hueco')).toBeNull();
    expect(within(tile).getByText('De liga 1')).toBeInTheDocument();
    expect(within(tile).queryByText(/^Inglés \d/)).toBeNull(); // «Inglés 0» no se pinta
  });

  it('BURB-5/6: idioma y patrón se pintan como burbujas propias (solo > 0)', async () => {
    respond(
      cell({
        counts: { normal: 2 },
        versions: { normal: { total: 5, league: 0, pattern: 1, byLanguage: { es: 2 } } },
      }),
    );
    await open();
    const tile = tileFor('Normal');
    expect(within(tile).getByText('5 piezas')).toBeInTheDocument();
    expect(within(tile).queryByText(/^Total/)).toBeNull();
    expect(within(tile).getByText('Inglés 2')).toBeInTheDocument();
    expect(within(tile).getByText('Español 2')).toBeInTheDocument();
    expect(within(tile).getByText('Patrón 1')).toBeInTheDocument();
    expect(within(tile).queryByText(/De liga/)).toBeNull();
    expect(bubbles(tile)).toHaveLength(3);
  });

  it('BURB-7: por acabado ⇒ solo el acabado con campo lleva burbujas', async () => {
    respond(
      cell({
        counts: { normal: 3, holofoil: 0 },
        finishes: ['normal', 'holofoil'],
        versions: { holofoil: { total: 1, league: 1, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    expect(bubbles(tileFor('Normal'))).toHaveLength(0);
    expect(within(tileFor('Normal')).getByText('3 piezas')).toBeInTheDocument();
    expect(bubbles(tileFor('Holofoil'))).toHaveLength(1); // solo «De liga 1»
  });

  it('rótulo del precio: con el campo dice «Mercado · inglés sin liga»; sin él, «Mercado»', async () => {
    respond(
      cell({
        counts: { normal: 1 },
        versions: { normal: { total: 2, league: 1, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    expect(within(tileFor('Normal')).getByText('Mercado · inglés sin liga')).toBeInTheDocument();
  });

  it('nombre accesible: el grupo de burbujas dice el total y el desglose', async () => {
    respond(
      cell({
        counts: { normal: 1 },
        versions: { normal: { total: 2, league: 1, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    expect(
      within(tileFor('Normal')).getByLabelText('Total 2: Inglés 1, De liga 1'),
    ).toBeInTheDocument();
  });

  it('el filtro «con huecos» sigue por covered (caso c cuenta como hueco, sin versiones no cambia)', async () => {
    respond(
      cell({
        counts: { normal: 0, holofoil: 2 },
        finishes: ['normal', 'holofoil'],
        versions: { normal: { total: 1, league: 1, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    fireEvent.change(screen.getByLabelText('Piezas'), { target: { value: 'gaps' } });
    expect(screen.getAllByText('Spinarak').length).toBeGreaterThan(0);
    expect(within(tileFor('Normal')).getByText('Falta inglés sin liga')).toBeInTheDocument();
    expect(screen.queryByText('2 piezas')).toBeNull(); // holofoil cubierto queda fuera
    fireEvent.change(screen.getByLabelText('Piezas'), { target: { value: 'with' } });
    expect(screen.getByText('2 piezas')).toBeInTheDocument(); // sin versiones: conteo oscuro abajo-derecha
    expect(screen.queryByText('Falta inglés sin liga')).toBeNull();
  });
});

describe('§BURBUJAS · pasada 2: el desglose va sobre el arte, abajo-derecha', () => {
  beforeEach(() => vi.clearAllMocks());

  it('BURB-11: el desglose vive dentro del contenedor del arte (span.relative), abajo-derecha', async () => {
    respond(
      cell({
        counts: { normal: 1 },
        versions: { normal: { total: 2, league: 1, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    const group = within(tileFor('Normal')).getByTestId('version-bubbles');
    const art = group.parentElement as HTMLElement;
    expect(art.className).toContain('relative');
    expect(art.querySelector('img, [data-testid="card-no-image"]')).not.toBeNull();
    expect(group.className).toContain('bottom-1');
    expect(group.className).toContain('right-1');
    // el conteo oscuro sigue arriba-izquierda, en el mismo contenedor
    expect(within(art).getByTitle('Tengo 2 piezas de este acabado').className).toContain('left-1');
  });

  it('BURB-12: nunca una burbuja con 0 ni «Total» (ni «Español 0», «De liga 0», «Patrón 0», «Inglés 0»)', async () => {
    respond(
      cell({
        counts: { normal: 0 },
        finishes: ['normal'],
        versions: { normal: { total: 1, league: 0, pattern: 1, byLanguage: { es: 0 } } },
      }),
    );
    await open();
    const texts = Array.from(bubbles(tileFor('Normal'))).map((b) => b.textContent ?? '');
    expect(texts).toEqual(['Patrón 1']);
  });

  it('BURB-14: solo inglesa sin otras versiones ⇒ ninguna burbuja (teja idéntica a hoy)', async () => {
    respond(
      cell({
        counts: { normal: 2 },
        versions: { normal: { total: 2, league: 0, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    const tile = tileFor('Normal');
    expect(bubbles(tile)).toHaveLength(0);
    expect(within(tile).getByTitle('Tengo 2 piezas de este acabado')).toBeInTheDocument();
  });

  it('BURB-13: la teja de hueco atenuada NO atenúa las burbujas', async () => {
    respond(
      cell({
        counts: { normal: 0 },
        finishes: ['normal'],
        versions: { normal: { total: 1, league: 1, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    const group = within(tileFor('Normal')).getByTestId('version-bubbles');
    let el: HTMLElement | null = group;
    while (el && !el.matches('button')) {
      expect(el.className).not.toContain('opacity-40');
      el = el.parentElement;
    }
  });
  it('el desglose no intercepta clics (pointer-events-none) y lleva fondo sólido (bg-surface)', async () => {
    respond(
      cell({
        counts: { normal: 1 },
        versions: { normal: { total: 2, league: 1, pattern: 0, byLanguage: {} } },
      }),
    );
    await open();
    const group = within(tileFor('Normal')).getByTestId('version-bubbles');
    expect(group.className).toContain('pointer-events-none');
    const bs = bubbles(tileFor('Normal'));
    expect(bs.length).toBeGreaterThan(0);
    bs.forEach((b) => expect(b.className).toContain('bg-surface'));
  });

  it('convive con secret rare: desglose abajo, etiqueta arriba, ambos dentro del contenedor del arte', async () => {
    const c = cell({
      counts: { normal: 1 },
      versions: { normal: { total: 2, league: 1, pattern: 0, byLanguage: {} } },
    });
    respond({ ...c, isSecretRare: true });
    await open();
    const tile = tileFor('Normal');
    const group = within(tile).getByTestId('version-bubbles');
    const secret = within(tile).getByText('Secret rare');
    expect(group.className).toMatch(/\bbottom-1\b/);
    expect(secret.className).toMatch(/\btop-1\b/);
    expect(group.className).not.toMatch(/\btop-/);
    expect(secret.className).not.toMatch(/\bbottom-/);
    expect(group.parentElement).toBe(secret.parentElement);
    expect(group.parentElement?.className).toContain('relative');
  });
});
