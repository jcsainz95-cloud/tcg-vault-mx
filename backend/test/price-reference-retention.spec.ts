import { PriceReferenceRetentionService, RETENTION_PAUSE_MS, retentionCutoffDay, retentionDaysFor } from '../src/modules/pricing/price-reference-retention.service';

describe('§PRECIOS-RETENCION — plazo y corte', () => {
  it('plazo = max(14, frescura + 7): el dial solo puede alargarlo', () => {
    expect([1, 6, 7, 8, 30].map(retentionDaysFor)).toEqual([14, 14, 14, 15, 37]);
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
