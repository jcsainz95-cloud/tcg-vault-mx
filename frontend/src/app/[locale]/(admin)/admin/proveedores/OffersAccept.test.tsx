import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { RoleProvider } from '@/lib/role';
import { ApiClientError } from '@/lib/api-client';
import * as api from '@/lib/api/suppliers';
import { OffersTab } from './OffersTab';
import { RequestsTab } from './RequestsTab';

/**
 * §PROVEEDORES-ANCLA §8 (criterios 17 y 18): «Aceptar» paga lo que se ve. La fila pinta lo que manda el servidor
 * (`payUnitCents`, `payTotalCents`, `acceptBlock`) y aceptar confirma ese precio. Cifras inventadas.
 */
const card = { cardId: 'c1', name: 'Carta de muestra', nameEs: null, number: '1', setId: 's', setName: 'Set', imageUrl: null, rarity: null, finish: 'holofoil' as const };
const offer = (over: Partial<api.SupplyOfferAdmin> = {}): api.SupplyOfferAdmin => ({
  id: 'o1', requestId: 'r1', supplier: { id: 's1', businessName: 'Tienda de muestra' }, card, qty: 1, condition: 'NM', unitCents: 10300, totalCents: 10300,
  pctOfMarketBps: null, marketCents: 74160, capCents: 74160, priceBasis: 'market', aboveCap: false, requestFixedPrice: true,
  payUnitCents: 10300, payTotalCents: 10300, acceptBlock: null,
  status: 'open', expiresAt: '2099-01-01T00:00:00Z', createdAt: '2026-12-01T00:00:00Z', isBest: false, ...over,
});
/** Un servidor anterior a §8 no manda los tres campos. */
const oldServer = (): api.SupplyOfferAdmin => {
  const { payUnitCents: _u, payTotalCents: _t, acceptBlock: _b, ...rest } = offer();
  return rest;
};
const paged = <T,>(data: T[]) => ({ data, page: 1, pageSize: 20, total: data.length });
const mount = (ui: React.ReactElement, locale: 'es' | 'en' = 'es') => renderWithProviders(<RoleProvider>{ui}</RoleProvider>, locale);
const row = async () => (await screen.findByText('Carta de muestra')).closest('li') as HTMLElement;
async function offerRow(o: api.SupplyOfferAdmin, locale: 'es' | 'en' = 'es') {
  vi.spyOn(api, 'listSupplyOffers').mockResolvedValue(paged([o]));
  mount(<OffersTab />, locale);
  return row();
}
const button = (li: HTMLElement, name: string) => within(li).getByRole('button', { name }) as HTMLButtonElement;
const accepted = () => vi.spyOn(api, 'respondSupplyOffer').mockResolvedValue({ offer: offer({ status: 'accepted' }) });

afterEach(() => vi.restoreAllMocks());

describe('§PROVEEDORES-ANCLA §8 · criterio 17: se ve lo que se paga', () => {
  it.each([
    [14000, 'MX$140.00'],
    [500, 'MX$5.00'],
  ])('ofertó 10300 y se paga %i: aviso, sin total ofertado, y manda ese precio', async (pay, shown) => {
    const respond = accepted();
    const li = await offerRow(offer({ payUnitCents: pay, payTotalCents: pay }));
    expect(li.textContent).toContain(`La tienda ofreció MX$103.00; pagarás ${shown} c/u (tu precio de hoy).`);
    expect(li.textContent).not.toContain('Total MX$103.00');
    await userEvent.click(button(li, `Aceptar por ${shown}`));
    await waitFor(() => expect(respond).toHaveBeenCalledWith('o1', 'accept', pay));
  });

  it('en inglés', async () => {
    const li = await offerRow(offer({ payUnitCents: 14000, payTotalCents: 14000 }), 'en');
    expect(li.textContent).toContain('The store offered MX$103.00; you pay MX$140.00 each (your price today).');
    expect(button(li, 'Accept for MX$140.00').disabled).toBe(false);
  });

  it('el total es el del servidor, no una multiplicación de la pantalla', async () => {
    const li = await offerRow(offer({ qty: 3, totalCents: 30900, payUnitCents: 14000, payTotalCents: 42001 }));
    expect(button(li, 'Aceptar por MX$420.01').disabled).toBe(false);
  });

  it('se paga igual: total ofertado, sin aviso', async () => {
    const respond = accepted();
    const li = await offerRow(offer());
    expect(li.textContent).toContain('Total MX$103.00');
    expect(li.textContent).not.toContain('La tienda ofreció');
    await userEvent.click(button(li, 'Aceptar por MX$103.00'));
    await waitFor(() => expect(respond).toHaveBeenCalledWith('o1', 'accept', 10300));
  });

  it('rechazar no manda precio', async () => {
    const respond = accepted();
    const li = await offerRow(offer());
    await userEvent.click(button(li, 'Rechazar'));
    await waitFor(() => expect(respond).toHaveBeenCalled());
    expect(respond.mock.calls[0]).toEqual(['o1', 'reject', undefined]);
  });

  it.each([
    ['es', 'El precio cambió. Revisa el nuevo y vuelve a aceptar.', 'Aceptar por MX$140.00', 'Aceptar por MX$150.00'],
    ['en', 'The price changed. Check the new one and accept again.', 'Accept for MX$140.00', 'Accept for MX$150.00'],
  ] as const)('409 SUPPLY_PRICE_CHANGED (%s): lo dice y recarga la lista con el precio nuevo', async (locale, text, before, after) => {
    const list = vi.spyOn(api, 'listSupplyOffers')
      .mockResolvedValueOnce(paged([offer({ payUnitCents: 14000, payTotalCents: 14000 })]))
      .mockResolvedValue(paged([offer({ payUnitCents: 15000, payTotalCents: 15000 })]));
    vi.spyOn(api, 'respondSupplyOffer').mockRejectedValue(new ApiClientError(409, { code: 'SUPPLY_PRICE_CHANGED', message: 'x' } as never));
    mount(<OffersTab />, locale);
    await userEvent.click(button(await row(), before));
    expect(await screen.findByText(text)).toBeTruthy();
    await waitFor(async () => expect(button(await row(), after).disabled).toBe(false));
    expect(list).toHaveBeenCalledTimes(2);
  });
});

describe('§PROVEEDORES-ANCLA §8 · si aceptar falla, se recarga la lista', () => {
  it.each([
    [422, 'ABOVE_CHECKED_CAP'], [422, 'ABOVE_MARKET_CAP'], [422, 'NO_CHECKED_PRICE'], [422, 'NO_MARKET'],
    [409, 'COVERED'], [409, 'INVALID_STATE'], [410, 'OFFER_EXPIRED'],
  ])('%i %s', async (status, code) => {
    const list = vi.spyOn(api, 'listSupplyOffers').mockResolvedValue(paged([offer()]));
    vi.spyOn(api, 'respondSupplyOffer').mockRejectedValue(new ApiClientError(status, { code, message: 'x' } as never));
    mount(<OffersTab />);
    await userEvent.click(button(await row(), 'Aceptar por MX$103.00'));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });
});

describe('§PROVEEDORES-ANCLA §8 · criterio 18: bloqueada porque la solicitud está arriba del tope', () => {
  const above = (over: Partial<api.SupplyOfferAdmin> = {}) =>
    offer({ marketCents: 14832, capCents: 14832, priceBasis: 'checked', payUnitCents: 51900, payTotalCents: 51900, acceptBlock: 'ABOVE_CHECKED_CAP', ...over });

  it.each([
    ['es', 'Aceptar', 'Rechazar', 'Tu solicitud está en MX$519.00, arriba del tope (MX$148.32). Bájala en «Solicitudes» para aceptar.'],
    ['en', 'Accept', 'Reject', 'Your request is at MX$519.00, above the cap (MX$148.32). Lower it in Requests to accept.'],
  ] as const)('%s: «Aceptar» apagado, dice por qué y «Rechazar» sigue', async (locale, yes, no, text) => {
    const li = await offerRow(above(), locale);
    expect(button(li, yes).disabled).toBe(true);
    expect(button(li, no).disabled).toBe(false);
    expect(li.textContent).toContain(text);
    expect(document.getElementById(button(li, yes).getAttribute('aria-describedby') as string)?.textContent).toContain(text);
    expect(li.textContent).not.toMatch(/La tienda ofreció|The store offered/);
    expect(li.textContent).toContain('Total MX$103.00');
  });

  it('también con ABOVE_MARKET_CAP', async () => {
    const li = await offerRow(offer({ payUnitCents: 80000, payTotalCents: 80000, acceptBlock: 'ABOVE_MARKET_CAP' }));
    expect(button(li, 'Aceptar').disabled).toBe(true);
    expect(li.textContent).toContain('Tu solicitud está en MX$800.00, arriba del tope (MX$741.60).');
  });

  it('con `aboveCap` manda el aviso de la oferta, no el de la solicitud', async () => {
    const li = await offerRow(above({ unitCents: 51900, totalCents: 51900, aboveCap: true }));
    expect(button(li, 'Aceptar').disabled).toBe(true);
    expect(li.textContent).toContain('Rebasa el precio comprobado (MX$148.32)');
    expect(li.textContent).not.toContain('Tu solicitud está en');
  });

  it('`aboveCap` sin `acceptBlock`: también apagado', async () => {
    const li = await offerRow(offer({ unitCents: 80000, totalCents: 80000, aboveCap: true }));
    expect(button(li, 'Aceptar').disabled).toBe(true);
  });

  it('cualquier otro `acceptBlock` apaga «Aceptar»', async () => {
    const li = await offerRow(offer({ acceptBlock: 'NO_MARKET' }));
    expect(button(li, 'Aceptar').disabled).toBe(true);
    expect(li.textContent).not.toContain('Tu solicitud está en');
  });

  it('solo en abiertas: sin aviso ni diferencia', async () => {
    const li = await offerRow(above({ status: 'rejected' }));
    expect(li.textContent).not.toMatch(/Tu solicitud está en|La tienda ofreció/);
  });
});

describe('§PROVEEDORES-ANCLA §8 · criterio 19: la oferta abierta que ya no cabe', () => {
  const TEXT = {
    es: {
      covered: 'La solicitud ya no tiene piezas suficientes para esta oferta. Puedes rechazarla; si no, vence sola.',
      gone: 'La solicitud o la oferta ya no está vigente. No tienes que hacer nada: se cierra sola.',
      yes: 'Aceptar', no: 'Rechazar',
    },
    en: {
      covered: 'The request no longer has enough open quantity for this offer. You can reject it; otherwise it expires on its own.',
      gone: 'The request or the offer is no longer active. There is nothing to do: it closes on its own.',
      yes: 'Accept', no: 'Reject',
    },
  } as const;
  const OTHERS = /Rebasa|Above the|En pausa|On hold|Tu solicitud está|Your request is|tu tope es|your cap is|La tienda ofreció|The store offered/;
  /** Condiciones de precio que, sin el bloqueo, sacarían cada uno de los otros avisos. */
  const PRICE_CASES: [string, Partial<api.SupplyOfferAdmin>][] = [
    ['se pagaría distinto', { payUnitCents: 14000, payTotalCents: 14000 }],
    ['oferta sobre el tope', { unitCents: 80000, totalCents: 80000, aboveCap: true }],
    ['solicitud sobre el tope', { capCents: 14832, payUnitCents: 51900, payTotalCents: 51900 }],
    ['en pausa', { priceBasis: 'unchecked', marketCents: null, requestFixedPrice: false, payUnitCents: null, payTotalCents: null }],
    ['sin precio comprobado', { priceBasis: 'unchecked', marketCents: null, requestFixedPrice: true }],
  ];

  describe.each([
    ['COVERED', 'covered'], ['INVALID_STATE', 'gone'], ['OFFER_EXPIRED', 'gone'],
  ] as const)('%s', (code, kind) => {
    it.each(PRICE_CASES)('%s: «Aceptar» apagado y solo su aviso', async (_n, over) => {
      const li = await offerRow(offer({ ...over, acceptBlock: code }));
      const t = TEXT.es;
      expect(button(li, t.yes).disabled).toBe(true);
      expect(button(li, t.no).disabled).toBe(false);
      expect(li.textContent).toContain(t[kind]);
      expect(document.getElementById(button(li, t.yes).getAttribute('aria-describedby') as string)?.textContent).toContain(t[kind]);
      expect(li.textContent).not.toMatch(OTHERS);
    });

    it('en inglés', async () => {
      const li = await offerRow(offer({ acceptBlock: code }), 'en');
      expect(button(li, TEXT.en.yes).disabled).toBe(true);
      expect(li.textContent).toContain(TEXT.en[kind]);
    });
  });

  it('409 COVERED al aceptar: tras recargar, la fila queda apagada con su aviso', async () => {
    vi.spyOn(api, 'listSupplyOffers').mockResolvedValueOnce(paged([offer()])).mockResolvedValue(paged([offer({ acceptBlock: 'COVERED' })]));
    vi.spyOn(api, 'respondSupplyOffer').mockRejectedValue(new ApiClientError(409, { code: 'COVERED', message: 'x' } as never));
    mount(<OffersTab />);
    await userEvent.click(button(await row(), 'Aceptar por MX$103.00'));
    expect(await screen.findByText(TEXT.es.covered)).toBeTruthy();
    expect(button(await row(), 'Aceptar').disabled).toBe(true);
  });
});

describe('§PROVEEDORES-ANCLA §8 · servidor sin los campos nuevos', () => {
  it.each([
    ['ausentes', oldServer()],
    ['nulos', offer({ payUnitCents: null, payTotalCents: null })],
  ])('%s: «Aceptar» apagado y la fila se lee', async (_n, o) => {
    const li = await offerRow(o);
    expect(button(li, 'Aceptar').disabled).toBe(true);
    expect(button(li, 'Rechazar').disabled).toBe(false);
    expect(li.textContent).toContain('Total MX$103.00');
    expect(li.textContent).not.toMatch(/Aceptar por|La tienda ofreció|Tu solicitud está en/);
  });
});

describe('§PROVEEDORES-ANCLA §8 · avisos de tope de «Solicitudes»', () => {
  const req = (basis: 'checked' | 'unchecked'): api.SupplyRequestAdmin => ({
    id: 'r1', card, minCondition: 'NM', qtyWanted: 2, qtyReserved: 0, qtyReceived: 0, qtyOpen: 2, pctBps: null, unitCents: 80000, fixedPrice: true,
    marketCents: basis === 'checked' ? 14832 : null, capCents: basis === 'checked' ? 14832 : 74160, priceBasis: basis, aboveCap: true,
    status: 'open', source: 'manual', expiresAt: '2099-01-01T00:00:00Z', createdAt: '2026-12-01T00:00:00Z', offersCount: 0, bestOfferUnitCents: null,
  });

  it.each([
    ['es', 'checked', 'Las ofertas arriba del tope no reviven.'],
    ['es', 'unchecked', 'Las ofertas arriba del tope no reviven.'],
    ['en', 'checked', 'Offers above the cap stay blocked.'],
    ['en', 'unchecked', 'Offers above the cap stay blocked.'],
  ] as const)('%s · %s: el aviso dice que las ofertas no reviven', async (locale, basis, sentence) => {
    vi.spyOn(api, 'listSupplyRequests').mockResolvedValue(paged([req(basis)]));
    mount(<RequestsTab />, locale);
    expect((await row()).textContent).toContain(sentence);
  });
});
