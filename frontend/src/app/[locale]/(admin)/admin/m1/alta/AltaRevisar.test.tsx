import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { renderWithProviders } from '@/test/render';
import { RoleProvider } from '@/lib/role';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import * as alta from '@/lib/api/inventory-alta';
import { AltaView } from './AltaView';
import { lotCardOf, newLine, type LotLine, type LotState } from './lot';
import { LOT_KEY_PREFIX, lotStore, resetLotStoresForTests } from './lot-store';
import { CARD_A, CARD_B, CARD_C, fakeServer, previewCardOf, type FakeOpts } from './testkit';

const mount = () =>
  renderWithProviders(
    <RoleProvider>
      <AltaView />
    </RoleProvider>,
  );
const stored = () => JSON.parse(window.localStorage.getItem(`${LOT_KEY_PREFIX}anon`)!) as LotState;

const line = (card = CARD_A, patch: Partial<LotLine> = {}): LotLine => ({
  ...newLine(lotCardOf(card)),
  versionState: 'set',
  version: { finish: card === CARD_B ? 'normal' : 'holofoil' },
  ...patch,
});
function seed(lines: LotLine[], patch: Partial<LotState> = {}) {
  lotStore('anon').update((s) => ({ ...s, lines, step: 'revisar', ...patch }));
  resetLotStoresForTests();
}
function arrange(lines: LotLine[], opts: FakeOpts = {}, patch: Partial<LotState> = {}) {
  const srv = fakeServer(opts);
  vi.spyOn(api, 'getLocations').mockResolvedValue([{ id: 'loc-1', label: 'Ubicación 1' }] as never);
  seed(lines, patch);
  return srv;
}
const submit = () => screen.getByRole('button', { name: /^Subir \d+ piezas?$/ });
const ready = () => waitFor(() => expect(screen.queryByText('Cargando los datos de las cartas…')).not.toBeInTheDocument());
const checkFirst = () => screen.queryByRole('region', { name: 'Revisa primero' });

beforeEach(() => {
  window.localStorage.clear();
  resetLotStoresForTests();
});
afterEach(() => vi.restoreAllMocks());

describe('§ALTA-LOTE «Revisar»', () => {
  it('criterio 11 · con versión o costo faltante «Subir» va apagado y no sale ninguna petición que escriba', async () => {
    const srv = arrange([line(CARD_B, { versionState: 'pick', version: null }), line(CARD_A, { costTouched: true, cost: '' })]);
    const single = vi.spyOn(api, 'createInventoryItem');
    mount();
    await ready();
    expect(within(checkFirst()!).getByText('Elige qué versión es: Carta B tiene No holo, Reverse normal, Poké Ball, Master Ball.')).toBeInTheDocument();
    expect(within(checkFirst()!).getByText('Falta lo que pagaste.')).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    expect(screen.getByText('Completa lo que está en rojo para poder subir.')).toBeInTheDocument();
    expect(srv.post).not.toHaveBeenCalled();
    expect(single).not.toHaveBeenCalled();
  });

  it('completar la línea la baja a «Listas para subir»; súper-admin ve «se venderán en» antes del freno', async () => {
    arrange([line(CARD_B, { versionState: 'pick', version: null, qty: 2 })]);
    const user = userEvent.setup();
    mount();
    await ready();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Versión' }), 'Poké Ball');
    await user.tab();
    await user.tab();
    await user.click(screen.getByRole('heading', { name: /Listas para subir/ }));
    await waitFor(() => expect(checkFirst()).not.toBeInTheDocument());
    const summary = within(screen.getByTestId('lot-summary'));
    expect(summary.getByText('MX$222.22')).toBeInTheDocument();
    expect(summary.getByText('MX$469.12')).toBeInTheDocument();
    expect(summary.getByText('Antes del freno por costo')).toBeInTheDocument();
    expect(submit()).toBeEnabled();
    expect(screen.getByText('Aún no se ha subido nada. Al subirlas quedan a la venta.')).toBeInTheDocument();
  });

  it('operador · sin «se venderán en», «Se venderá en» ni montos del servidor; ve «pagaste» con lo suyo', async () => {
    arrange([line(CARD_A, { costTouched: true, cost: '50', qty: 2 })], { operator: true });
    const { container } = mount();
    await ready();
    expect(within(screen.getByTestId('lot-summary')).getByText('MX$100.00')).toBeInTheDocument();
    expect(screen.queryByText('se venderán en')).not.toBeInTheDocument();
    expect(screen.queryByText('Se venderá en')).not.toBeInTheDocument();
    expect(screen.queryByText('Antes del freno por costo')).not.toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/234\.56|469\.12|111\.11|MX\$0\.00/);
    expect(window.localStorage.getItem(`${LOT_KEY_PREFIX}anon`)).not.toMatch(/23456|11111|PriceCents|buySuggested/);
  });

  it('criterio 15 · aportación: costo apagado, «pagaste» —, % del servidor, y se manda el % SIN costo', async () => {
    const srv = arrange([line(CARD_A, { costTouched: true, cost: '99' })]);
    const user = userEvent.setup();
    mount();
    await ready();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Las conseguiste por' }), 'aportacion_en_especie');
    expect(screen.getByRole('textbox', { name: '% aportación en especie' })).toHaveValue('65');
    expect(screen.getByRole('textbox', { name: 'Costo por pieza' })).toBeDisabled();
    expect(within(screen.getByTestId('lot-summary')).getByText('—')).toBeInTheDocument();
    await user.click(submit());
    await screen.findByRole('heading', { name: '1 pieza en tu inventario' });
    const item = srv.post.mock.calls[0][0].items[0];
    expect(item.acquisitionType).toBe('aportacion_en_especie');
    expect(item.acquisitionPct).toBe(65);
    expect(item).not.toHaveProperty('acquisitionCostCents');
  });

  it('sin precio: en compra sube y avisa; en aportación esa línea se queda y las demás suben', async () => {
    const unpriced = (id: string) => {
      const c = previewCardOf(id);
      if (id !== 'c3') return c;
      return { ...c, versions: c.versions!.map((v) => ({ ...v, unavailableReason: 'no_market' as const, previewPriceCents: null, buySuggestedCents: null })) };
    };
    const srv = arrange([line(CARD_A), line(CARD_C, { costTouched: true, cost: '5' })], { preview: unpriced });
    const user = userEvent.setup();
    mount();
    await ready();
    expect(screen.getByText('Sin precio de mercado: entra al inventario, pero no queda a la venta hasta que lo tenga')).toBeInTheDocument();
    expect(screen.getByText('1 pieza sin precio')).toBeInTheDocument();
    expect(submit()).toHaveTextContent('Subir 2 piezas');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Las conseguiste por' }), 'aportacion_en_especie');
    expect(screen.getByText('Sin precio de mercado: no puede subir')).toBeInTheDocument();
    expect(submit()).toHaveTextContent('Subir 1 pieza');
    await user.click(submit());
    await screen.findByRole('heading', { name: '1 pieza en tu inventario' });
    expect(srv.post.mock.calls[0][0].items.map((i) => i.cardId)).toEqual(['c1']);
    expect(screen.getByText('1 línea sigue en tu lote: no se subió.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Armar otro lote' }));
    expect(stored().lines.map((l) => l.card.id)).toEqual(['c3']);
  });

  it('el cuerpo lleva idioma, liga, patrón, ubicación y costo en centavos; el regalo es 0', async () => {
    const srv = arrange([
      line(CARD_B, { version: { finish: 'reverse_holo', pattern: 'poke_ball' }, language: 'es', costTouched: true, cost: '12.34', qty: 3 }),
      line(CARD_B, { version: { finish: 'reverse_holo' }, gift: true }),
    ]);
    const user = userEvent.setup();
    mount();
    await ready();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ubicación' }), 'loc-1');
    await user.click(submit());
    await screen.findByRole('heading', { name: '4 piezas en tu inventario' });
    expect(srv.post.mock.calls[0][0].items).toEqual([
      { cardId: 'c2', productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', language: 'es', pattern: 'poke_ball', locationId: 'loc-1', acquisitionType: 'compra', acquisitionCostCents: 1234, qty: 3 },
      { cardId: 'c2', productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', pattern: null, locationId: 'loc-1', acquisitionType: 'compra', acquisitionCostCents: 0, qty: 1 },
    ]);
    const list = screen.getByRole('list', { name: 'Piezas subidas' });
    expect(within(list).getByText(/INV-000101 a INV-000103/)).toBeInTheDocument();
    expect(within(list).getByText(/Español, Poké Ball/)).toBeInTheDocument();
    expect(within(list).getAllByText('A la venta')).toHaveLength(2);
  });

  it('posible repetida: avisa sin bloquear; «Es otra» se recuerda y «Es la misma» quita la línea', async () => {
    const dup = (id: string) => {
      const c = previewCardOf(id);
      return { ...c, versions: c.versions!.map((v) => ({ ...v, recentPurchaseDaysAgo: 3 })) };
    };
    arrange([line(CARD_A), line(CARD_C)], { preview: dup });
    const user = userEvent.setup();
    mount();
    await ready();
    expect(screen.getAllByText('Posible repetida: hace 3 días entró una igual por una compra a cliente.')).toHaveLength(2);
    expect(submit()).toBeEnabled();
    await user.click(screen.getAllByRole('button', { name: 'Es otra, déjala' })[0]);
    expect(stored().lines[0].keepDuplicate).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Es la misma, quítala' }));
    expect(stored().lines.map((l) => l.card.id)).toEqual(['c1']);
  });

  it('«Listo» con una falla: nombre, motivo y «Corregir»; no hay «Armar otro lote»; «Vaciar lote» pide confirmación', async () => {
    const srv = arrange([line(CARD_A), line(CARD_C)]);
    srv.post.mockImplementation(async (body) => ({
      batchKey: body.batchKey,
      results: [
        { index: 0, ok: true, folios: ['INV-000001'], inventoryItemIds: ['x'], published: false, publishedCount: 0, unpublishedReason: 'price_pending' },
        { index: 1, ok: false, error: { code: 'PRICE_PENDING', message: 'x' } },
      ],
    }));
    const user = userEvent.setup();
    mount();
    await ready();
    await user.click(submit());
    await screen.findByRole('heading', { name: '1 pieza en tu inventario' });
    expect(screen.getByText('En inventario, sin publicar: aún no tiene precio de mercado')).toBeInTheDocument();
    const failures = within(screen.getByRole('alert'));
    expect(failures.getByText('Carta C')).toBeInTheDocument();
    expect(failures.getByText(/No subió: Esta carta aún no tiene precio de referencia/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Armar otro lote' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Vaciar lote' }));
    expect(stored().lines).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Corregir Carta C' }));
    expect(stored().step).toBe('revisar');
    expect(await screen.findByText(/No subió:/)).toBeInTheDocument();
  });

  it('criterio 22 · `removed` tiene texto propio: se retiró o se dio de baja', async () => {
    const srv = arrange([line(CARD_A)]);
    srv.post.mockImplementation(async (body) => ({
      batchKey: body.batchKey,
      results: [{ index: 0, ok: true, folios: ['INV-000001'], inventoryItemIds: ['x'], published: false, publishedCount: 0, unpublishedReason: 'removed' }],
    }));
    const user = userEvent.setup();
    mount();
    await ready();
    await user.click(submit());
    expect(await screen.findByText('En inventario, sin publicar: se retiró o se dio de baja')).toBeInTheDocument();
  });

  it('subiendo: progreso, controles apagados y sin doble toque; la respuesta llega por «sin respuesta» con la misma llave', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const srv = arrange([line(CARD_A, { qty: 2 })]);
    srv.post.mockImplementation(async (body) => {
      await gate;
      return { batchKey: body.batchKey, results: [{ index: 0, ok: true, folios: ['INV-000001', 'INV-000002'], inventoryItemIds: [], published: true, publishedCount: 2 }] };
    });
    const user = userEvent.setup();
    mount();
    await ready();
    await user.dblClick(submit());
    expect(screen.getByText('Subiendo 0 de 2 piezas')).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Agregar más' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Sumar una copia' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Vaciar lote' })).toBeDisabled();
    release();
    await screen.findByRole('heading', { name: '2 piezas en tu inventario' });
    expect(srv.post).toHaveBeenCalledTimes(1);
  });

  it('criterio 12/13 · recargar con una tanda en vuelo consulta AL-24 y no reenvía si ya entró', async () => {
    const lines = [line(CARD_A, { qty: 2 })];
    const body = { batchKey: 'k-1', items: [{ cardId: 'c1', productType: 'raw' as const, acquisitionType: 'compra' as const, acquisitionCostCents: 100, qty: 2 }] };
    const srv = arrange(lines, {}, {
      job: { lineIds: [lines[0].id], templates: {}, labels: {}, total: 2, done: 0, isolate: [], touchedAt: Date.now() },
      inflight: { batchKey: 'k-1', body, lineIds: [lines[0].id], attempts: 1, lastSentAt: Date.now(), unansweredAt: null },
    });
    const get = vi.spyOn(alta, 'getAltaBatch').mockResolvedValue({ batchKey: 'k-1', results: [{ index: 0, ok: true, folios: ['INV-000001', 'INV-000002'], inventoryItemIds: [], published: true, publishedCount: 2 }] });
    mount();
    await screen.findByRole('heading', { name: '2 piezas en tu inventario' });
    expect(get).toHaveBeenCalledWith('k-1');
    expect(srv.post).not.toHaveBeenCalled();
  });

  it('error de consulta: «Reintentar» y «Subir» apagado', async () => {
    const srv = arrange([line(CARD_A)]);
    srv.preview.mockRejectedValueOnce(new ApiClientError(503, { code: 'INTERNAL', message: 'x' }));
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText('No pudimos cargar los datos de las cartas.')).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await ready();
    await waitFor(() => expect(submit()).toBeEnabled());
  });

  it('ubicación opcional: «Sin ubicación» visible ⇒ ninguna línea lleva `locationId`', async () => {
    const srv = arrange([line(CARD_A), line(CARD_C)]);
    const user = userEvent.setup();
    mount();
    await ready();
    const select = screen.getByRole('combobox', { name: 'Ubicación' }) as HTMLSelectElement;
    await within(select).findByRole('option', { name: 'Ubicación 1' });
    expect(select.options[select.selectedIndex].textContent).toBe('Sin ubicación');
    await user.click(submit());
    await screen.findByRole('heading', { name: '2 piezas en tu inventario' });
    for (const item of srv.post.mock.calls[0][0].items) expect(item.locationId).toBeUndefined();
  });

  it('el alta por lote refresca el inventario y «Listas para publicar»', async () => {
    arrange([line(CARD_A)]);
    const spy = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    const user = userEvent.setup();
    mount();
    await ready();
    await user.click(submit());
    await screen.findByRole('heading', { name: '1 pieza en tu inventario' });
    for (const key of ['admin-inventory', 'pending-publish', 'variant-pieces']) expect(spy).toHaveBeenCalledWith({ queryKey: [key] });
  });

  it('«Las conseguiste por» ofrece solo Compra y Aportación (⛔ buylist: es la conversión de M5); de fábrica, Compra', async () => {
    arrange([line(CARD_A)]);
    mount();
    await ready();
    const select = screen.getByRole('combobox', { name: 'Las conseguiste por' });
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Compra', 'Aportación']);
    expect(select).toHaveValue('compra');
  });
});

/** §CONSOLAS-ANCLA «Alta por lote»: la tabla por rol (criterio 14). El navegador solo pinta lo del servidor. */
describe('§CONSOLAS-ANCLA «Alta por lote» sin precio comprobado', () => {
  const NOTE = 'Sin precio comprobado hoy: escribe lo que pagaste.';
  const noAnchor = (suggested: number | null) => (id: string) => {
    const c = previewCardOf(id);
    return { ...c, versions: c.versions!.map((v) => ({ ...v, buySuggestedCents: suggested, buyNoVerifiedPrice: true as const })) };
  };
  const field = () => screen.getByRole('textbox', { name: 'Costo por pieza' }) as HTMLInputElement;
  const stored = () => window.localStorage.getItem(`${LOT_KEY_PREFIX}anon`)!;

  it('súper-admin sin a mano: vacío, «falta», la nota y «Subir» apagado; teclear 400 ⇒ se crea con 40000', async () => {
    const srv = arrange([line(CARD_A)], { preview: noAnchor(null) });
    const user = userEvent.setup();
    mount();
    await ready();
    expect(field().value).toBe('');
    expect(screen.getByText('falta')).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    expect(stored()).not.toMatch(/NoVerified|buySuggested/);
    await user.type(field(), '400');
    await user.tab();
    await waitFor(() => expect(submit()).toBeEnabled());
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    await user.click(submit());
    await waitFor(() => expect(srv.post).toHaveBeenCalled());
    expect(srv.post.mock.calls[0]![0].items[0]).toMatchObject({ acquisitionCostCents: 40000 });
  });

  it('súper-admin con a mano: prellenado, editable, con la nota; la marca no se guarda', async () => {
    arrange([line(CARD_A)], { preview: noAnchor(55000) });
    mount();
    await ready();
    expect(field().value).toBe('550');
    expect(field()).toBeEnabled();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(submit()).toBeEnabled();
    expect(stored()).not.toMatch(/NoVerified|buySuggested|55000/);
  });

  it('operador: igual que hoy y SIN nota, aunque el servidor la mandara', async () => {
    const preview = noAnchor(55000);
    arrange([line(CARD_A)], { operator: true, preview });
    const { container } = mount();
    await ready();
    expect(field().value).toBe('');
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/550|234\.56/);
  });
});
