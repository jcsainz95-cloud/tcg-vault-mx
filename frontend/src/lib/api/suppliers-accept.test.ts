import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../api-client';
import { config } from '../config';
import { listSupplyOffers, respondSupplyOffer } from './suppliers';
import { SUPPLY_MOCK_COVERED_KEY, SUPPLY_MOCK_KEY } from './supply-mock';

/** §PROVEEDORES-ANCLA §8: aceptar manda `expectedUnitCents`; el simulado trae los campos nuevos como el servidor. */
const before = config.useMocks;
afterEach(() => {
  config.useMocks = before;
  window.localStorage.removeItem(SUPPLY_MOCK_KEY);
  window.localStorage.removeItem(SUPPLY_MOCK_COVERED_KEY);
  vi.restoreAllMocks();
});

describe('respondSupplyOffer · cuerpo', () => {
  it.each([
    ['accept', 14000, { action: 'accept', expectedUnitCents: 14000 }],
    ['reject', undefined, { action: 'reject' }],
  ] as const)('%s', async (action, expected, body) => {
    config.useMocks = false;
    const spy = vi.spyOn(client, 'apiRequest').mockResolvedValue({} as never);
    await respondSupplyOffer('o1', action, expected);
    expect(spy).toHaveBeenCalledWith('/admin/supply-offers/o1/respond', { method: 'POST', body });
    expect(Object.keys((spy.mock.calls[0][1] as { body: object }).body)).toEqual(Object.keys(body));
  });
});

describe('simulado · campos de §8', () => {
  beforeEach(() => {
    config.useMocks = true;
  });
  const set = (s: string) => window.localStorage.setItem(SUPPLY_MOCK_KEY, s);
  const fields = async () => (await listSupplyOffers()).data.map((o) => [o.payUnitCents, o.payTotalCents, o.acceptBlock]);

  it('market: una se paga igual y otra distinto', async () => {
    set('market');
    expect(await fields()).toEqual([[51900, 51900, null], [51900, 51900, null]]);
  });

  it('checked y unchecked: bloqueadas con el código del POST', async () => {
    set('checked');
    expect(await fields()).toEqual([[10300, 10300, 'ABOVE_CHECKED_CAP'], [51900, 51900, 'ABOVE_CHECKED_CAP']]);
    set('unchecked');
    expect(await fields()).toEqual([[null, null, 'NO_CHECKED_PRICE'], [null, null, 'NO_CHECKED_PRICE']]);
  });

  it('precio viejo o ausente: no se acepta', async () => {
    set('market');
    const low = (await listSupplyOffers()).data[1];
    await expect(respondSupplyOffer(low.id, 'accept', low.unitCents)).rejects.toMatchObject({ status: 409, code: 'SUPPLY_PRICE_CHANGED' });
    await expect(respondSupplyOffer(low.id, 'accept')).rejects.toMatchObject({ status: 400 });
    await expect(respondSupplyOffer(low.id, 'accept', 51900)).resolves.toMatchObject({ offer: { status: 'accepted', unitCents: 51900 } });
  });

  it('con la marca de «cubierta» aparece una tercera oferta que no se puede aceptar', async () => {
    set('market');
    window.localStorage.setItem(SUPPLY_MOCK_COVERED_KEY, '1');
    const rows = (await listSupplyOffers()).data;
    expect(rows.map((o) => o.acceptBlock)).toEqual([null, null, 'COVERED']);
    await expect(respondSupplyOffer(rows[2].id, 'accept', rows[2].payUnitCents as number)).rejects.toMatchObject({ status: 409, code: 'COVERED' });
  });
});
