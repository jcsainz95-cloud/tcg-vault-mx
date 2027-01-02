/** §MOTOR-CARTAS B2/B3 — modo de fuente y apagón de pokemontcg.io: desde el apagón no se abre red. */
import { effectiveCatalogSource, isPokemonTcgRetired, pokemontcgSunsetDate } from '../src/modules/catalog/catalog-source';
import { PokemonTcgIoClient } from '../src/modules/catalog/pokemontcg-io.client';
import { PokemonTcgIoProvider } from '../src/modules/pricing/providers/pokemontcg-io.provider';
import { SETTING_DEFAULTS, SettingKey } from '../src/modules/settings/settings.constants';

const config = { get: () => undefined } as never;
const dial = (v: string) => ({ getString: async () => v });

describe('§MOTOR-CARTAS B2: modo efectivo', () => {
  const previous = process.env.POKEMONTCG_SUNSET_DATE;
  afterEach(() => {
    process.env.POKEMONTCG_SUNSET_DATE = previous;
    jest.restoreAllMocks();
  });

  it('el default del dial es tcgcsv y solo el literal pokemontcg_first revierte', async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>)[SettingKey.CATALOG_SOURCE]).toBe('tcgcsv');
    const before = new Date('2027-02-28T23:59:59Z');
    process.env.POKEMONTCG_SUNSET_DATE = '';
    expect(await effectiveCatalogSource(dial('pokemontcg_first'), before)).toBe('pokemontcg_first');
    expect(await effectiveCatalogSource(dial('tcgcsv'), before)).toBe('tcgcsv');
    expect(await effectiveCatalogSource(dial('basura'), before)).toBe('tcgcsv');
    expect(await effectiveCatalogSource(undefined, before)).toBe('tcgcsv');
  });

  it('sin env, el apagón es el 2027-03-01 UTC y desde ese instante el dial no manda', async () => {
    delete process.env.POKEMONTCG_SUNSET_DATE;
    expect(pokemontcgSunsetDate().toISOString()).toBe('2027-03-01T00:00:00.000Z');
    expect(isPokemonTcgRetired(new Date('2027-02-28T23:59:59Z'))).toBe(false);
    expect(await effectiveCatalogSource(dial('pokemontcg_first'), new Date('2027-03-01T00:00:00Z'))).toBe('tcgcsv');
  });

  it('C6: con el apagón en el pasado, el cliente y el proveedor no abren red, no reintentan y no esperan', async () => {
    process.env.POKEMONTCG_SUNSET_DATE = '2020-01-01';
    const net = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no debía abrirse red'));
    const client = new PokemonTcgIoClient(config);
    const sleep = jest.spyOn(client as unknown as { sleep: () => Promise<void> }, 'sleep');
    await expect(client.getSets()).rejects.toThrow(/retirado/);
    await expect(client.getCardsBySet('sv8', 1)).rejects.toThrow(/retirado/);
    await expect(client.runPatient(() => client.getSets())).rejects.toThrow(/retirado/);
    const provider = new PokemonTcgIoProvider(config);
    expect(await provider.fetchPrice({ card: { externalId: 'sv8-1' }, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal' } as never)).toBeNull();
    expect(await provider.fetchFreshForCards([{ cardId: 'c', externalId: 'sv8-1', finishes: ['normal'] } as never])).toEqual({ rows: [], requestOk: false, dailyLimited: false });
    expect(net).not.toHaveBeenCalled();
    expect(sleep).not.toHaveBeenCalled();
  });

  it('QA-PRM-EMPTY: un 200 sin `data` en la lista de sets no es una respuesta', async () => {
    delete process.env.POKEMONTCG_SUNSET_DATE;
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => ({ data: [] }) } as unknown as Response);
    await expect(new PokemonTcgIoClient(config).getSets()).rejects.toThrow(/sin datos/);
  });

  it('B3: una carta `tcgcsv:` nunca se consulta en pokemontcg.io, tampoco antes del apagón', async () => {
    const net = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    const provider = new PokemonTcgIoProvider(config);
    expect(await provider.fetchPrice({ card: { externalId: 'tcgcsv:7' }, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal' } as never)).toBeNull();
    await provider.fetchFreshForCards([{ cardId: 'c', externalId: 'tcgcsv:7', finishes: ['normal'] } as never]);
    expect(net).not.toHaveBeenCalled();
    await provider.fetchFreshForCards([{ cardId: 'c', externalId: 'sv8-1', finishes: ['normal'] } as never]);
    expect(net).toHaveBeenCalledTimes(1); // control: la carta normal sí se consulta
  });
});
