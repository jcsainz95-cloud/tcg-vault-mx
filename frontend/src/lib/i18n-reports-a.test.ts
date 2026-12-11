// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import es from '../../messages/es.json';
import en from '../../messages/en.json';

/**
 * §REPORTES-A · RA-2 — cierre de i18n de las pantallas nuevas: toda clave ESTÁTICA que piden (`t('a.b')` con su
 * `useTranslations('ns')`) existe como TEXTO (no como objeto) en es y en en. Cazó un choque `profit` (cifra) vs `profit.*` (sección).
 */
const SRC = join(process.cwd(), 'src');
const ADMIN = 'app/[locale]/(admin)/admin';
const dirs = [`components/reports`, `${ADMIN}/reportes`, `${ADMIN}/m7`, `${ADMIN}/m9`, `${ADMIN}/marketing`];
const only = /(ReportHeadline|KeyFigure|PnlFigures|QuestionSection|QueueBars|BoardView|PurchasesView|StockView|OpsView|SettingsView|FinanceQuestions|FixedCosts|Consolidated|M7View|SalesReportHead|SalesTab|ResumenScreen|ToDateStrip)\.tsx$/;
const walk = (d: string, out: string[] = []): string[] => {
  for (const e of readdirSync(d)) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (only.test(e)) out.push(p);
  }
  return out;
};
const get = (root: unknown, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), root);

describe('claves de i18n de los reportes nuevos', () => {
  const files = dirs.flatMap((d) => walk(join(SRC, d)));
  it('hay ficheros que medir', () => expect(files.length).toBeGreaterThanOrEqual(15));
  it('cada clave estática existe como texto en es y en', () => {
    const missing: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      // Una misma variable (`t`) puede abrirse con varios espacios en el mismo fichero: basta que la clave exista en alguno.
      const ns: Record<string, string[]> = {};
      for (const m of src.matchAll(/const (\w+) = useTranslations\('([^']+)'\)/g)) (ns[m[1]] ??= []).push(m[2]);
      for (const m of src.matchAll(/\b(\w+)(?:\.rich)?\('([\w.]+)'/g)) {
        const bases = ns[m[1]];
        if (!bases) continue;
        for (const [name, msgs] of [['es', es], ['en', en]] as const) {
          if (!bases.some((b) => typeof get(msgs, `${b}.${m[2]}`) === 'string')) missing.push(`${name}: ${bases.join('|')}.${m[2]} (${f.split('/').pop()})`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
