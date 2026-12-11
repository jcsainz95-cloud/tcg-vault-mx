/**
 * report-settings.ts — §REPORTES-A (API_CONTRACT_REPORTES_A §3): los ajustes de los reportes (umbrales, meta, margen mínimo, días
 * parado, secciones de la Junta, tamaño de los rankings). Viven como filas de `ConfigSetting` (clave + defecto + validador, patrón
 * `SettingKey`) y NO están en `SETTING_DTO_MAP`: `PUT /admin/settings` con estas claves da 422 y `GET /admin/settings` no las lista;
 * su única puerta es `GET/PUT /admin/reports/settings`. Sin dependencias (lo importa `settings.constants.ts`).
 */
export const JUNTA_SECTION_IDS = ['trend', 'byLine', 'topSets', 'goals', 'toDate', 'queues'] as const;
export type JuntaSectionId = (typeof JUNTA_SECTION_IDS)[number];

export const REPORT_SETTING_KEYS = {
  attentionBps: 'reports_attention_bps',
  marginDropBps: 'reports_margin_drop_bps',
  minMarginBps: 'reports_min_margin_bps',
  monthlyGoalCents: 'reports_sales_goal_month_cents',
  idleDays: 'reports_idle_days',
  juntaSections: 'reports_junta_sections',
  rankingSize: 'reports_ranking_size',
} as const;
export type ReportSettingField = keyof typeof REPORT_SETTING_KEYS;
export const REPORT_SETTING_FIELDS = Object.keys(REPORT_SETTING_KEYS) as ReportSettingField[];

export interface ReportSettings {
  attentionBps: number;
  marginDropBps: number;
  minMarginBps: number | null;
  monthlyGoalCents: number | null;
  idleDays: number;
  juntaSections: JuntaSectionId[];
  rankingSize: number;
}

export const REPORT_SETTING_DEFAULTS: ReportSettings = {
  attentionBps: 500,
  marginDropBps: 100,
  minMarginBps: null,
  monthlyGoalCents: null,
  idleDays: 90,
  juntaSections: [...JUNTA_SECTION_IDS],
  rankingSize: 5,
};

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const intIn = (lo: number, hi: number) => (v: unknown): string | null => (isInt(v) && v >= lo && v <= hi ? null : `must be an integer in [${lo}, ${hi}]`);
const intInOrNull = (lo: number, hi: number) => (v: unknown): string | null => (v === null ? null : intIn(lo, hi)(v));

/** Validador por campo; `null` = «volver al defecto» se resuelve ANTES (en el servicio) para los campos no anulables. */
export const REPORT_SETTING_VALIDATORS: Record<ReportSettingField, (v: unknown) => string | null> = {
  attentionBps: intIn(1, 5000),
  marginDropBps: intIn(1, 2000),
  minMarginBps: intInOrNull(0, 10000),
  monthlyGoalCents: intInOrNull(1, 10_000_000_000),
  idleDays: intIn(7, 730),
  juntaSections: (v) => {
    if (!Array.isArray(v)) return 'must be an array of section ids';
    const seen = new Set<string>();
    for (const x of v) {
      if (typeof x !== 'string' || !(JUNTA_SECTION_IDS as readonly string[]).includes(x)) return `unknown section id (allowed: ${JUNTA_SECTION_IDS.join(', ')})`;
      if (seen.has(x)) return 'section ids must not repeat';
      seen.add(x);
    }
    return null;
  },
  rankingSize: intIn(3, 20),
};
