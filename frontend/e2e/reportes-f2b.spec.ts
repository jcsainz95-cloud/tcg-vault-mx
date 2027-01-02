import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { IS_REAL, loginAs } from './utils/auth';
import { openFolds } from './utils/folds';

/**
 * §REPORTES-CEO F2b + cierre de F2a (mocks: servidor falso `src/lib/mock/pnl-lines.ts`, forma exacta del contrato). Asierta ESTRUCTURA
 * y la paridad que el contrato promete (Σ de las cinco columnas = Total en lo que se VE); contra el backend real lo mide QA con el stack.
 */
const LINES = ['sealed', 'raw', 'graded', 'accessory', 'unassigned'] as const;
/** Día fijo a mitad de mes (no último de mes/trimestre): «a la fecha» depende del día de hoy (m-7: el último día ya es periodo cerrado). */
const MID_MONTH = '2026-11-15T18:00:00Z';
/** Lo de siempre (§REPORTES-TABLERO «se conserva debajo»): se abre el bloque, se espera su contenido y se abren sus tablas. */
async function openLegacy(page: Page, ready: string) {
  await page.getByTestId('fold-legacy').locator('summary').first().click();
  await expect(page.getByTestId(ready)).toBeAttached();
  await openFolds(page);
}
const cents = (s: string) => Number(s.replace(/[^\d−-]/g, '').replace('−', '-'));

test.describe('admin · Finanzas › Resultado por línea y Consolidados (F2b)', () => {
  test.skip(IS_REAL, 'las cifras dependen del seed: en real lo mide QA con el stack');

  test('escritorio: 6 columnas, Σ líneas = Total en pantalla, memo aparte, Marketplace reservado y Consolidados mes → año', async ({ page }) => {
    await page.clock.setFixedTime(MID_MONTH);
    await loginAs(page, 'admin');
    await page.goto('/es/admin/m7');
    await openLegacy(page, 'pnl-lines-table');
    const table = page.getByTestId('pnl-lines-table');
    await expect(table).toBeVisible();
    await expect(page.getByTestId('pnl-lines')).toContainText(t('es', 'admin.m7.lines.title'));
    for (const l of [...LINES, 'total'] as const) await expect(page.getByTestId(`pl-head-${l}`)).toBeVisible();
    for (const row of ['grossSales', 'netSales', 'cogs', 'contribution']) {
      let sum = 0;
      for (const l of LINES) sum += cents((await page.getByTestId(`pl-${row}-${l}`).locator('span').first().innerText()) || '0');
      expect(sum, row).toBe(cents(await page.getByTestId(`pl-${row}-total`).locator('span').first().innerText()));
    }
    await expect(page.getByTestId('pnl-lines-memo')).toContainText(t('es', 'admin.m7.lines.memo.title'));
    await expect(page.getByTestId('pnl-lines-marketplace')).toContainText(t('es', 'admin.m7.lines.marketplace.reserved'));
    // Sin jerga interna.
    for (const jerga of ['MTD', 'YTD', 'basis', 'clamped', 'unassigned', 'bps']) await expect(page.getByTestId('pnl-lines')).not.toContainText(jerga);

    const cons = page.getByTestId('pnl-consolidated');
    await expect(cons.getByTestId('cons-todate')).toContainText(t('es', 'admin.reports.compare.toDate.month'));
    for (const [unit, key] of [['quarter', 'Trimestre'], ['semester', 'Semestre'], ['year', 'Año']] as const) {
      await cons.getByRole('button', { name: key, exact: true }).click();
      await expect(page.getByTestId('cons-table')).toHaveAttribute('data-unit', unit);
      await expect(cons.getByTestId('cons-todate')).toContainText(t('es', `admin.reports.compare.toDate.${unit === 'year' ? 'year' : unit}`));
    }
  });

  test('celular (375 px): una línea junto al Total, sin desbordar la página; tabla de consolidados con desplazamiento propio', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, 'admin');
    await page.goto('/es/admin/m7');
    await openLegacy(page, 'pnl-lines-table');
    await expect(page.getByTestId('pnl-lines-table')).toBeVisible();
    await expect(page.getByTestId('pnl-lines-picker')).toBeVisible();
    await expect(page.getByTestId('pl-head-sealed')).toBeVisible();
    await expect(page.getByTestId('pl-head-raw')).toBeHidden();
    await expect(page.getByTestId('pl-head-total')).toBeVisible();
    await page.getByTestId('pnl-lines-picker').getByRole('button', { name: t('es', 'admin.m7.lines.line.graded'), exact: true }).click();
    await expect(page.getByTestId('pl-head-graded')).toBeVisible();
    await expect(page.getByTestId('pl-head-sealed')).toBeHidden();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    // Consolidados: la tabla se desplaza dentro de su caja y arranca mostrando el periodo en curso (la última columna).
    const sc = page.getByTestId('cons-scroller');
    await expect(sc).toBeVisible();
    const m = await sc.evaluate((el) => ({ scrollable: el.scrollWidth > el.clientWidth, atEnd: Math.abs(el.scrollLeft + el.clientWidth - el.scrollWidth) <= 2 }));
    expect(m).toEqual({ scrollable: true, atEnd: true });
  });

  test('aviso de reparto dudoso: allocationMismatchOrders > 0 se ve junto a la tabla', async ({ page }) => {
    await page.addInitScript(() => window.sessionStorage.setItem('tcg.mock.allocationMismatch', '2'));
    await loginAs(page, 'admin');
    await page.goto('/es/admin/m7');
    await openLegacy(page, 'pnl-lines-table');
    await expect(page.getByTestId('pnl-lines-mismatch')).toContainText('2 pedidos');
  });

  test('Junta: franja «A la fecha» con mes, trimestre, semestre y año en curso; el operador no la ve', async ({ page }) => {
    await page.clock.setFixedTime(MID_MONTH);
    await loginAs(page, 'admin');
    await page.goto('/es/admin/reportes');
    await openLegacy(page, 'franja-to-date');
    const strip = page.getByTestId('franja-to-date');
    await expect(strip).toBeVisible();
    for (const u of ['month', 'quarter', 'semester', 'year']) {
      const col = page.getByTestId(`to-date-${u}`);
      await expect(col).toHaveAttribute('data-todate', 'true');
      await expect(col.getByTestId('to-date-value')).toHaveCount(3);
    }
    await expect(strip).toContainText(t('es', 'admin.reports.kit.result.before'));
  });

  test('último día del mes (30 nov): el mes ya es periodo cerrado (sin «a la fecha») y trimestre, semestre y año siguen en curso', async ({ page }) => {
    await page.clock.setFixedTime('2026-11-30T18:00:00Z');
    await loginAs(page, 'admin');
    await page.goto('/es/admin/reportes');
    await openLegacy(page, 'franja-to-date');
    await expect(page.getByTestId('franja-to-date')).toBeVisible();
    await expect(page.getByTestId('to-date-month')).toHaveAttribute('data-todate', 'false');
    for (const u of ['quarter', 'semester', 'year']) await expect(page.getByTestId(`to-date-${u}`)).toHaveAttribute('data-todate', 'true');
  });

  test('operador: Finanzas le sale restringida, sin secciones ni importes', async ({ page }) => {
    await loginAs(page, 'operator');
    await page.addInitScript(() => window.localStorage.setItem('tcg.role', 'vault_operator'));
    await page.goto('/es/admin/m7');
    await expect(page.getByText(t('es', 'admin.superAdminGateTitle'))).toBeVisible();
    await expect(page.getByTestId('pnl-lines')).toHaveCount(0);
    await expect(page.getByTestId('pnl-consolidated')).toHaveCount(0);
  });
});

test.describe('admin · enlaces de periodo en los tableros', () => {
  test.skip(IS_REAL, 'mock');
  const PATHS = ['/es/admin/reportes', '/es/admin/m7', '/es/admin/m9', '/es/admin/reportes/compras', '/es/admin/reportes/operacion'];
  const fallback = () => t('es', 'admin.reports.period.fallback');

  test('«Todo» abre en todos sin aviso de caída (ya no hay tope de 366 días)', async ({ page }) => {
    await loginAs(page, 'admin');
    for (const path of PATHS) {
      await page.goto(`${path}?preset=all`);
      await expect(page.getByTestId('preset-all'), path).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('status').filter({ hasText: 'no está disponible' }), path).toHaveCount(0);
      await expect(page).toHaveURL(/preset=all/);
    }
  });

  test('fecha inexistente ⇒ «Ese periodo no es válido»', async ({ page }) => {
    await loginAs(page, 'admin');
    for (const path of PATHS) {
      await page.goto(`${path}?preset=custom&from=2026-02-30&to=2026-03-01`);
      await expect(page.getByRole('status').filter({ hasText: fallback() }), path).toBeVisible();
    }
  });
});
