import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { PasteListView } from './PasteListView';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type { DeckMetaPasteResponse, MetaDeckLineDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const available: MetaDeckLineDTO = {
  rawName: 'Dragapult ex',
  setCode: 'TWM',
  number: '130',
  quantity: 2,
  group: 'pokemon',
  matchStatus: 'matched',
  card: { cardId: 'c-1', name: 'Dragapult ex', imageUrl: 'https://img/x.png' },
  availableQty: 2,
  unitPriceMxnCents: 61500,
  unitInventoryItemIds: ['inv-1', 'inv-2'],
};

const pasteResult: DeckMetaPasteResponse = {
  groups: { pokemon: [available], trainer: [], energy: [] },
};

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('PasteListView · pegar lista (§13 POST /decks-meta/paste)', () => {
  it('estado inicial: vacío honesto, sin pedir todavía', () => {
    renderWithProviders(<PasteListView />, 'es');
    expect(screen.getByText('Pega una lista para empezar')).toBeInTheDocument();
  });

  it('al pegar y enviar, muestra la MISMA vista de disponibilidad («de jalón»)', async () => {
    const spy = vi.spyOn(api, 'pasteDeckList').mockResolvedValue(pasteResult);
    renderWithProviders(<PasteListView />, 'es');

    fireEvent.change(screen.getByLabelText('Tu lista'), { target: { value: '2 Dragapult ex TWM 130' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ver disponibilidad' }));

    expect(await screen.findByText('Disponible')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith('2 Dragapult ex TWM 130');
    expect(screen.getByRole('button', { name: 'Agregar de jalón' })).toBeEnabled();
  });

  it('422 DECK_LIST_UNPARSEABLE (texto sin líneas válidas) muestra el error del contrato', async () => {
    vi.spyOn(api, 'pasteDeckList').mockRejectedValue(
      new ApiClientError(422, { code: 'DECK_LIST_UNPARSEABLE', message: 'unparseable' }),
    );
    renderWithProviders(<PasteListView />, 'es');

    fireEvent.change(screen.getByLabelText('Tu lista'), { target: { value: 'basura' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ver disponibilidad' }));

    expect(await screen.findByText(/No pudimos leer ninguna carta de tu lista/)).toBeInTheDocument();
  });

  it('«Limpiar» resetea la vista al estado inicial', async () => {
    vi.spyOn(api, 'pasteDeckList').mockResolvedValue(pasteResult);
    renderWithProviders(<PasteListView />, 'es');

    fireEvent.change(screen.getByLabelText('Tu lista'), { target: { value: '2 Dragapult ex TWM 130' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ver disponibilidad' }));
    await screen.findByText('Disponible');

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    await waitFor(() => expect(screen.getByText('Pega una lista para empezar')).toBeInTheDocument());
    expect(screen.getByLabelText('Tu lista')).toHaveValue('');
  });
});

describe('PasteListView · §PEGAR-LISTA 4.4: aviso de líneas no leídas (criterio 8)', () => {
  const paste = async (result: DeckMetaPasteResponse, locale: 'es' | 'en' = 'es') => {
    vi.spyOn(api, 'pasteDeckList').mockResolvedValue(result);
    const view = renderWithProviders(<PasteListView />, locale);
    const es = locale === 'es';
    fireEvent.change(screen.getByLabelText(es ? 'Tu lista' : 'Your list'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: es ? 'Ver disponibilidad' : 'Check availability' }));
    await screen.findByRole('button', { name: es ? 'Agregar de jalón' : 'Add the whole deck' });
    return view;
  };
  const warning = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-variant="warning"]');

  const two: DeckMetaPasteResponse = {
    ...pasteResult,
    skippedLines: [
      { line: 3, text: 'Mew ex 30C 66' },
      { line: 5, text: '<b>Energy Switch</b> {SVI} 173' },
    ],
    skippedCount: 2,
  };

  it('es: título, cuerpo y líneas como texto plano, ENCIMA de los resultados', async () => {
    const { container } = await paste(two);
    const box = warning(container)!;
    expect(box).not.toBeNull();
    expect(within(box).getByText('No pudimos leer 2 líneas')).toBeInTheDocument();
    expect(
      within(box).getByText(
        'Lo que ves abajo no incluye esas líneas. Escribe cada carta así: cantidad, nombre, código del set y número. Por ejemplo: 4 Dragapult ex TWM 130. Corrígelas y vuelve a ver la disponibilidad.',
      ),
    ).toBeInTheDocument();
    expect(within(box).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Línea 3: Mew ex 30C 66',
      'Línea 5: <b>Energy Switch</b> {SVI} 173',
    ]);
    expect(box.querySelector('b')).toBeNull();
    expect(within(box).queryByText(/más\./)).toBeNull();
    const add = screen.getByRole('button', { name: 'Agregar de jalón' });
    expect(box.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('en: mismos textos en inglés, en singular', async () => {
    const { container } = await paste(
      { ...pasteResult, skippedLines: [{ line: 4, text: 'hello' }], skippedCount: 1 },
      'en',
    );
    const box = warning(container)!;
    expect(within(box).getByText("We couldn't read 1 line")).toBeInTheDocument();
    expect(
      within(box).getByText(
        "The results below don't include them. Write each card like this: quantity, name, set code and number. For example: 4 Dragapult ex TWM 130. Fix them and check availability again.",
      ),
    ).toBeInTheDocument();
    expect(within(box).getByRole('listitem')).toHaveTextContent('Line 4: hello');
  });

  it.each([
    ['es', 60, 'Y 10 líneas más.'],
    ['es', 51, 'Y 1 línea más.'],
    ['en', 60, 'And 10 more lines.'],
    ['en', 51, 'And 1 more line.'],
  ] as const)('%s, total %i con 50 mostradas: «%s» y lista acotada con scroll enfocable', async (locale, total, more) => {
    const skippedLines = Array.from({ length: 50 }, (_, i) => ({ line: i + 1, text: 'x'.repeat(120) }));
    const { container } = await paste({ ...pasteResult, skippedLines, skippedCount: total }, locale);
    const box = warning(container)!;
    expect(within(box).getByText(more)).toBeInTheDocument();
    const items = within(box).getAllByRole('listitem');
    expect(items).toHaveLength(50);
    const list = within(box).getByRole('list');
    expect(list).toHaveClass('max-h-40', 'overflow-y-auto');
    expect(list).toHaveAttribute('tabindex', '0');
    expect(list).toHaveAccessibleName();
    expect(items[0]).toHaveClass('[overflow-wrap:anywhere]');
  });

  it('se anuncia: la región viva ya existe antes de enviar y luego recibe el título', async () => {
    vi.spyOn(api, 'pasteDeckList').mockResolvedValue(two);
    renderWithProviders(<PasteListView />, 'es');
    const live = screen.getByTestId('paste-skipped-live');
    expect(live).toHaveAttribute('role', 'status');
    expect(live).toBeEmptyDOMElement();
    fireEvent.change(screen.getByLabelText('Tu lista'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ver disponibilidad' }));
    await waitFor(() => expect(live).toHaveTextContent('No pudimos leer 2 líneas'));
    expect(screen.getByTestId('paste-skipped-live')).toBe(live);
  });

  it('«Limpiar» quita el aviso', async () => {
    const { container } = await paste(two);
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    await waitFor(() => expect(warning(container)).toBeNull());
    expect(screen.getByTestId('paste-skipped-live')).toBeEmptyDOMElement();
  });

  it.each<[string, DeckMetaPasteResponse]>([
    ['con 0', { ...pasteResult, skippedLines: [], skippedCount: 0 }],
    ['sin los campos (front antes que back)', pasteResult],
  ])('%s no hay aviso', async (_name, result) => {
    const { container } = await paste(result);
    expect(warning(container)).toBeNull();
    expect(screen.getByTestId('paste-skipped-live')).toBeEmptyDOMElement();
  });
});
