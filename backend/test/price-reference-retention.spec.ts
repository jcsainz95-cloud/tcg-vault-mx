import { PriceSource } from '@prisma/client';
import { PPT_LINKED_FRESHNESS_DAYS } from '../src/modules/pricing/pricing.service';
import { PriceReferenceRetentionService, RETENTION_DAYS_BY_SOURCE, RETENTION_PAUSE_MS, retentionCutoffDay, retentionDaysBySource, retentionDaysFor } from '../src/modules/pricing/price-reference-retention.service';

describe('§PRECIOS-RETENCION — plazo y corte', () => {
  it('plazo = max(14, frescura + 7): el dial solo puede alargarlo', () => {
    expect([1, 6, 7, 8, 30].map((d) => retentionDaysFor(d))).toEqual([14, 14, 14, 15, 37]);
  });

  it('§PRECIOS-RETENCION-2 B1: la tabla de días por fuente (TCGplayer en espera del dueño; sellado, manual y poketrace no se tocan)', () => {
    expect(RETENTION_DAYS_BY_SOURCE).toEqual({
      cardmarket: 14, tcgdex: 14, tcgcsv_singles: null, pokemonpricetracker: 30, pokemontcg_io: 14, tcgcsv: null, manual: null, poketrace: null,
    });
    // Toda fuente del schema tiene decisión (además de lo que ya exige el tipo).
    expect(Object.keys(RETENTION_DAYS_BY_SOURCE).sort()).toEqual(Object.values(PriceSource).sort());
    expect(retentionDaysBySource(7)).toEqual({ cardmarket: 14, tcgdex: 14, pokemonpricetracker: 30, pokemontcg_io: 14 });
    expect(retentionDaysBySource(30)).toEqual({ cardmarket: 37, tcgdex: 37, pokemonpricetracker: 37, pokemontcg_io: 37 });
  });

  it('§PRECIOS-RETENCION-2: piso por fuente = max(14, tabla, frescura + 7); PPT nunca bajo su ventana de lectura', () => {
    const low = { ...RETENTION_DAYS_BY_SOURCE, tcgcsv_singles: 1, pokemonpricetracker: 5, pokemontcg_io: 0 };
    expect(retentionDaysBySource(1, low)).toEqual({ cardmarket: 14, tcgdex: 14, tcgcsv_singles: 14, pokemonpricetracker: PPT_LINKED_FRESHNESS_DAYS, pokemontcg_io: 14 });
    // Las dos respuestas posibles del dueño para TCGplayer.
    for (const days of [30, 14]) expect(retentionDaysBySource(7, { ...RETENTION_DAYS_BY_SOURCE, tcgcsv_singles: days }).tcgcsv_singles).toBe(days);
    expect(retentionDaysFor(7, 45, 'tcgdex')).toBe(45);
  });

  it('el corte es el día UTC de hoy menos el plazo, igual al principio y al final del día', () => {
    expect(retentionCutoffDay(14, new Date('2026-12-28T00:00:00.000Z'))).toBe('2026-12-14');
    expect(retentionCutoffDay(14, new Date('2026-12-28T23:59:59.999Z'))).toBe('2026-12-14');
    // En México aún es 27; el corte sigue el calendario UTC (el de `capturedDate`).
    expect(retentionCutoffDay(14, new Date('2026-12-27T20:00:00.000-06:00'))).toBe('2026-12-14');
  });

  it('un plazo que saque el corte del calendario falla (no se borra con una fecha rara)', () => {
    expect(() => retentionCutoffDay(10_000_007, new Date('2026-12-28T12:00:00Z'))).toThrow(RangeError);
    expect(() => retentionCutoffDay(1_000_000, new Date('2026-12-28T12:00:00Z'))).toThrow(RangeError);
  });
});

describe('§PRECIOS-RETENCION — respiro entre lotes (PR-S2)', () => {
  afterEach(() => jest.restoreAllMocks());

  /** Un bloque de cartas por cada número: filas que borra su único lote. */
  async function pausesFor(deletedPerChunk: number[]): Promise<number> {
    let chunk = 0;
    let batch = 0;
    const prisma = {
      card: { findMany: async () => (chunk < deletedPerChunk.length ? [{ id: `c${(chunk += 1)}` }] : []) },
      auditLog: { create: async () => ({}) },
      $queryRaw: async () => [], // sin cursor de una corrida anterior
      $transaction: async () => {
        const n = deletedPerChunk[batch++];
        return n > 0 ? [{ source: 'tcgdex', n }] : [];
      },
    };
    const job = new PriceReferenceRetentionService(prisma as never, { getRaw: async () => 7 } as never);
    const spy = jest.spyOn(global, 'setTimeout');
    const res = await job.run();
    expect(res.batches).toBe(deletedPerChunk.length);
    const pauses = spy.mock.calls.filter((c) => c[1] === RETENTION_PAUSE_MS).length;
    spy.mockRestore();
    return pauses;
  }

  it('lotes que borran 0 no pausan', async () => {
    expect(await pausesFor([0, 0, 0, 0])).toBe(0);
  });

  it('pausa una vez tras cada lote que borró algo y tiene un lote después', async () => {
    expect(await pausesFor([0, 5, 0, 0])).toBe(1);
    expect(await pausesFor([5, 3, 0])).toBe(2);
  });
});
