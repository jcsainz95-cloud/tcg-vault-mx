import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, within, waitFor } from '@testing-library/react';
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

  const many = (n: number) =>
    serve(res({ rows: Array.from({ length: n }, (_, i) => row({ cardId: `x${i}`, name: `Carta ${i}` })) }));

  it('criterio 13: 25 sugeribles ⇒ 5 a la vista, «Ver más (20)» enseña el resto SIN volver a pedir', async () => {
    const spy = many(25);
    renderWithProviders(<BountySuggestions />, 'es');
    await screen.findByText('Carta 0');
    expect(rowsShown()).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Ver más (20)' }));
    expect(rowsShown()).toHaveLength(25);
    expect(screen.queryByRole('button', { name: /Ver más/ })).toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('criterio 13: el contador son TODAS las ocultas y cada toque añade 20', async () => {
    const spy = many(50);
    renderWithProviders(<BountySuggestions />, 'es');
    await screen.findByText('Carta 0');
    expect(rowsShown()).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Ver más (45)' }));
    expect(rowsShown()).toHaveLength(25);
    fireEvent.click(screen.getByRole('button', { name: 'Ver más (25)' }));
    expect(rowsShown()).toHaveLength(45);
    fireEvent.click(screen.getByRole('button', { name: 'Ver más (5)' }));
    expect(rowsShown()).toHaveLength(50);
    await new Promise((r) => setTimeout(r, 20));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('cargando, vacío y la línea de lo que no se sugiere', async () => {
    serve(res({ rows: [], skipped: { noMarket: 3, ruleAboveMarket: 2, manualBuyPrice: 1 } }));
    renderWithProviders(<BountySuggestions />, 'es');
    expect(screen.getByTestId('suggestions-loading')).toBeInTheDocument();
    expect(await screen.findByText(T.empty)).toBeInTheDocument();
    expect(screen.getByText(/No se sugieren: 3 sin precio de mercado confiable · 2 donde/)).toBeInTheDocument();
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

  it('dos acabados de la misma carta no comparten el nombre del botón', async () => {
    serve(res({ rows: [row({ finish: 'normal' }), row({ finish: 'reverse_holo' })] }));
    renderWithProviders(<BountySuggestions />, 'es');
    expect(await screen.findByRole('button', { name: 'Crear bounty · Carta Uno #7 · Normal' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear bounty · Carta Uno #7 · Reverse Holo' })).toBeInTheDocument();
  });

  it('paridad es/en de las claves del bloque', () => {
    expect(Object.keys(en.admin.m2.bounties.suggestions).sort()).toEqual(Object.keys(T).sort());
  });
});

// ===========================================================================
// De sugerencia a bounty (§4 pasos 1-4)
// ===========================================================================
function spies(state: BountySuggestionsResponse) {
  const get = serve(state);
  // Lo mínimo de la respuesta del guardado: sin `pricing` no cuenta como respuesta legible.
  const put = vi.spyOn(api, 'putVariantControls').mockResolvedValue({ pricing: {} } as never);
  return { get, put };
}

const tick = () => new Promise((r) => setTimeout(r, 30));

async function openFirst() {
  fireEvent.click(await screen.findByRole('button', { name: /Crear bounty · Carta Uno/ }));
  return screen.findByRole('form', { name: /Carta Uno/ });
}
const confirmButton = () => screen.getByRole('button', { name: T.confirm });
const price = () => screen.getByLabelText(es.admin.m2.bounties.edit.price);
const qty = () => screen.getByLabelText(T.qty);

describe('criterio 8: nada se guarda sin «Confirmar bounty»', () => {
  it('el primer toque re-lee la fila, llena precio y cantidad, pone el foco y NO escribe', async () => {
    const { get, put } = spies(res());
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    expect(get).toHaveBeenLastCalledWith({ cardId: 'x1', finish: 'holofoil' });
    expect(price()).toHaveValue('80');
    expect(price()).toHaveFocus();
    expect(qty()).toHaveValue('2');
    await tick();
    expect(put).not.toHaveBeenCalled();
  });

  it('«Cancelar» y Escape cierran sin escribir y devuelven el foco a «Crear bounty»', async () => {
    const { put } = spies(res());
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.click(screen.getByRole('button', { name: es.common.cancel }));
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.getByRole('button', { name: /Crear bounty · Carta Uno/ })).toHaveFocus();
    await openFirst();
    fireEvent.keyDown(price(), { key: 'Escape' });
    expect(screen.queryByRole('form')).toBeNull();
    expect(put).not.toHaveBeenCalled();
  });
});

describe('criterio 6: el `PUT` lleva SOLO `bounty`, con `targetQty = historial + cantidad`', () => {
  it('historial de 3 y cantidad 2 ⇒ 5, con la nota del historial', async () => {
    const { get, put } = spies(res({ rows: [row({ priorAcquiredQty: 3 })] }));
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    expect(screen.getByText(/Ya compraste 3 con un bounty anterior/)).toBeInTheDocument();
    const before = get.mock.calls.length;
    fireEvent.click(confirmButton());
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]).toEqual(['x1', 'holofoil', { bounty: { enabled: true, priceCents: 8_000, targetQty: 5 } }]);
    expect(await screen.findByText(es.admin.m2.bounties.saved)).toBeInTheDocument();
    // una relectura de ESA fila antes de guardar y la lista completa después
    expect(get.mock.calls.slice(before)).toEqual([[{ cardId: 'x1', finish: 'holofoil' }], []]);
  });

  it('precio y cantidad editados viajan en centavos; doble toque = un solo `PUT`', async () => {
    const { put } = spies(res());
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.change(price(), { target: { value: '90.5' } });
    fireEvent.change(qty(), { target: { value: '4' } });
    const button = confirmButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    await tick();
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][2]).toEqual({ bounty: { enabled: true, priceCents: 9_050, targetQty: 4 } });
  });
});

describe('§4 paso 4: el precio frente a la tarifa y al mercado', () => {
  it('menor o igual a la tarifa apaga el botón; mayor que el mercado se permite con su aviso', async () => {
    spies(res());
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.change(price(), { target: { value: '60' } });
    expect(confirmButton()).toBeDisabled();
    expect(price()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(price(), { target: { value: '60.01' } });
    expect(confirmButton()).toBeEnabled();
    fireEvent.change(price(), { target: { value: '120' } });
    expect(confirmButton()).toBeEnabled();
    expect(screen.getByText('Pagarás como máximo MX$100.00, el precio de mercado.')).toBeInTheDocument();
    fireEvent.change(qty(), { target: { value: '0' } });
    expect(confirmButton()).toBeDisabled();
  });
});

const kept = (price: string, suggested: string) =>
  T.changedKept.replace('{price}', price).replace('{suggested}', suggested);

describe('criterios 7 y 18: cambió algo entre abrir y confirmar ⇒ cero `PUT` y aviso', () => {
  it.each(['curveQuoteCents', 'marketCents', 'onHandQty', 'priorAcquiredQty'] as const)(
    '%s, con precio escrito: se conserva, `changedKept`, y el toque siguiente manda ESE precio',
    async (field) => {
      const state = res();
      const { put } = spies(state);
      renderWithProviders(<BountySuggestions />, 'es');
      await openFirst();
      fireEvent.change(price(), { target: { value: '95' } });
      fireEvent.change(qty(), { target: { value: '4' } });
      state.rows = [{ ...state.rows[0], [field]: state.rows[0][field] + 1, suggestedPriceCents: 8_100 }];
      fireEvent.click(confirmButton());
      expect(await screen.findByText(kept('MX$95.00', 'MX$81.00'))).toBeInTheDocument();
      expect(screen.queryByText(T.changed)).toBeNull();
      expect(put).not.toHaveBeenCalled();
      expect(price()).toHaveValue('95');
      expect(qty()).toHaveValue('4');
      // Otro toque, sobre lo nuevo, sí guarda: nunca solo.
      await tick();
      expect(put).not.toHaveBeenCalled();
      fireEvent.click(confirmButton());
      await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
      expect(put.mock.calls[0][2].bounty).toMatchObject({ priceCents: 9_500 });
    },
  );

  it.each(['curveQuoteCents', 'marketCents', 'onHandQty', 'priorAcquiredQty'] as const)(
    '%s, sin tocar el precio: pasa al sugerido nuevo con `changed`',
    async (field) => {
      const state = res();
      const { put } = spies(state);
      renderWithProviders(<BountySuggestions />, 'es');
      await openFirst();
      // La cantidad no es el precio: tocarla no lo convierte en «escrito».
      fireEvent.change(qty(), { target: { value: '4' } });
      state.rows = [{ ...state.rows[0], [field]: state.rows[0][field] + 1, suggestedPriceCents: 8_100 }];
      fireEvent.click(confirmButton());
      expect(await screen.findByText(T.changed)).toBeInTheDocument();
      expect(price()).toHaveValue('81');
      await tick();
      expect(put).not.toHaveBeenCalled();
      fireEvent.click(confirmButton());
      await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
      expect(put.mock.calls[0][2].bounty).toMatchObject({ priceCents: 8_100 });
    },
  );

  it('pinta lo nuevo en la fila', async () => {
    const state = res();
    spies(state);
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    state.rows = [row({ onHandQty: 0, marketCents: 11_000 })];
    fireEvent.click(confirmButton());
    // El sugerido no se movió: `changedSame` (criterio 22).
    await screen.findByText(T.changedSame);
    const li = screen.getByTestId('bounty-suggestion');
    expect(li).toHaveTextContent('No te queda ninguna');
    expect(li).toHaveTextContent('Mercado MX$110.00');
  });

  it('la fila ya no viene al confirmar: no guarda, avisa y recarga', async () => {
    const state = res();
    const { get, put } = spies(state);
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    state.rows = [];
    fireEvent.click(confirmButton());
    expect(await screen.findByText(T.gone)).toBeInTheDocument();
    expect(await screen.findByText(T.empty)).toBeInTheDocument();
    expect(get).toHaveBeenLastCalledWith();
    expect(put).not.toHaveBeenCalled();
  });

  it('la fila ya no viene al abrir: avisa y no hay formulario', async () => {
    const state = res();
    const { put } = spies(state);
    renderWithProviders(<BountySuggestions />, 'es');
    await screen.findByTestId('bounty-suggestion');
    state.rows = [];
    fireEvent.click(screen.getByRole('button', { name: /Crear bounty/ }));
    expect(await screen.findByText(T.gone)).toBeInTheDocument();
    expect(screen.queryByRole('form')).toBeNull();
    expect(put).not.toHaveBeenCalled();
  });

  it('si la relectura al confirmar falla, no guarda', async () => {
    const state = res();
    const { get, put } = spies(state);
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    get.mockRejectedValueOnce(new ApiClientError(500, { code: 'INTERNAL', message: 'boom' }));
    fireEvent.click(confirmButton());
    expect(await screen.findByTestId('suggestion-notice')).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  });

  it('`422 BOUNTY_BELOW_RULE`: avisa, recarga y no reenvía', async () => {
    const state = res();
    const { put } = spies(state);
    put.mockRejectedValue(
      new ApiClientError(422, { code: 'BOUNTY_BELOW_RULE', message: 'x', details: { curveQuoteCents: 8_500 } }),
    );
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.click(confirmButton());
    expect(
      await screen.findByText(es.error.BOUNTY_BELOW_RULE.replace('{suggested}', 'MX$85.00')),
    ).toBeInTheDocument();
    await tick();
    expect(put).toHaveBeenCalledTimes(1);
  });
  function rejectOnceMovingRate(state: BountySuggestionsResponse) {
    const { put } = spies(state);
    put.mockImplementationOnce(async () => {
      state.rows = [row({ curveQuoteCents: 8_500, suggestedPriceCents: 9_300 })];
      throw new ApiClientError(422, { code: 'BOUNTY_BELOW_RULE', message: 'x', details: { curveQuoteCents: 8_500 } });
    });
    return put;
  }
  const belowRule = es.error.BOUNTY_BELOW_RULE.replace('{suggested}', 'MX$85.00');

  it('`BOUNTY_BELOW_RULE` con precio escrito: se conserva con `changedKept` y el toque siguiente lo manda', async () => {
    const put = rejectOnceMovingRate(res());
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.change(price(), { target: { value: '90' } });
    fireEvent.click(confirmButton());
    expect(await screen.findByText(belowRule)).toBeInTheDocument();
    expect(screen.getByText(kept('MX$90.00', 'MX$93.00'))).toBeInTheDocument();
    expect(price()).toHaveValue('90');
    await tick();
    expect(put).toHaveBeenCalledTimes(1);
    fireEvent.click(confirmButton());
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(put.mock.calls[1][2].bounty).toMatchObject({ priceCents: 9_000 });
  });

  it('`BOUNTY_BELOW_RULE` sin tocar el precio: pasa al sugerido nuevo con `changed`', async () => {
    const put = rejectOnceMovingRate(res());
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.click(confirmButton());
    expect(await screen.findByText(belowRule)).toBeInTheDocument();
    expect(screen.getByText(T.changed)).toBeInTheDocument();
    expect(price()).toHaveValue('93');
    await tick();
    expect(put).toHaveBeenCalledTimes(1);
  });

  const keptLow = (typed: string, rate: string, suggested: string) =>
    T.changedKeptLow.replace('{price}', typed).replace('{rate}', rate).replace('{suggested}', suggested);
  const anyNotice = () => screen.queryAllByTestId('suggestion-notice');

  it.each([
    ['65', 'MX$65.00'],
    ['70', 'MX$70.00'],
  ])('criterio 18: precio escrito %s que no supera la nueva tarifa ⇒ `changedKeptLow` y botón apagado', async (typed, shown) => {
    const state = res();
    const { put } = spies(state);
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.change(price(), { target: { value: typed } });
    state.rows = [row({ curveQuoteCents: 7_000, suggestedPriceCents: 8_500 })];
    fireEvent.click(confirmButton());
    expect(await screen.findByText(keptLow(shown, 'MX$70.00', 'MX$85.00'))).toBeInTheDocument();
    expect(anyNotice()).toHaveLength(1);
    expect(price()).toHaveValue(typed);
    expect(confirmButton()).toBeDisabled();
    await tick();
    expect(put).not.toHaveBeenCalled();
    // Con uno mayor que la tarifa, el botón vuelve y el toque siguiente manda ese.
    fireEvent.change(price(), { target: { value: '75' } });
    expect(anyNotice()).toHaveLength(0);
    expect(confirmButton()).toBeEnabled();
    fireEvent.click(confirmButton());
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][2].bounty).toMatchObject({ priceCents: 7_500 });
  });

  it('criterio 18: tras el rechazo, si el precio escrito no supera la tarifa: rechazo + `changedKeptLow`', async () => {
    const put = rejectOnceMovingRate(res());
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.change(price(), { target: { value: '82' } });
    fireEvent.click(confirmButton());
    expect(await screen.findByText(keptLow('MX$82.00', 'MX$85.00', 'MX$93.00'))).toBeInTheDocument();
    expect(screen.getByText(belowRule)).toBeInTheDocument();
    expect(anyNotice()).toHaveLength(2);
    expect(price()).toHaveValue('82');
    expect(confirmButton()).toBeDisabled();
    await tick();
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('criterio 18: escribir la cantidad NO quita los avisos; escribir el precio quita los dos', async () => {
    rejectOnceMovingRate(res());
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.change(price(), { target: { value: '90' } });
    fireEvent.click(confirmButton());
    await screen.findByText(belowRule);
    fireEvent.change(qty(), { target: { value: '4' } });
    expect(anyNotice()).toHaveLength(2);
    price().focus();
    fireEvent.change(price(), { target: { value: '91' } });
    expect(anyNotice()).toHaveLength(0);
    expect(price()).toHaveFocus();
  });

  it.each([
    ['sin tocar (`changed`)', null],
    ['escrito (`changedKept`)', '95'],
  ])('criterio 18: con el precio %s, escribirlo quita el aviso de cambio', async (_name, typed) => {
    const state = res();
    spies(state);
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    if (typed) fireEvent.change(price(), { target: { value: typed } });
    state.rows = [row({ onHandQty: 0 })];
    fireEvent.click(confirmButton());
    await screen.findByTestId('suggestion-notice');
    fireEvent.change(qty(), { target: { value: '4' } });
    expect(anyNotice()).toHaveLength(1);
    fireEvent.change(price(), { target: { value: '99' } });
    expect(anyNotice()).toHaveLength(0);
  });

});

// ===========================================================================
// Enmienda 3 (§4): guardado sin respuesta, `gone`, enlace a la lista y textos (criterios 19, 20 y 22)
// ===========================================================================
const SAVE_UNKNOWN =
  'No llegó respuesta al guardar: no se sabe si el bounty se creó. Revisa la lista de bounties antes de intentarlo otra vez.';
const GONE = 'Esta carta ya no se sugiere. Revisa en la lista de bounties si ya tiene uno.';
const CHANGED_SAME = 'Cambiaron las cifras de esta carta; el sugerido sigue igual. Revísalas y confirma otra vez.';

const emptyList = () => ({
  data: [],
  page: 1,
  pageSize: 25,
  total: 0,
  counts: { activa: 0, rebasada: 0, invalida: 0, completada: 0, apagada: 0, despublicada: 0 },
  truncated: false,
});

/** La página entera (bloque + lista), con la lista espiada para contar sus lecturas. */
async function renderPage(state: BountySuggestionsResponse) {
  const { get, put } = spies(state);
  const list = vi.spyOn(api, 'getAdminBounties').mockImplementation(async () => emptyList());
  renderWithProviders(<M2BountiesPage />, 'es');
  await screen.findByText(es.admin.m2.bounties.empty.title);
  return { get, put, list };
}

/** El aviso fuera de la fila: recibe el foco. */
async function outsideNotice(text: string) {
  const el = await screen.findByText(text);
  await waitFor(() => expect(document.activeElement).toContainElement(el));
  return el;
}

describe('criterio 19: guardado sin respuesta ⇒ resultado desconocido', () => {
  it.each([
    ['respuesta perdida (error de red)', () => new TypeError('Failed to fetch')],
    ['`500`', () => new ApiClientError(500, { code: 'INTERNAL', message: 'boom' })],
    ['`502` sin cuerpo del contrato', () => new ApiClientError(502, { code: 'INTERNAL', message: 'Unexpected error' })],
  ])('%s con el `PUT` aplicado: `saveUnknown` fuera de la fila, un solo `PUT`, recarga ambas', async (_n, fail) => {
    const state = res();
    const { get, put, list } = await renderPage(state);
    put.mockImplementation(async () => {
      state.rows = []; // el servidor SÍ lo aplicó: la carta deja de sugerirse
      throw fail();
    });
    await openFirst();
    const lists = list.mock.calls.length;
    const gets = get.mock.calls.length;
    fireEvent.click(confirmButton());
    await outsideNotice(SAVE_UNKNOWN);
    expect(screen.queryByRole('form')).toBeNull();
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(lists));
    await waitFor(() => expect(get.mock.calls.slice(gets)).toContainEqual([]));
    await screen.findByText(T.empty);
    await tick();
    expect(put).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/No se creó nada/)).toBeNull();
    expect(screen.getByText(SAVE_UNKNOWN)).toBeInTheDocument();
  });

  it('un `2xx` sin la respuesta del guardado (cuerpo ilegible) tampoco se da por guardado', async () => {
    const { put } = spies(res());
    put.mockResolvedValue({} as never);
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.click(confirmButton());
    expect(await screen.findByText(SAVE_UNKNOWN)).toBeInTheDocument();
    expect(screen.queryByText(es.admin.m2.bounties.saved)).toBeNull();
    expect(screen.queryByRole('form')).toBeNull();
  });

  it.each([409, 422, 403])('un `%i` se queda en la fila, sin `saveUnknown`', async (status) => {
    const { put } = spies(res());
    put.mockRejectedValue(new ApiClientError(status, { code: 'FINISH_NOT_AVAILABLE', message: 'x' }));
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.click(confirmButton());
    const form = screen.getByRole('form');
    expect(await within(form).findByText(es.error.FINISH_NOT_AVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(SAVE_UNKNOWN)).toBeNull();
    expect(put).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['al abrir', false],
    ['al confirmar', true],
  ])('`gone` %s: texto nuevo y recarga sugerencias Y lista', async (_n, atConfirm) => {
    const state = res();
    const { get, put, list } = await renderPage(state);
    await screen.findByTestId('bounty-suggestion');
    if (atConfirm) await openFirst();
    state.rows = [];
    const lists = list.mock.calls.length;
    fireEvent.click(atConfirm ? confirmButton() : screen.getByRole('button', { name: /Crear bounty/ }));
    await outsideNotice(GONE);
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(lists));
    await waitFor(() => expect(get).toHaveBeenLastCalledWith());
    expect(put).not.toHaveBeenCalled();
  });
});

describe('criterio 20: «Ir a tus bounties»', () => {
  const link = () => screen.getByRole('link', { name: 'Ir a tus bounties' });

  it.each([
    ['cargando', () => new Promise<BountySuggestionsResponse>(() => {})],
    ['con error', () => Promise.reject(new ApiClientError(500, { code: 'INTERNAL', message: 'boom' }))],
    ['vacío', () => Promise.resolve(res({ rows: [] }))],
    ['con filas', () => Promise.resolve(res())],
  ])('está siempre (%s)', async (_n, impl) => {
    vi.spyOn(sug, 'getBountySuggestions').mockImplementation(impl);
    renderWithProviders(<BountySuggestions />, 'es');
    await tick();
    expect(link()).toBeInTheDocument();
  });

  it('al activarlo baja a los filtros de la lista y les da el foco', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await renderPage(res());
    fireEvent.click(link());
    const target = document.activeElement as HTMLElement;
    expect(target).toHaveAttribute('id', link().getAttribute('href')!.slice(1));
    expect(target).toContainElement(screen.getByLabelText(es.admin.m2.bounties.filters.searchLabel));
    expect(target).toContainElement(screen.getByLabelText(es.admin.m2.bounties.sort.label));
    expect(target).toContainElement(screen.getByRole('button', { name: /REBASAD/i }));
    expect(scroll.mock.contexts).toContain(target);
  });
});

describe('criterio 22: los textos dicen lo que pasó', () => {
  it('sugerido igual ⇒ `changedSame` (sin tocar el precio), nunca `changed`', async () => {
    const state = res();
    const { put } = spies(state);
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    state.rows = [row({ onHandQty: 0 })];
    fireEvent.click(confirmButton());
    expect(await screen.findByText(CHANGED_SAME)).toBeInTheDocument();
    expect(screen.queryByText(T.changed)).toBeNull();
    expect(price()).toHaveValue('80');
    expect(put).not.toHaveBeenCalled();
  });

  it.each([
    [{ noMarket: 3, ruleAboveMarket: 0, manualBuyPrice: 0 }, 'No se sugieren: 3 sin precio de mercado confiable.'],
    [{ noMarket: 0, ruleAboveMarket: 2, manualBuyPrice: 0 }, 'No se sugieren: 2 donde tu tarifa ya paga el mercado o más.'],
    [
      { noMarket: 1, ruleAboveMarket: 0, manualBuyPrice: 4 },
      'No se sugieren: 1 sin precio de mercado confiable · 4 con precio de compra puesto por ti.',
    ],
    [
      { noMarket: 3, ruleAboveMarket: 2, manualBuyPrice: 1 },
      'No se sugieren: 3 sin precio de mercado confiable · 2 donde tu tarifa ya paga el mercado o más · 1 con precio de compra puesto por ti.',
    ],
  ])('omitidas sin ceros %j', async (skipped, text) => {
    serve(res({ skipped }));
    renderWithProviders(<BountySuggestions />, 'es');
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('con los tres en 0 no hay línea de omitidas', async () => {
    serve(res());
    renderWithProviders(<BountySuggestions />, 'es');
    await screen.findByTestId('bounty-suggestion');
    expect(screen.queryByText(/No se sugieren/)).toBeNull();
  });

  it('`BOUNTY_BELOW_RULE` sin cifras nuevas: sale SOLO el rechazo', async () => {
    const { put } = spies(res());
    put.mockRejectedValue(
      new ApiClientError(422, { code: 'BOUNTY_BELOW_RULE', message: 'x', details: { curveQuoteCents: 8_500 } }),
    );
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.click(confirmButton());
    await screen.findByText('Un bounty tiene que pagar más que la tarifa vigente (MX$85.00).');
    await tick();
    expect(screen.queryByText(/Cambiaron las cifras/)).toBeNull();
    expect(price()).toHaveValue('80');
    expect(put).toHaveBeenCalledTimes(1);
  });
});

describe('BS-Q5: cada aviso se anuncia una vez', () => {
  /** El que recibe el foco se nombra con el texto del aviso y no lleva dentro ninguna región viva. */
  function expectSingle(texts: string[]) {
    const target = document.activeElement as HTMLElement;
    expect(target).not.toBe(document.body);
    expect(target.querySelector('[role="alert"],[role="status"],[aria-live]')).toBeNull();
    expect(target.closest('[role="alert"],[role="status"],[aria-live]')).toBeNull();
    expect(target).toHaveAccessibleName(texts.join(' '));
  }

  it('en la fila: rechazo + `changedKept`', async () => {
    const state = res();
    const { put } = spies(state);
    put.mockImplementationOnce(async () => {
      state.rows = [row({ curveQuoteCents: 8_500, suggestedPriceCents: 9_300 })];
      throw new ApiClientError(422, { code: 'BOUNTY_BELOW_RULE', message: 'x', details: { curveQuoteCents: 8_500 } });
    });
    renderWithProviders(<BountySuggestions />, 'es');
    await openFirst();
    fireEvent.change(price(), { target: { value: '90' } });
    fireEvent.click(confirmButton());
    const rejected = es.error.BOUNTY_BELOW_RULE.replace('{suggested}', 'MX$85.00');
    const keptText = T.changedKept.replace('{price}', 'MX$90.00').replace('{suggested}', 'MX$93.00');
    await screen.findByText(rejected);
    await waitFor(() => expectSingle([rejected, keptText]));
  });

  it('fuera de la fila: `gone`', async () => {
    const state = res();
    spies(state);
    renderWithProviders(<BountySuggestions />, 'es');
    await screen.findByTestId('bounty-suggestion');
    state.rows = [];
    fireEvent.click(screen.getByRole('button', { name: /Crear bounty/ }));
    await screen.findByText(GONE);
    await waitFor(() => expectSingle([GONE]));
  });
});
