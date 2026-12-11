import type { AppLocale } from '@/i18n/routing';
import { fmtPct } from '@/lib/reports/comparison';

/** Porcentaje del servidor (puntos base) con un decimal fijo; `null`/ausente ⇒ «—» (nunca 0 %). */
export function pctText(bps: number | null | undefined, locale: AppLocale): string {
  return fmtPct(bps ?? null, locale, false) ?? '—';
}

/**
 * Captura del dueño: un decimal escrito (`'1,250.50'`, `'5'`, `'0.5'`) → entero ×100 (pesos → centavos, % → puntos base).
 * `null` si no es un número ≥ 0 con hasta 2 decimales. Es CAPTURA (convierte lo que se teclea), no cálculo de negocio.
 */
export function decimalTimes100(raw: string): number | null {
  const s = raw.trim().replace(/[$%\s,]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [w, c = ''] = s.split('.');
  return Number(w) * 100 + Number(c.padEnd(2, '0'));
}
/** Inverso para precargar el campo: 500 → '5', 12050 → '120.5'. */
export function times100ToDecimal(n: number): string {
  return String(n / 100);
}
