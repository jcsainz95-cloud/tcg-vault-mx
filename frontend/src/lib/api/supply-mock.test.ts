import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../config';
import {
  createSupplyRequest,
  listSupplierOffers,
  listSupplierPurchases,
  listSupplierRequests,
  listSupplyOffers,
  listSupplyPurchases,
  listSupplyRequests,
  respondSupplyOffer,
  searchSupplyCards,
  supplyMarketCheck,
} from './suppliers';
import { listSupplySuggestions, publishSupplySuggestion } from './supply-suggestions';
import { SUPPLY_MOCK_KEY } from './supply-mock';

/**
 * §PROVEEDORES-ANCLA: el simulado de la pantalla devuelve las MISMAS formas y códigos que el servidor
 * (`backend/src/modules/supply/supply-views.ts`, `supply-pricing.service.ts:136-142`). Cifras del contrato §5.
 */
const set = (s: 'market' | 'checked' | 'unchecked') => window.localStorage.setItem(SUPPLY_MOCK_KEY, s);
const before = config.useMocks;
beforeEach(() => {
  config.useMocks = true;
});
afterEach(() => {
  config.useMocks = before;
  window.localStorage.removeItem(SUPPLY_MOCK_KEY);
});

const body = { cardId: 'mock-card', finish: 'holofoil' as const, minCondition: 'NM' as const, qty: 1 };

describe('§PROVEEDORES-ANCLA · simulado', () => {
  it('sin escenario se comporta como antes: listas vacías y mutaciones que fallan', async () => {
    expect((await listSupplyRequests()).data).toEqual([]);
    expect((await listSupplyOffers()).data).toEqual([]);
    expect(await searchSupplyCards('erika')).toEqual([]);
    expect(() => supplyMarketCheck('mock-card', 'holofoil')).toThrow('SUPPLIER_API_REQUIRES_BACKEND');
  });

  it('checked: consulta 14832/14832, sugerido 10300', async () => {
    set('checked');
    expect(await supplyMarketCheck('mock-card', 'holofoil')).toMatchObject({
      marketCents: 14832, capCents: 14832, hasMarket: true, priceBasis: 'checked', suggestedUnitCents: 10300,
    });
    await expect(createSupplyRequest({ ...body, fixedUnitCents: 14833 })).rejects.toMatchObject({ status: 422, code: 'ABOVE_CHECKED_CAP' });
    await expect(createSupplyRequest({ ...body, fixedUnitCents: 14832 })).resolves.toMatchObject({ unitCents: 14832, priceBasis: 'checked' });
  });

  it('unchecked: sin ref, tope crudo; sin fijo 422 NO_CHECKED_PRICE', async () => {
    set('unchecked');
    expect(await supplyMarketCheck('mock-card', 'holofoil')).toMatchObject({ marketCents: null, capCents: 74160, hasMarket: false, priceBasis: 'unchecked' });
    await expect(createSupplyRequest({ ...body, pctBps: 7000 })).rejects.toMatchObject({ status: 422, code: 'NO_CHECKED_PRICE' });
    await expect(createSupplyRequest({ ...body, fixedUnitCents: 74161 })).rejects.toMatchObject({ status: 422, code: 'ABOVE_MARKET_CAP' });
  });

  it('ofertas y acuerdos: capCents, aboveCap y capNowCents', async () => {
    set('checked');
    const offers = (await listSupplyOffers()).data;
    expect(offers.map((o) => [o.unitCents, o.capCents, o.aboveCap, o.priceBasis])).toEqual([[51900, 14832, true, 'checked'], [10300, 14832, false, 'checked']]);
    expect(offers.map((o) => o.requestFixedPrice)).toEqual([false, true]);
    await expect(respondSupplyOffer(offers[1].id, 'accept')).rejects.toMatchObject({ status: 422, code: 'ABOVE_CHECKED_CAP' });
    expect((await listSupplyPurchases()).data[0].capNowCents).toBe(14832);
    set('unchecked');
    const u = (await listSupplyOffers()).data;
    expect(u[1].pctOfMarketBps).toBeNull();
    await expect(respondSupplyOffer(u[1].id, 'accept')).rejects.toMatchObject({ status: 422, code: 'NO_CHECKED_PRICE' });
    set('market');
    expect((await listSupplyPurchases()).data[0].capNowCents).toBeNull();
  });

  it('sugeridas: published con priceBasis null; unverified al publicar ⇒ 409 QUARANTINED', async () => {
    set('checked');
    const rows = (await listSupplySuggestions()).data;
    expect(rows.find((r) => r.status === 'published')?.priceBasis).toBeNull();
    const unv = rows.find((r) => r.skipReason === 'unverified')!;
    expect(unv).toMatchObject({ unitCents: null, marketCents: null, priceBasis: 'unchecked' });
    await expect(publishSupplySuggestion(unv.id, {}, 'k')).rejects.toMatchObject({ status: 409, code: 'QUARANTINED', details: { skipReason: 'unverified' } });
  });
});

describe('§PROVEEDORES-ANCLA · el portal de la tienda no cambia', () => {
  it('con escenario encendido, el portal sigue sin recibir nada del simulado de admin', async () => {
    set('checked');
    expect((await listSupplierRequests()).data).toEqual([]);
    expect((await listSupplierOffers()).data).toEqual([]);
    expect((await listSupplierPurchases()).data).toEqual([]);
  });
});
