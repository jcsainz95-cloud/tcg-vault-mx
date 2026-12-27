import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { RoleProvider } from '@/lib/role';
import { ApiClientError } from '@/lib/api-client';
import * as api from '@/lib/api/suppliers';
import { RequestsTab } from './RequestsTab';

/**
 * §PROVEEDORES-ANCLA, criterio 13: en `checked` nada llama «mercado» al precio comprobado. Cifras del contrato §5:
 * mercado 74160, comprobado 14832, sugerido 10300.
 */
const card = { cardId: 'c1', name: 'Carta de muestra', nameEs: null, number: '1', setId: 's', setName: 'Set', imageUrl: null, rarity: null, finish: 'holofoil' as const };
const byBasis = <T,>(basis: api.PriceBasis, market: T, checked: T, unchecked: T) => ({ market, checked, unchecked })[basis];
const req = (basis: api.PriceBasis, over: Partial<api.SupplyRequestAdmin> = {}): api.SupplyRequestAdmin => ({
  id: 'r1', card, minCondition: 'NM', qtyWanted: 2, qtyReserved: 0, qtyReceived: 0, qtyOpen: 2, pctBps: 7000,
  unitCents: byBasis<number | null>(basis, 51900, 10300, null), fixedPrice: false,
  marketCents: byBasis<number | null>(basis, 74160, 14832, null), capCents: byBasis(basis, 74160, 14832, 74160), priceBasis: basis,
  aboveCap: false, status: 'open', source: 'manual', expiresAt: '2099-01-01T00:00:00Z', createdAt: '2026-12-01T00:00:00Z', offersCount: 0, bestOfferUnitCents: null, ...over,
});
const fixedAbove = (basis: api.PriceBasis, unit: number) => req(basis, { pctBps: null, fixedPrice: true, unitCents: unit, aboveCap: true });
const paged = <T,>(data: T[]) => ({ data, page: 1, pageSize: 20, total: data.length });
const apiErr = (status: number, code: string) => new ApiClientError(status, { code, message: 'x' } as never);
const mount = (ui: React.ReactElement, locale: 'es' | 'en' = 'es') => renderWithProviders(<RoleProvider>{ui}</RoleProvider>, locale);
/** El texto de la fila (la única `li` con botón o insignia de la lista). */
const row = async () => (await screen.findByText('Carta de muestra')).closest('li') as HTMLElement;

afterEach(() => vi.restoreAllMocks());

describe('§PROVEEDORES-ANCLA · solicitudes', () => {
  it.each([
    ['es', ['70 % del precio comprobado', 'precio comprobado MX$148.32'], /mercado/i],
    ['en', ['70% of verified price', 'verified price MX$148.32'], /market/i],
  ] as const)('checked (%s): la fila dice «precio comprobado» y nunca «mercado»', async (locale, texts, banned) => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([req('checked')]));
    mount(<RequestsTab />, locale);
    const li = await row();
    for (const x of texts) expect(li.textContent).toContain(x);
    expect(li.textContent).not.toMatch(banned);
  });

  it('checked sobre el tope: aviso, etiquetas de edición y error del fijo son los del precio comprobado', async () => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([fixedAbove('checked', 51900)]));
    mount(<RequestsTab />);
    const li = await row();
    expect(li.textContent).toContain('Este precio rebasa el precio comprobado (MX$148.32). No se pueden aceptar ofertas hasta que lo bajes.');
    await userEvent.click(within(li).getByRole('button', { name: 'Editar' }));
    expect(within(li).getByLabelText('Porcentaje del precio comprobado')).toBeTruthy();
    expect(li.textContent).toContain('Si escribes un porcentaje, la solicitud vuelve a calcularse sobre el precio comprobado en vez del precio fijo.');
    await userEvent.type(within(li).getByLabelText(/precio fijo en pesos/i), '148.33');
    expect(li.textContent).toContain('No puede pasar del precio comprobado (MX$148.32).');
    expect(li.textContent).not.toMatch(/mercado/i);
  });

  it('unchecked: «sin precio comprobado», sin «Pagamos MX$0.00»; el aviso de tope sigue siendo el de mercado', async () => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([req('unchecked')]));
    mount(<RequestsTab />);
    const li = await row();
    expect(li.textContent).toContain('sin precio comprobado');
    expect(li.textContent).not.toContain('MX$0.00');
    expect(li.textContent).not.toContain('Pagamos');
    expect(li.textContent).not.toContain('sin precio de mercado');
  });

  it('unchecked con fijo sobre el mercado: aviso y error de hoy', async () => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([fixedAbove('unchecked', 80000)]));
    mount(<RequestsTab />);
    const li = await row();
    expect(li.textContent).toContain('El mercado bajó: este precio rebasa el mercado de hoy (MX$741.60).');
    await userEvent.click(within(li).getByRole('button', { name: 'Editar' }));
    expect(within(li).queryByLabelText(/porcentaje/i)).toBeNull();
    await userEvent.type(within(li).getByLabelText(/precio fijo en pesos/i), '800');
    expect(li.textContent).toContain('No puede pasar del mercado de hoy (MX$741.60).');
  });

  it('market: igual que antes', async () => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([req('market')]));
    mount(<RequestsTab />);
    const li = await row();
    expect(li.textContent).toContain('Pagamos MX$519.00 c/u');
    expect(li.textContent).toContain('70 % del mercado · mercado MX$741.60');
    expect(li.textContent).not.toMatch(/comprobado/i);
  });
});

async function openForm(basis: api.PriceBasis) {
  vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged<api.SupplyRequestAdmin>([]));
  vi.spyOn(api, 'searchSupplyCards').mockResolvedValue([{ cardId: 'c1', name: 'Carta de muestra', number: '1', setName: 'Set', imageUrl: null, finishes: ['holofoil'] }]);
  vi.spyOn(api, 'supplyMarketCheck').mockResolvedValue({
    cardId: 'c1', finish: 'holofoil', marketCents: byBasis<number | null>(basis, 74160, 14832, null), hasMarket: basis !== 'unchecked',
    capCents: byBasis(basis, 74160, 14832, 74160), priceBasis: basis, defaultPctBps: 7000, suggestedUnitCents: byBasis<number | null>(basis, 51900, 10300, null),
  });
  mount(<RequestsTab />);
  await userEvent.click(await screen.findByRole('button', { name: 'Nueva solicitud' }));
  await userEvent.type(screen.getByLabelText(/buscar carta/i), 'muestra');
  await userEvent.click(await screen.findByRole('button', { name: /carta de muestra/i }));
  return (await screen.findByRole('button', { name: /publicar solicitud/i })).closest('form') as HTMLFormElement;
}

describe('§PROVEEDORES-ANCLA · alta', () => {
  it('checked: precio comprobado y tope, porcentaje del comprobado y error nuevo, sin «mercado»', async () => {
    const form = await openForm('checked');
    await waitFor(() => expect(form.textContent).toContain('Precio comprobado MX$148.32 · tope MX$148.32'));
    expect(form.textContent).toContain('Porcentaje del precio comprobado (normal 70 %)');
    expect(within(form).getByLabelText('Porcentaje del precio comprobado')).toBeTruthy();
    expect(form.textContent).toContain('MX$103.00');
    await userEvent.selectOptions(within(form).getByLabelText('Cómo fijar el precio'), 'fixed');
    await userEvent.type(within(form).getByLabelText(/precio por pieza/i), '148.33');
    expect(form.textContent).toContain('No puede pasar del precio comprobado (MX$148.32). Es un tope que nadie puede saltar.');
    expect(form.textContent).not.toMatch(/mercado/i);
    expect((within(form).getByRole('button', { name: /publicar solicitud/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('unchecked: solo precio fijo, lo explica, y manda fixedUnitCents', async () => {
    const create = vi.spyOn(api, 'createSupplyRequest').mockRejectedValue(apiErr(422, 'NO_CHECKED_PRICE'));
    const form = await openForm('unchecked');
    await waitFor(() =>
      expect(form.textContent).toContain('Esta carta no tiene precio comprobado: solo se puede publicar con un precio fijo en pesos. Tope: mercado sin comprobar MX$741.60.'),
    );
    expect(within(form).queryByLabelText('Cómo fijar el precio')).toBeNull();
    expect(form.textContent).not.toContain('no tiene precio de mercado');
    await userEvent.type(within(form).getByLabelText(/precio por pieza/i), '100');
    await userEvent.click(within(form).getByRole('button', { name: /publicar solicitud/i }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][0]).toMatchObject({ fixedUnitCents: 10000 });
    expect(create.mock.calls[0][0]).not.toHaveProperty('pctBps');
    expect(await screen.findByText('Esta carta no tiene precio comprobado: solo vale un precio fijo en pesos.')).toBeTruthy();
  });

  it('ABOVE_CHECKED_CAP del servidor se explica', async () => {
    vi.spyOn(api, 'createSupplyRequest').mockRejectedValue(apiErr(422, 'ABOVE_CHECKED_CAP'));
    const form = await openForm('checked');
    await waitFor(() => expect((within(form).getByRole('button', { name: /publicar solicitud/i }) as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(within(form).getByRole('button', { name: /publicar solicitud/i }));
    expect(await screen.findByText('Ese precio rebasa el precio comprobado de la carta. No se permite pagar más.')).toBeTruthy();
  });

  it('market: el alta se lee como antes', async () => {
    const form = await openForm('market');
    await waitFor(() => expect(form.textContent).toContain('Mercado hoy MX$741.60 · tope MX$741.60'));
    expect(form.textContent).toContain('Porcentaje del mercado (normal 70 %)');
    expect(form.textContent).not.toMatch(/comprobado/i);
  });
});
