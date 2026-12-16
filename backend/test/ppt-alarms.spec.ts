import { PptSyncStateService, PptSyncState } from '../src/modules/pricing/ppt-sync-state.service';

/** §PPT-25 (c) — umbrales de las tres alarmas: justo debajo ⇒ nada; en el umbral ⇒ una. */
describe('PPT-25 umbrales de alarma', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const base = (o: Partial<PptSyncState>): PptSyncState => ({
    day: '2026-12-16', entries: 0, unlinked: 0, nonNm: 0, badId: 0, badPrice: 0, condMissing: 0, noFinish: 0, noMarket: 0,
    ambiguousFinish: 0, persistFailed: 0, captured: 0, setsFallidos: 0, pendingByPpt22: 0, publishedSeen: 0,
    lastCaptureAt: '2026-12-16T01:00:00Z', since: '2026-12-01', ...o,
  });
  const types = (o: Partial<PptSyncState>): string[] => PptSyncStateService.alarmsFor(base(o), now).map((a) => a.type);

  it('sin-enlace: >20 % Y ≥100 entradas', () => {
    expect(types({ entries: 99, unlinked: 99 })).toEqual([]); // 100 % pero < 100 entradas
    expect(types({ entries: 100, unlinked: 20 })).toEqual([]); // exactamente 20 % no es «>20 %»
    expect(types({ entries: 100, unlinked: 21 })).toEqual(['sin-enlace']);
  });

  it('sin-captura: > 2 días UTC desde la última captura; nunca capturó ⇒ cuenta desde `since`', () => {
    expect(types({ lastCaptureAt: '2026-12-14T23:59:00Z' })).toEqual([]); // 2 días
    expect(types({ lastCaptureAt: '2026-12-13T00:01:00Z' })).toEqual(['sin-captura']); // 3 días
    expect(types({ lastCaptureAt: null, since: '2026-12-14' })).toEqual([]);
    expect(types({ lastCaptureAt: null, since: '2026-12-13' })).toEqual(['sin-captura']);
  });

  it('pendientes: ≥50 piezas, o ≥1 % de las publicadas', () => {
    expect(types({ pendingByPpt22: 49, publishedSeen: 10_000 })).toEqual([]);
    expect(types({ pendingByPpt22: 50, publishedSeen: 10_000 })).toEqual(['pendientes']);
    expect(types({ pendingByPpt22: 1, publishedSeen: 101 })).toEqual([]); // < 1 %
    expect(types({ pendingByPpt22: 1, publishedSeen: 100 })).toEqual(['pendientes']); // = 1 %
    expect(types({ pendingByPpt22: 0, publishedSeen: 0 })).toEqual([]);
  });

  it('el contador del día de AYER no dispara las alarmas diarias', () => {
    expect(types({ day: '2026-12-15', entries: 500, unlinked: 500, pendingByPpt22: 99, publishedSeen: 100 })).toEqual([]);
  });
});
