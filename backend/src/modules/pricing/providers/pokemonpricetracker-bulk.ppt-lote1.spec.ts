import { ConfigService } from '@nestjs/config';
import { CardSet } from '@prisma/client';
import { PokemonPriceTrackerBulkProvider } from './pokemonpricetracker-bulk.provider';
import { PptApiClient } from './ppt-api.client';
// Forma REAL de la lista v2 de PPT (respuestas guardadas 2026-12-16, recortadas; sin credenciales).
import fixture from '../../../../test/fixtures/ppt/prismatic-070-131-y-magneton.json';

/**
 * §PPT-MEMORIA-TECHO Lote 1 — lectura de PPT: PPT-1 (llave exacta `tcgPlayerId`), PPT-2 (precio de
 * `variants[impresión]`), PPT-3 (`conditionUsed` ≠ Near Mint ⇒ `nonNm`).
 */
const SET = { id: 'local-prismatic', externalId: 'sv8pt5', name: 'Prismatic Evolutions' } as unknown as CardSet;

function cfg(): ConfigService {
  return {
    get: (k: string) =>
      k === 'POKEMONPRICETRACKER_API_KEY' ? 'test-key' : k === 'POKEMONPRICETRACKER_MARKET_FORMAT' ? 'usd_dollars' : undefined,
  } as unknown as ConfigService;
}

function mockBody(data: unknown[]): void {
  const body = { data, total: data.length, count: data.length, limit: 200, offset: 0, hasMore: false };
  global.fetch = jest.fn(async () => ({
    ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body),
  })) as unknown as typeof fetch;
}

async function rowsOf(data: unknown[]) {
  mockBody(data);
  const p = new PokemonPriceTrackerBulkProvider(cfg(), new PptApiClient(cfg()));
  return p.fetchPricesForSet({ set: SET, providerSetId: '23821' });
}

const entries = (fixture as { data: Array<Record<string, any>> }).data;
const [archaludon, pokeball, masterball, magneton] = entries;

describe('PPT lote 1 — PokemonPriceTrackerBulkProvider.mapEntry', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('PPT-1: cada entrada trae su tcgPlayerId EXACTO (entero) — los 3 Archaludon comparten número e impresión', async () => {
    const res = await rowsOf([archaludon, pokeball, masterball]);
    const holo = res.rows.filter((r) => r.finish === 'holofoil');
    expect(holo.map((r) => [r.tcgPlayerId, r.marketCents, r.number])).toEqual([
      [610425, 16, '070/131'],
      [610587, 32, '070/131'],
      [610688, 527, '070/131'],
    ]);
  });

  it('PPT-1: tcgPlayerId no numérico / ≤ 0 ⇒ la fila sale SIN llave (el ingest no la enlaza)', async () => {
    const res = await rowsOf([
      { ...pokeball, tcgPlayerId: '-9' },
      { ...pokeball, tcgPlayerId: 'abc' },
      { ...pokeball, tcgPlayerId: undefined },
    ]);
    // §PPT-26: id PRESENTE pero inválido (-9, 'abc') ⇒ la entrada se DESCARTA (badId); sin id ⇒ sale sin llave (no se enlaza).
    expect(res.rows).toHaveLength(1);
    expect(res.counters).toMatchObject({ badId: 2 });
    expect(res.rows.every((r) => r.tcgPlayerId === undefined)).toBe(true);
  });

  it('⭐ PPT-2: cada finish toma el precio de SU impresión (Holofoil 0.16 / Reverse Holofoil 0.18), no el de la primera', async () => {
    const res = await rowsOf([archaludon]);
    const byFinish = Object.fromEntries(res.rows.map((r) => [r.finish, r.marketCents]));
    expect(byFinish).toEqual({ holofoil: 16, reverse_holo: 18 });
  });

  it('PPT-2: si la carta NO tiene esa impresión ⇒ sin dato (nunca el precio de otra impresión)', async () => {
    const soloReverse = {
      ...archaludon,
      variants: { 'Reverse Holofoil': archaludon.variants['Reverse Holofoil'] },
      prices: { ...archaludon.prices, primaryPrinting: 'Holofoil' },
    };
    const res = await rowsOf([soloReverse]);
    expect(res.rows.map((r) => r.finish)).toEqual(['reverse_holo']);
    expect(res.rows.find((r) => r.finish === 'holofoil')).toBeUndefined();
  });

  it('PPT-2 (modo por impresión forzado): pide Reverse Holofoil ⇒ solo variants[Reverse Holofoil]; sin ella ⇒ nada', async () => {
    mockBody([archaludon, pokeball]);
    const p = new PokemonPriceTrackerBulkProvider(cfg(), new PptApiClient(cfg()));
    const res = await p.fetchPricesForSet({
      set: SET, providerSetId: '23821', fetchPrintings: true,
    } as any);
    const rev = res.rows.filter((r) => r.finish === 'reverse_holo');
    // Archaludon SÍ tiene Reverse Holofoil (0.18); el Poke Ball Pattern NO ⇒ sin fila (no hereda 0.32).
    expect(rev.map((r) => [r.tcgPlayerId, r.marketCents])).toEqual([[610425, 18]]);
  });

  it('PPT-3: conditionUsed ≠ Near Mint ⇒ nonNm=true; Near Mint ⇒ sin marca', async () => {
    // Magneton es de otro set en el fixture: se alinea el setId para que el barrido no lo descarte como foráneo.
    const res = await rowsOf([archaludon, { ...magneton, setId: 23821 }]);
    expect(res.rows.filter((r) => r.tcgPlayerId === 610425).every((r) => r.nonNm === undefined)).toBe(true);
    const mag = res.rows.filter((r) => String(r.number).startsWith('009'));
    expect(mag.map((r) => r.finish).sort()).toEqual(['first_edition_holofoil', 'holofoil']); // PPT-24: Unlimited Holofoil → holofoil (el ingest lo confirma con el producto)
    expect(mag.every((r) => r.nonNm === true)).toBe(true);
  });

  it('PPT-24: «Unlimited Holofoil» sale como holofoil con requiresProductFinish=holofoil (verificado=false: no alimenta availableFinishes)', async () => {
    const res = await rowsOf([{ ...magneton, setId: 23821 }]);
    // En el fixture Magneton es LP en ambas impresiones; aquí solo interesa el mapeo del alias.
    const unl = res.rows.find((r) => r.finish === 'holofoil');
    expect(unl).toBeDefined();
    expect(unl!.requiresProductFinish).toBe('holofoil');
    expect(unl!.finishAliasVerified).toBe(false);
    // la 1st Edition NO exige nada del producto
    expect(res.rows.find((r) => r.finish === 'first_edition_holofoil')!.requiresProductFinish).toBeUndefined();
  });

  it('PPT-26 hostil: ids 2^31 / 1e21 / basura y precio 1e12 mezclados con válidas ⇒ las válidas pasan, lo malo se cuenta (badId/badPrice), nunca excepción', async () => {
    const res = await rowsOf([
      { ...archaludon, tcgPlayerId: '2147483648' }, // 2^31
      { ...archaludon, tcgPlayerId: '1e21' },
      { ...archaludon, tcgPlayerId: 1e21 },
      { ...pokeball, tcgPlayerId: '610587', prices: { market: 1e12, primaryPrinting: 'Holofoil' }, variants: { Holofoil: { printing: 'Holofoil', marketPrice: 1e12, conditionUsed: 'Near Mint Holofoil' } } },
      masterball, // válida
      null,
    ]);
    expect(res.rows.map((r) => r.tcgPlayerId)).toEqual([610688]);
    expect(res.counters).toMatchObject({ badId: 3, badPrice: 1, notObject: 1 });
  });

  it('PPT-26: una entrada que EXPLOTA al mapear no tumba el barrido (try/catch por entrada)', async () => {
    const real = (PokemonPriceTrackerBulkProvider.prototype as any).mapEntry;
    let n = 0;
    const spy = jest.spyOn(PokemonPriceTrackerBulkProvider.prototype as any, 'mapEntry').mockImplementation(function (this: unknown, ...a: unknown[]) {
      if (n++ === 0) throw new Error('boom');
      return real.apply(this, a);
    });
    const res = await rowsOf([pokeball, masterball]);
    spy.mockRestore();
    expect(res.requestOk).toBe(true);
    expect(res.rows.map((r) => r.tcgPlayerId)).toEqual([610688]);
  });

  it('PPT-27a: fetchFreshForCards acepta SOLO la entrada con el id pedido (eco con otras entradas / sin id ⇒ ignoradas)', async () => {
    const mk = (id: unknown, cents: number) => ({ tcgPlayerId: id, prices: { market: cents / 100, primaryPrinting: 'Holofoil' } });
    mockBody([mk('999', 9000), mk(undefined, 8000), mk('610425', 16)]);
    const p = new PokemonPriceTrackerBulkProvider(cfg(), new PptApiClient(cfg()));
    const res = await p.fetchFreshForCards([{ cardId: 'c1', tcgplayerId: '610425', finishes: ['holofoil'] } as any]);
    expect(res.rows.map((r) => r.marketCents)).toEqual([16]);
  });

  it('PE-13: el refresco puntual manda `tcgPlayerId` (PPT responde 400 a `tcgplayerId`) y nunca una lista con comas', async () => {
    mockBody([{ tcgPlayerId: '610425', prices: { market: 0.16, primaryPrinting: 'Holofoil' } }]);
    const p = new PokemonPriceTrackerBulkProvider(cfg(), new PptApiClient(cfg()));
    await p.fetchFreshForCards([{ cardId: 'c1', tcgplayerId: '610425', finishes: ['holofoil'] } as any]);
    const url = String((global.fetch as jest.Mock).mock.calls[0][0]);
    expect(url).toContain('tcgPlayerId=610425');
    expect(url).not.toContain('tcgplayerId=');
    expect(url).not.toMatch(/tcgPlayerId=[^&]*%2C/);
  });

  describe('PPT-S5: refresco puntual comparte tope de precio y regla de colisión con la ruta de lista', () => {
    const mk = (id: string, dollars: number, printing = 'Holofoil') => ({ tcgPlayerId: id, prices: { market: dollars, primaryPrinting: printing } });
    const fresh = async (data: unknown[]) => {
      mockBody(data);
      const p = new PokemonPriceTrackerBulkProvider(cfg(), new PptApiClient(cfg()));
      return (await p.fetchFreshForCards([{ cardId: 'c1', tcgplayerId: '610425', finishes: ['holofoil'] } as any])).rows.map((r) => r.marketCents);
    };
    it('repro seguridad: mismo id con precios 1 000 000 y 1e12 ⇒ nada (ambos fuera de tope)', async () => {
      expect(await fresh([mk('610425', 1_000_000), mk('610425', 1e12)])).toEqual([]);
    });
    it('precio sobre el tope (US$ 100 001) ⇒ no se devuelve; en el tope (US$ 100 000) ⇒ sí', async () => {
      expect(await fresh([mk('610425', 100_001)])).toEqual([]);
      expect(await fresh([mk('610425', 100_000)])).toEqual([10_000_000]);
    });
    it('mismo id y acabado con precio distinto (700 vs 9000) ⇒ ninguna gana; igual precio ⇒ una', async () => {
      expect(await fresh([mk('610425', 7), mk('610425', 90)])).toEqual([]);
      expect(await fresh([mk('610425', 7), mk('610425', 7)])).toEqual([700]);
    });
  });
});
