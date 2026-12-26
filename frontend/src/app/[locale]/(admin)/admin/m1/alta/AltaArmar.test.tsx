import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { RoleProvider } from '@/lib/role';
import * as api from '@/lib/api';
import { AltaView } from './AltaView';
import { LOT_KEY_PREFIX, resetLotStoresForTests } from './lot-store';
import { CARD_A, card, fakeServer } from './testkit';

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useSearchParams: () => new URLSearchParams(nav.search) }));

const mount = () =>
  renderWithProviders(
    <RoleProvider>
      <AltaView />
    </RoleProvider>,
  );
const stored = () => window.localStorage.getItem(`${LOT_KEY_PREFIX}anon`) ?? '';
const panel = () => screen.getByRole('complementary', { name: 'Tu lote' });
const tile = (name: string) => screen.findByRole('button', { name: new RegExp(`${name}.*En tienda`) });

async function search(user: ReturnType<typeof userEvent.setup>, text = 'Carta') {
  await user.type(screen.getByRole('searchbox', { name: 'Buscar carta' }), text);
}

beforeEach(() => {
  window.localStorage.clear();
  resetLotStoresForTests();
  nav.search = '';
});
afterEach(() => vi.restoreAllMocks());

describe('§ALTA-LOTE «Armar»', () => {
  it('criterio 10 · tres toques a una carta = UNA línea de 3 copias', async () => {
    fakeServer();
    const user = userEvent.setup();
    mount();
    await screen.findByRole('searchbox', { name: 'Buscar carta' });
    await search(user);
    const a = await tile('Carta A');
    await user.click(a);
    await user.click(a);
    await user.click(a);
    const lines = within(panel()).getAllByRole('listitem');
    expect(lines).toHaveLength(1);
    expect(within(lines[0]).getByTestId('line-qty')).toHaveTextContent('3');
    expect(within(a).getByTestId('card-badge')).toHaveTextContent('3');
    expect(within(panel()).getByText('3 piezas')).toBeInTheDocument();
  });

  it('criterio 10 · una carta con patrones nace «Elige versión»; sin patrones, con la primera', async () => {
    fakeServer();
    const user = userEvent.setup();
    mount();
    await screen.findByRole('searchbox', { name: 'Buscar carta' });
    await search(user);
    await user.click(await tile('Carta B'));
    await user.click(await tile('Carta A'));
    const b = within(panel()).getByRole('listitem', { name: 'Carta B' });
    const select = await within(b).findByRole('combobox', { name: 'Versión' });
    expect(select).toHaveValue('');
    expect(select).toHaveDisplayValue('Elige versión');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Elige versión', 'No holo', 'Reverse normal', 'Poké Ball', 'Master Ball']);
    const a = within(panel()).getByRole('listitem', { name: 'Carta A' });
    expect(within(a).getByRole('combobox', { name: 'Versión' })).toHaveDisplayValue('Holo');
  });

  it('«−» con una copia quita la línea; «Otra versión» crea otra línea de la misma carta y el toque suma a la más reciente', async () => {
    fakeServer();
    const user = userEvent.setup();
    mount();
    await screen.findByRole('searchbox', { name: 'Buscar carta' });
    await search(user);
    await user.click(await tile('Carta A'));
    await user.click(within(panel()).getByRole('button', { name: 'Otra versión' }));
    await user.click(await tile('Carta A'));
    const lines = within(panel()).getAllByRole('listitem', { name: 'Carta A' });
    expect(lines.map((l) => within(l).getByTestId('line-qty').textContent)).toEqual(['1', '2']);
    await user.click(within(lines[0]).getByRole('button', { name: 'Quitar una copia' }));
    expect(within(panel()).getAllByRole('listitem', { name: 'Carta A' })).toHaveLength(1);
  });

  it('súper-admin · el costo nace sugerido y NO se guarda; cero o «1.2.3» es «falta»; regalo es el único cero', async () => {
    fakeServer();
    const user = userEvent.setup();
    mount();
    await screen.findByRole('searchbox', { name: 'Buscar carta' });
    await search(user);
    await user.click(await tile('Carta A'));
    const line = within(panel()).getByRole('listitem', { name: 'Carta A' });
    const cost = await within(line).findByRole('textbox', { name: 'Costo por pieza' });
    await waitFor(() => expect(cost).toHaveValue('111.11'));
    expect(within(line).getByText('sugerido')).toBeInTheDocument();
    expect(within(panel()).getByText('MX$111.11')).toBeInTheDocument();
    // Criterio 12: ni precio ni sugerido en el dispositivo.
    expect(stored()).not.toMatch(/11111|111\.11|23456|PriceCents|buySuggested/);
    for (const bad of ['0', '1.2.3']) {
      await user.clear(cost);
      await user.type(cost, bad);
      expect(within(line).getByText('falta')).toBeInTheDocument();
      expect(within(panel()).getByText('MX$0.00')).toBeInTheDocument();
    }
    await user.click(within(line).getByRole('checkbox', { name: 'Fue un regalo o promo (costo $0)' }));
    expect(within(line).queryByText('falta')).not.toBeInTheDocument();
  });

  it('operador · costo vacío y obligatorio; sin precio ni sugerido en pantalla, HTML ni dispositivo', async () => {
    fakeServer({ operator: true });
    const user = userEvent.setup();
    const { container } = mount();
    await screen.findByRole('searchbox', { name: 'Buscar carta' });
    await search(user);
    await user.click(await tile('Carta A'));
    const line = within(panel()).getByRole('listitem', { name: 'Carta A' });
    const cost = await within(line).findByRole('textbox', { name: 'Costo por pieza' });
    expect(cost).toHaveValue('');
    expect(within(line).getByText('falta')).toBeInTheDocument();
    expect(within(line).queryByText('sugerido')).not.toBeInTheDocument();
    await user.type(cost, '12.50');
    expect(within(panel()).getByText('MX$12.50')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/234\.56|111\.11|sugerido|Se vender/);
    expect(stored()).not.toMatch(/11111|23456|PriceCents|buySuggested/);
  });

  it('«Poner el costo de la primera a todas» copia costo (y vacío)', async () => {
    fakeServer({ operator: true });
    const user = userEvent.setup();
    mount();
    await screen.findByRole('searchbox', { name: 'Buscar carta' });
    await search(user);
    await user.click(await tile('Carta A'));
    await user.click(await tile('Carta C'));
    const costs = () => within(panel()).getAllByRole('textbox', { name: 'Costo por pieza' });
    await waitFor(() => expect(costs()).toHaveLength(2));
    await user.type(costs()[0], '7');
    await user.click(within(panel()).getByRole('button', { name: 'Poner el costo de la primera a todas' }));
    expect(costs()[1]).toHaveValue('7');
    await user.clear(costs()[0]);
    await user.click(within(panel()).getByRole('button', { name: 'Poner el costo de la primera a todas' }));
    expect(costs()[1]).toHaveValue('');
  });

  it('el lote sobrevive a recargar; otro usuario no lo ve; lote vacío deshabilita «Revisar»', async () => {
    fakeServer();
    const user = userEvent.setup();
    const first = mount();
    await screen.findByRole('searchbox', { name: 'Buscar carta' });
    expect(within(panel()).getByRole('button', { name: 'Revisar 0 piezas' })).toBeDisabled();
    await search(user);
    await user.click(await tile(CARD_A.name));
    first.unmount();
    resetLotStoresForTests();
    mount();
    await waitFor(() => expect(within(panel()).getByRole('listitem', { name: 'Carta A' })).toBeInTheDocument());
    expect(screen.getByRole('searchbox', { name: 'Buscar carta' })).toHaveValue('Carta');
  });

  it('sin poder guardar: aviso y el lote sigue en memoria', async () => {
    fakeServer();
    const user = userEvent.setup();
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith(LOT_KEY_PREFIX)) throw new Error('quota');
      original.call(this, k, v);
    });
    mount();
    await screen.findByRole('searchbox', { name: 'Buscar carta' });
    await search(user);
    await user.click(await tile('Carta A'));
    expect(screen.getByText(/No pudimos guardar el lote/)).toBeInTheDocument();
    expect(within(panel()).getByRole('listitem', { name: 'Carta A' })).toBeInTheDocument();
  });

  it('«Cargar más»: pide page=2 con pageSize 50 y acumula', async () => {
    fakeServer();
    const cards = Array.from({ length: 55 }, (_, i) => card(`k${i}`, `Carta ${i}`));
    const spy = vi.spyOn(api, 'searchBuylistCards').mockImplementation(async (f = {}) => {
      const page = f.page ?? 1;
      return { data: cards.slice((page - 1) * 50, page * 50), page, pageSize: 50, total: 55 };
    });
    const user = userEvent.setup();
    mount();
    await screen.findByRole('searchbox', { name: 'Buscar carta' });
    await search(user);
    expect(await screen.findByText('50 de 55 cartas')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByText('55 de 55 cartas')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ q: 'Carta', page: 2, pageSize: 50 }));
  });

  it('gradeadas fuera del lote: el paso 1 enlaza «Agregar gradeada»; en aportación la modal manda el % y NO el costo', async () => {
    fakeServer();
    const create = vi.spyOn(api, 'createInventoryItem').mockResolvedValue({ id: 'n', folio: 'INV-9', status: 'in_stock', acquisitionCostCents: 0 });
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Agregar gradeada' }));
    const dialog = await screen.findByRole('dialog', { name: 'Agregar gradeada' });
    await user.type(within(dialog).getByLabelText('Buscar carta'), 'Carta A{Enter}');
    await user.click(await within(dialog).findByRole('option', { name: /Carta A/ }));
    await user.type(within(dialog).getByLabelText('Número de certificado'), '123');
    const acq = within(dialog).getByRole('combobox', { name: 'Tipo de adquisición' });
    expect(within(acq).getAllByRole('option').map((o) => o.textContent)).toEqual(['Compra', 'Aportación en especie']);
    await user.selectOptions(acq, 'aportacion_en_especie');
    await waitFor(() => expect(within(dialog).getByRole('textbox', { name: '% aportación en especie' })).toHaveValue('65'));
    await user.click(within(dialog).getByRole('button', { name: 'Dar de alta al inventario' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({ productType: 'graded', acquisitionType: 'aportacion_en_especie', acquisitionPct: 65 });
    expect(create.mock.calls[0][0].acquisitionCostCents).toBeUndefined();
  });

  it('`?q=` llena el buscador', async () => {
    fakeServer();
    nav.search = 'q=Carta%20A';
    mount();
    expect(await screen.findByRole('searchbox', { name: 'Buscar carta' })).toHaveValue('Carta A');
    expect(await tile('Carta A')).toBeInTheDocument();
  });
});
