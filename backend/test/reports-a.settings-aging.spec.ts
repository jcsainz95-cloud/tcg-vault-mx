/**
 * §REPORTES-A (RA-4, RA-7) — validadores de los ajustes (bordes por campo) y fronteras de las cubetas de antigüedad; máscara del operador.
 */
import { REPORT_SETTING_DEFAULTS, REPORT_SETTING_VALIDATORS, JUNTA_SECTION_IDS } from '../src/modules/admin/reports-a/report-settings';
import { maskCents, ReportsAService } from '../src/modules/admin/reports-a/reports-a.service';
import { SETTING_DEFAULTS, SETTING_DTO_MAP, SETTING_VALIDATORS, SettingKey } from '../src/modules/settings/settings.constants';

const ok = (f: keyof typeof REPORT_SETTING_VALIDATORS, v: unknown) => REPORT_SETTING_VALIDATORS[f](v) === null;

describe('ajustes de reportes — bordes por campo (RA-4)', () => {
  const ranges: [keyof typeof REPORT_SETTING_VALIDATORS, number, number, boolean][] = [
    ['attentionBps', 1, 5000, false],
    ['marginDropBps', 1, 2000, false],
    ['minMarginBps', 0, 10000, true],
    ['monthlyGoalCents', 1, 10_000_000_000, true],
    ['idleDays', 7, 730, false],
    ['rankingSize', 3, 20, false],
  ];
  for (const [f, lo, hi, nullable] of ranges) {
    it(`${f}: ${lo}..${hi}${nullable ? ' o null' : ''}`, () => {
      expect(ok(f, lo)).toBe(true);
      expect(ok(f, hi)).toBe(true);
      expect(ok(f, lo - 1)).toBe(false);
      expect(ok(f, hi + 1)).toBe(false);
      expect(ok(f, 1.5 + lo)).toBe(false);
      expect(ok(f, 'x')).toBe(false);
      expect(ok(f, String(lo))).toBe(false);
      expect(ok(f, undefined)).toBe(false);
      expect(ok(f, Number.NaN)).toBe(false);
      expect(ok(f, Infinity)).toBe(false);
      expect(ok(f, null)).toBe(nullable);
    });
  }
  it('juntaSections: arreglo sin repetidos de los 6 ids; [] válido; desconocido y repetido no', () => {
    expect(ok('juntaSections', [])).toBe(true);
    expect(ok('juntaSections', [...JUNTA_SECTION_IDS].reverse())).toBe(true);
    expect(ok('juntaSections', ['trend', 'trend'])).toBe(false);
    expect(ok('juntaSections', ['nope'])).toBe(false);
    expect(ok('juntaSections', 'trend')).toBe(false);
    expect(ok('juntaSections', [1])).toBe(false);
    expect(ok('juntaSections', null)).toBe(false);
  });
  it('defectos del contrato §3', () => {
    expect(REPORT_SETTING_DEFAULTS).toEqual({ attentionBps: 500, marginDropBps: 100, minMarginBps: null, monthlyGoalCents: null, idleDays: 90, juntaSections: ['trend', 'byLine', 'topSets', 'goals', 'toDate', 'queues'], rankingSize: 5 });
  });
  it('las claves están en SettingKey con su defecto y validador, y NO en SETTING_DTO_MAP (PUT /admin/settings ⇒ 422)', () => {
    const keys = ['reports_attention_bps', 'reports_margin_drop_bps', 'reports_min_margin_bps', 'reports_sales_goal_month_cents', 'reports_idle_days', 'reports_junta_sections', 'reports_ranking_size'];
    for (const k of keys) {
      expect(Object.values(SettingKey)).toContain(k);
      expect(k in SETTING_DEFAULTS).toBe(true);
      expect(typeof (SETTING_VALIDATORS as Record<string, unknown>)[k]).toBe('function');
      expect(Object.values(SETTING_DTO_MAP)).not.toContain(k);
    }
  });
});

describe('antigüedad (RA-7)', () => {
  it('fronteras 30/31, 60/61, 90/91, 180/181', () => {
    const k = ReportsAService.bucketKeyOfAge;
    expect([0, 30, 31, 60, 61, 90, 91, 180, 181, 5000].map(k)).toEqual(['0-30', '0-30', '31-60', '31-60', '61-90', '61-90', '91-180', '91-180', '181+', '181+']);
  });
});

describe('máscara del operador (RA-3): todo *Cents ⇒ null, forma estable', () => {
  it('recorre anidado y arreglos; conserva conteos', () => {
    const out = maskCents({ pieces: 3, costCents: 100, daysOfInventory: 12.5, buckets: [{ key: 'a', pieces: 1, listCents: 5, deep: { xCents: 1, n: 2 } }], idle: { shareBps: 100, costCents: 9 } });
    expect(out).toEqual({ pieces: 3, costCents: null, daysOfInventory: null, buckets: [{ key: 'a', pieces: 1, listCents: null, deep: { xCents: null, n: 2 } }], idle: { shareBps: 100, costCents: null } });
  });
});
