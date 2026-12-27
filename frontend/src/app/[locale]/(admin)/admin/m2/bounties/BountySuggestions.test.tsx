import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import * as sug from '@/lib/api/bounty-suggestions';
import { ApiClientError } from '@/lib/api-client';
import type { BountySuggestionRowDTO, BountySuggestionsResponse } from '@/types/contract';
import es from '../../../../../../../messages/es.json';
import en from '../../../../../../../messages/en.json';
import { BountySuggestions } from './BountySuggestions';
import M2BountiesPage from './page';

/** §BOUNTY-SUGERENCIAS §4 · criterios 6, 7, 8 y 13 (espejo de cliente). Datos inventados. */

vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: true }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

const T = es.admin.m2.bounties.suggestions;

function row(over: Partial<BountySuggestionRowDTO> = {}): BountySuggestionRowDTO {
  return {
    cardId: 'x1',
    finish: 'holofoil',
    name: 'Carta Uno',
    number: '7',
    setName: 'Set de prueba',
    soldPieces: 3,
    onHandQty: 1,
    wishlistCustomers: 0,
    searchPeople: 0,
    marketCents: 10_000,
    marketCapturedDate: '2026-12-20',
    curveQuoteCents: 6_000,
    suggestedPriceCents: 8_000,
    wantedQty: 2,
    priorAcquiredQty: 0,
    ...over,
  };
}

function res(over: Partial<BountySuggestionsResponse> = {}): BountySuggestionsResponse {
  return {
    generatedAt: '2026-12-27T00:00:00.000Z',
    salesWindowDays: 90,
    searchWindowDays: 30,
    sources: { sales: 'ok', wishlist: 'ok', search: 'ok' },
    skipped: { noMarket: 0, ruleAboveMarket: 0, manualBuyPrice: 0 },
    rows: [row()],
    ...over,
  };
}

/** Sirve lista completa o la fila pedida, leyendo SIEMPRE de `state.rows` (el test la puede mover). */
function serve(state: BountySuggestionsResponse) {
  return vi.spyOn(sug, 'getBountySuggestions').mockImplementation(async (one) => ({
    ...state,
    rows: one ? state.rows.filter((r) => r.cardId === one.cardId && r.finish === one.finish) : state.rows,
  }));
}

const rowsShown = () => screen.queryAllByTestId('bounty-suggestion');

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('el bloque: lo que se ve', () => {
  it('cada fila dice el motivo y los tres precios del servidor, con la fecha de Bounties', async () => {
    serve(res({ rows: [row({ wishlistCustomers: 2, searchPeople: 1 })] }));
    renderWithProviders(<BountySuggestions />, 'es');
    const li = await screen.findByTestId('bounty-suggestion');
    expect(li).toHaveTextContent('3 vendidas en 90 días · Te queda 1');
    expect(li).toHaveTextContent('2 clientes la tienen en su lista de deseos');
    expect(li).toHaveTextContent('1 persona la buscó en 30 días');
    expect(li.textContent).toMatch(/Hoy pagas MX\$60\.00 · Mercado MX\$100\.00 \(20 dic\.? 2026\) · Sugerido MX\$80\.00/);
  });

  it('sin fecha se omite el paréntesis, y con 0 en inventario lo dice; en inglés igual', async () => {
    serve(res({ rows: [row({ marketCapturedDate: null, onHandQty: 0, soldPieces: 0 })] }));
    renderWithProviders(<BountySuggestions />, 'en');
    const li = await screen.findByTestId('bounty-suggestion');
    expect(li).toHaveTextContent('No sales in 90 days · None left');
    expect(li).toHaveTextContent('You pay MX$60.00 today · Market MX$100.00 · Suggested MX$80.00');
    expect(li.textContent).not.toContain('()');
    expect(screen.getByText(en.admin.m2.bounties.suggestions.lead)).toBeInTheDocument();
  });

  it('criterio 13: 25 sugeribles ⇒ 20 a la vista, «Ver más (5)» enseña las 5 SIN volver a pedir', async () => {
    const spy = serve(res({ rows: Array.from({ length: 25 }, (_, i) => row({ cardId: `x${i}`, name: `Carta ${i}` })) }));
    renderWithProviders(<BountySuggestions />, 'es');
    await screen.findByText('Carta 0');
    expect(rowsShown()).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Ver más (5)' }));
    expect(rowsShown()).toHaveLength(25);
    expect(screen.queryByRole('button', { name: /Ver más/ })).toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('cargando, vacío y la línea de lo que no se sugiere', async () => {
    serve(res({ rows: [], skipped: { noMarket: 3, ruleAboveMarket: 2, manualBuyPrice: 1 } }));
    renderWithProviders(<BountySuggestions />, 'es');
    expect(screen.getByTestId('suggestions-loading')).toBeInTheDocument();
    expect(await screen.findByText(T.empty)).toBeInTheDocument();
    expect(screen.getByText(/No se sugieren: 3 sin precio de mercado confiable, 2 donde/)).toBeInTheDocument();
  });

  it.each([
    [{ sales: 'error', wishlist: 'ok', search: 'ok' }, T.salesError],
    [{ sales: 'ok', wishlist: 'error', search: 'ok' }, T.demandError],
    [{ sales: 'ok', wishlist: 'ok', search: 'error' }, T.demandError],
    [{ sales: 'ok', wishlist: 'ok', search: 'off' }, T.searchOff],
  ] as const)('aviso de fuente %j', async (sources, text) => {
    serve(res({ sources }));
    renderWithProviders(<BountySuggestions />, 'es');
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('error con «Reintentar», que vuelve a pedir', async () => {
    const spy = vi
      .spyOn(sug, 'getBountySuggestions')
      .mockRejectedValueOnce(new ApiClientError(500, { code: 'INTERNAL', message: 'boom' }))
      .mockResolvedValue(res());
    renderWithProviders(<BountySuggestions />, 'es');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(T.loadError);
    expect(rowsShown()).toHaveLength(0);
    fireEvent.click(within(alert).getByRole('button', { name: es.common.retry }));
    expect(await screen.findByTestId('bounty-suggestion')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('la lista no espera a las sugerencias: petición propia', async () => {
    vi.spyOn(sug, 'getBountySuggestions').mockImplementation(() => new Promise(() => {}));
    vi.spyOn(api, 'getAdminBounties').mockResolvedValue({
      data: [],
      page: 1,
      pageSize: 25,
      total: 0,
      counts: { activa: 0, rebasada: 0, invalida: 0, completada: 0, apagada: 0, despublicada: 0 },
      truncated: false,
    });
    renderWithProviders(<M2BountiesPage />, 'es');
    expect(await screen.findByText(es.admin.m2.bounties.empty.title)).toBeInTheDocument();
    expect(screen.getByTestId('suggestions-loading')).toBeInTheDocument();
  });

  it('paridad es/en de las claves del bloque', () => {
    expect(Object.keys(en.admin.m2.bounties.suggestions).sort()).toEqual(Object.keys(T).sort());
  });
});
