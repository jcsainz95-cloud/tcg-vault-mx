import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { RoleProvider } from '@/lib/role';
import { ApiClientError } from '@/lib/api-client';
import * as api from '@/lib/api/suppliers';
import * as sapi from '@/lib/api/supply-suggestions';
import { SuggestionsTab } from './SuggestionsTab';
import { SuppliersAdminView } from './SuppliersAdminView';
import { RequestsTab } from './RequestsTab';
import { OffersTab } from './OffersTab';
import { PurchasesTab } from './PurchasesTab';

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
    expect(li.textContent).toContain('Este precio rebasa el precio comprobado (MX$148.32). Las tiendas ya no la ven ni se aceptan ofertas hasta que lo bajes.');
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
    expect(li.textContent).toContain('El mercado bajó: este precio rebasa el mercado de hoy (MX$741.60). Las tiendas ya no la ven ni se aceptan ofertas hasta que lo bajes.');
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

describe('§PROVEEDORES-ANCLA · criterio 14: sin precio por pieza no se pinta «Pagamos»', () => {
  const noUnit = { unitCents: null, marketCents: null, capCents: null };
  it.each([
    ['es', 'market', '70 % del mercado · sin precio de mercado', 'Pagamos', 'MX$0.00'],
    ['en', 'market', '70% of market · no market price', 'We pay', 'MX$0.00'],
    ['es', 'unchecked', '70 % del precio comprobado · sin precio comprobado', 'Pagamos', 'MX$0.00'],
    ['en', 'unchecked', '70% of verified price · no verified price', 'We pay', 'MX$0.00'],
  ] as const)('por %% sin precio (%s, %s): la línea gris dice por qué y no hay «Pagamos» ni cero', async (locale, basis, why, pay, zero) => {
    const over = basis === 'market' ? noUnit : {};
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([req(basis, over)]));
    mount(<RequestsTab />, locale);
    const li = await row();
    expect(li.textContent).toContain(why);
    expect(li.textContent).not.toContain(pay);
    expect(li.textContent).not.toContain(zero);
  });

  it.each([
    ['es', 'Pagamos MX$519.00 c/u'],
    ['en', 'We pay MX$519.00 each'],
  ] as const)('precio fijo sin mercado (%s): sí se pinta', async (locale, text) => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([req('market', { ...noUnit, unitCents: 51900, pctBps: null, fixedPrice: true })]));
    mount(<RequestsTab />, locale);
    expect((await row()).textContent).toContain(text);
  });

  it.each([
    ['es', 'Pagamos MX$519.00 c/u'],
    ['en', 'We pay MX$519.00 each'],
  ] as const)('por %% con precio (%s): como hoy', async (locale, text) => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([req('market')]));
    mount(<RequestsTab />, locale);
    expect((await row()).textContent).toContain(text);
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

const offer = (basis: api.PriceBasis, unit: number, pct: number | null, over: Partial<api.SupplyOfferAdmin> = {}): api.SupplyOfferAdmin => ({
  id: 'o1', requestId: 'r1', supplier: { id: 's1', businessName: 'Tienda de muestra' }, card, qty: 1, condition: 'NM', unitCents: unit, totalCents: unit,
  pctOfMarketBps: pct, marketCents: byBasis<number | null>(basis, 74160, 14832, null), capCents: byBasis(basis, 74160, 14832, 74160), priceBasis: basis,
  aboveCap: unit > byBasis(basis, 74160, 14832, 74160), status: 'open', expiresAt: '2099-01-01T00:00:00Z', createdAt: '2026-12-01T00:00:00Z', isBest: false,
  payUnitCents: unit, payTotalCents: unit, acceptBlock: null, ...over,
});
const purchase = (capNowCents: number | null): api.SupplyPurchase => ({
  id: 'p1', offerId: 'o1', supplier: { id: 's1', businessName: 'Tienda de muestra' }, card, qty: 1, agreedUnitCents: 51900, capNowCents, totalCents: 51900,
  status: 'agreed', pickupDueAt: '2099-01-01T00:00:00Z', units: [], payableCents: null, method: null, reference: null, paidAt: null, createdAt: '2026-12-01T00:00:00Z',
});

describe('§PROVEEDORES-ANCLA · ofertas y acuerdos', () => {
  it('oferta sobre el tope comprobado: «Aceptar» apagado, su aviso y % del comprobado, sin «mercado»', async () => {
    vi.spyOn(api, 'listSupplyOffers').mockResolvedValue(paged([offer('checked', 51900, 34992)]));
    mount(<OffersTab />);
    const li = await row();
    expect(li.textContent).toContain('349.92 % del precio comprobado');
    expect(li.textContent).toContain('Rebasa el precio comprobado (MX$148.32): no se puede aceptar. La oferta vence sola y la tienda puede volver a ofertar.');
    expect((within(li).getByRole('button', { name: 'Aceptar' }) as HTMLButtonElement).disabled).toBe(true);
    expect(li.textContent).not.toMatch(/mercado/i);
  });

  it.each([
    ['ABOVE_CHECKED_CAP', 'Ese precio rebasa el precio comprobado de la carta. No se permite pagar más.'],
    ['NO_CHECKED_PRICE', 'Esta carta no tiene precio comprobado: solo vale un precio fijo en pesos.'],
  ])('aceptar y recibir %s: se explica', async (code, text) => {
    vi.spyOn(api, 'listSupplyOffers').mockResolvedValue(paged([offer('checked', 10300, 6944)]));
    vi.spyOn(api, 'respondSupplyOffer').mockRejectedValue(apiErr(422, code));
    mount(<OffersTab />);
    await userEvent.click(within(await row()).getByRole('button', { name: 'Aceptar por MX$103.00' }));
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it('oferta en unchecked sobre el mercado: aviso de hoy y sin porcentaje', async () => {
    vi.spyOn(api, 'listSupplyOffers').mockResolvedValue(paged([offer('unchecked', 80000, null)]));
    mount(<OffersTab />);
    const li = await row();
    expect(li.textContent).toContain('Rebasa el mercado de hoy (MX$741.60): no se puede aceptar.');
    expect(li.textContent).not.toContain('% del');
  });

  it('oferta market: igual que antes', async () => {
    vi.spyOn(api, 'listSupplyOffers').mockResolvedValue(paged([offer('market', 51900, 6998)]));
    mount(<OffersTab />, 'en');
    const li = await row();
    expect(li.textContent).toContain('69.98% of market');
    expect(li.textContent).not.toMatch(/verified/i);
  });

  it('acuerdo con capNowCents: la línea del tope de hoy; sin él, nada', async () => {
    vi.spyOn(api, 'listSupplyPurchases').mockResolvedValue(paged([purchase(14832)]));
    const first = mount(<PurchasesTab />);
    expect(await screen.findByText('Hoy el tope de esta carta sería MX$148.32 por pieza. Se paga lo acordado.')).toBeTruthy();
    first.unmount();
    vi.spyOn(api, 'listSupplyPurchases').mockResolvedValue(paged([purchase(null)]));
    mount(<PurchasesTab />);
    await screen.findByText('Carta de muestra');
    expect(screen.queryByText(/hoy el tope de esta carta/i)).toBeNull();
  });
});

const sug = (over: Partial<sapi.SupplySuggestion>): sapi.SupplySuggestion => ({
  id: 'sg1', card, finish: 'holofoil', suggestedQty: 1, pctBps: 7000, unitCents: 10300, marketCents: 14832, priceBasis: 'checked',
  reasons: [], status: 'draft', skipReason: null, requestId: null, createdAt: '2026-12-01T00:00:00Z', ...over,
});
const settings: sapi.SupplySettings = { autoPublish: false, autoAccept: false, defaultPctBps: 7000, openBudgetCents: 500000, openExposureCents: 0, lastRunAt: null };
const sugs = (r: sapi.SupplySuggestion, locale: 'es' | 'en' = 'es') => {
  vi.spyOn(sapi, 'getSupplySettings').mockResolvedValue(settings);
  vi.spyOn(sapi, 'listSupplySuggestions').mockResolvedValue({ data: [r], page: 1, pageSize: 25, total: 1 });
  mount(<SuggestionsTab />, locale);
};

describe('§PROVEEDORES-ANCLA · sugeridas, ajustes y cabecera', () => {
  it('draft checked: «precio comprobado», nunca «mercado»', async () => {
    sugs(sug({}));
    const li = await row();
    expect(li.textContent).toContain('MX$103.00 · precio comprobado MX$148.32');
    expect(li.textContent).not.toMatch(/mercado/i);
  });

  it('draft market: igual que antes', async () => {
    sugs(sug({ priceBasis: 'market', unitCents: 51900, marketCents: 74160 }));
    expect((await row()).textContent).toContain('MX$519.00 · mercado MX$741.60');
  });

  it('unverified: su motivo y sin precio', async () => {
    sugs(sug({ status: 'skipped', skipReason: 'unverified', priceBasis: 'unchecked', unitCents: null, marketCents: null }));
    const li = await row();
    expect(li.textContent).toContain('Sin precio comprobado; se revisa solo mañana');
    expect(li.textContent).toContain('Sin precio');
    expect(li.textContent).not.toMatch(/mercado/i);
  });

  it.each([
    ['es', 'referencia al publicar MX$148.32', /mercado/i],
    ['en', 'reference when published MX$148.32', /market/i],
  ] as const)('publicada (%s): «referencia al publicar»', async (locale, text, banned) => {
    sugs(sug({ status: 'published', priceBasis: null, requestId: 'abcdef12-0000' }), locale);
    const li = await row();
    expect(li.textContent).toContain(text);
    expect(li.textContent).not.toMatch(banned);
  });

  it('publicar y recibir ABOVE_CHECKED_CAP: se explica', async () => {
    vi.spyOn(sapi, 'publishSupplySuggestion').mockRejectedValue(apiErr(422, 'ABOVE_CHECKED_CAP'));
    sugs(sug({}));
    await userEvent.click(within(await row()).getByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('Ese precio rebasa el precio comprobado de la carta. No se permite pagar más.')).toBeTruthy();
  });

  it('ajustes dicen «% por defecto» y la cabecera explica el tope', async () => {
    sugs(sug({}));
    await waitFor(() => expect(screen.getByText('% por defecto')).toBeTruthy());
    expect(screen.queryByText('% por defecto del mercado')).toBeNull();
    mount(<SuppliersAdminView />);
    expect(screen.getByText(/y el precio comprobado es menor, ese es el tope\./)).toBeTruthy();
  });
});

const paused = (what: string) =>
  `En pausa: la solicitud va por porcentaje y la carta no tiene ${what}. Si no aparece, la oferta vence sola. Para comprar ya, pon un precio fijo en «Solicitudes»: al aceptar se paga ese, no el de la oferta.`;
const pausedEn = (what: string) =>
  `On hold: the request is percent-based and the card has no ${what}. If none appears, the offer expires on its own. To buy now, set a fixed price in Requests: accepting pays that, not the offer price.`;
const NOTE = 'Carta sin precio comprobado: tu tope es el mercado sin comprobar (MX$741.60).';
const noRef = (basis: 'unchecked' | 'market', over: Partial<api.SupplyOfferAdmin>) =>
  offer('unchecked', 10300, null, { priceBasis: basis, ...(basis === 'market' ? { capCents: null } : {}), ...over });
async function offerRow(o: api.SupplyOfferAdmin, locale: 'es' | 'en' = 'es') {
  vi.spyOn(api, 'listSupplyOffers').mockResolvedValue(paged([o]));
  mount(<OffersTab />, locale);
  return row();
}
const button = (li: HTMLElement, name: string) => within(li).getByRole('button', { name }) as HTMLButtonElement;

describe('§PROVEEDORES-ANCLA · criterio 15: «Ofertas» en pausa', () => {
  it.each([
    ['es', 'unchecked', paused('precio comprobado'), 'Aceptar', 'Rechazar'],
    ['es', 'market', paused('precio de mercado'), 'Aceptar', 'Rechazar'],
    ['en', 'unchecked', pausedEn('verified price'), 'Accept', 'Reject'],
    ['en', 'market', pausedEn('market price'), 'Accept', 'Reject'],
  ] as const)('%s · %s por porcentaje: «Aceptar» apagado y dice por qué, «Rechazar» encendido', async (locale, basis, text, yes, no) => {
    const li = await offerRow(noRef(basis, { requestFixedPrice: false }), locale);
    expect(li.textContent).toContain(text);
    expect(button(li, yes).disabled).toBe(true);
    expect(button(li, no).disabled).toBe(false);
    const why = button(li, yes).getAttribute('aria-describedby') as string;
    expect(document.getElementById(why)?.textContent).toContain(text);
    expect(li.textContent).not.toContain('MX$0.00');
  });

  it.each([
    ['unchecked', true],
    ['market', true],
    ['unchecked', undefined],
    ['market', undefined],
  ] as const)('%s con requestFixedPrice=%s: «Aceptar» encendido y sin aviso de pausa', async (basis, fixed) => {
    const li = await offerRow(noRef(basis, { requestFixedPrice: fixed }));
    expect(button(li, 'Aceptar por MX$103.00').disabled).toBe(false);
    expect(li.textContent).not.toContain('En pausa');
    if (basis === 'unchecked' && fixed) expect(li.textContent).toContain(NOTE);
    else expect(li.textContent).not.toContain('tu tope es');
  });

  it('con precio de referencia y por porcentaje no hay pausa', async () => {
    const li = await offerRow(offer('checked', 10300, 6944, { requestFixedPrice: false }));
    expect(button(li, 'Aceptar por MX$103.00').disabled).toBe(false);
    expect(li.textContent).not.toContain('En pausa');
    expect(li.textContent).not.toContain('tu tope es');
  });

  it('nota en inglés', async () => {
    const li = await offerRow(noRef('unchecked', { requestFixedPrice: true }), 'en');
    expect(li.textContent).toContain('No verified price for this card: your cap is the unverified market price (MX$741.60).');
  });

  it.each([false, true])('sobre el tope manda su aviso, con la cifra (requestFixedPrice=%s)', async (fixed) => {
    const li = await offerRow(offer('unchecked', 80000, null, { requestFixedPrice: fixed }));
    const text = 'Rebasa el mercado de hoy (MX$741.60): no se puede aceptar.';
    expect(li.textContent).toContain(text);
    expect(li.textContent).not.toContain('En pausa');
    expect(li.textContent).not.toContain('tu tope es');
    expect(button(li, 'Aceptar').disabled).toBe(true);
    expect(document.getElementById(button(li, 'Aceptar').getAttribute('aria-describedby') as string)?.textContent).toContain(text);
  });

  it.each([
    ['pausa', noRef('unchecked', { requestFixedPrice: false, status: 'expired' })],
    ['nota', noRef('unchecked', { requestFixedPrice: true, status: 'rejected' })],
    ['tope', offer('unchecked', 80000, null, { status: 'withdrawn' })],
  ])('solo en abiertas: sin aviso de %s', async (_n, o) => {
    const li = await offerRow(o);
    expect(li.textContent).not.toMatch(/En pausa|tu tope es|Rebasa/);
  });
});

describe('§PROVEEDORES-ANCLA · criterio 16', () => {
  it.each([
    ['es', 'Tu precio MX$800.00 c/u', 'Pagamos'],
    ['en', 'Your price MX$800.00 each', 'We pay'],
  ] as const)('solicitud abierta sobre el tope (%s): «Tu precio», no «Pagamos»', async (locale, text, banned) => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([fixedAbove('unchecked', 80000)]));
    mount(<RequestsTab />, locale);
    const li = await row();
    expect(li.textContent).toContain(text);
    expect(li.textContent).not.toContain(banned);
  });

  it.each([null, 'market_jump', 'unverified'] as const)('sugerida unchecked (motivo %s): sin «Publicar» y con «Sin precio comprobado»', async (skipReason) => {
    sugs(sug({ status: skipReason ? 'skipped' : 'draft', skipReason, priceBasis: 'unchecked', unitCents: null, marketCents: null }));
    const li = await row();
    expect(within(li).queryByRole('button', { name: 'Publicar' })).toBeNull();
    expect(li.textContent).toContain('Sin precio comprobado; se revisa solo mañana');
  });

  it('cubierta: conserva su motivo', async () => {
    sugs(sug({ status: 'skipped', skipReason: 'covered', priceBasis: 'unchecked', unitCents: null, marketCents: null }));
    const li = await row();
    expect(li.textContent).not.toContain('Sin precio comprobado');
    expect(within(li).queryByRole('button', { name: 'Publicar' })).toBeNull();
  });

  it('con precio comprobado sigue «Publicar»', async () => {
    sugs(sug({}));
    expect(within(await row()).getByRole('button', { name: 'Publicar' })).toBeTruthy();
  });
});

describe('§PROVEEDORES-ANCLA · criterio 16: el aviso de tope solo en solicitudes abiertas', () => {
  const unseen = { es: 'Las tiendas ya no la ven', en: 'Stores no longer see it' } as const;
  const one = async (status: api.SupplyRequestAdmin['status'], locale: 'es' | 'en') => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([{ ...fixedAbove('unchecked', 80000), status }]));
    mount(<RequestsTab />, locale);
    return row();
  };

  it.each(['es', 'en'] as const)('open (%s): sale el aviso', async (locale) => {
    expect((await one('open', locale)).textContent).toContain(unseen[locale]);
  });

  it.each([
    ['es', 'closed'], ['es', 'filled'], ['es', 'expired'],
    ['en', 'closed'], ['en', 'filled'], ['en', 'expired'],
  ] as const)('%s · %s: sin aviso', async (locale, status) => {
    expect((await one(status, locale)).textContent).not.toContain(unseen[locale]);
  });
});
