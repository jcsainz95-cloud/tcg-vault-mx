import { test, expect } from '@playwright/test';
import { t } from './utils/i18n';
import { openFolds } from './utils/folds';
import { IS_REAL, loginAs } from './utils/auth';

/**
 * Smoke de la analítica de ventas del dueño (`DESIGN_SYSTEM §AN-UX`, contrato §15, criterios 605/609/610/611/613).
 * Sin `@real`: corre en la pasada de mocks (servidor falso `src/lib/mock/sales.ts`) y asierta ESTRUCTURA, no montos:
 * una barra por fila de la tabla, el CSV con el nombre del contrato, la tarjeta solo para súper-admin.
 * Contra el backend real lo mide QA con el stack (la cifra depende del seed).
 */
test.describe('admin · Reportes › Ventas', () => {
  test('el detalle por día sigue debajo: una barra por fila y CSV del mismo periodo', async ({ page }) => {
    await loginAs(page, 'admin');
    const day = (back: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(Date.now() - back * 86_400_000));
    await page.goto(`/es/admin/m9?preset=custom&from=${day(6)}&to=${day(0)}&groupBy=day`);
    await expect(page.getByRole('heading', { level: 1, name: t('es', 'admin.modules.m9') })).toBeVisible();
    await page.getByTestId('fold-legacy').locator('summary').first().click();
    // criterio 605/609: 7 días ⇒ 7 filas y 7 barras, también las de cero.
    await expect(page.getByTestId('sales-row')).toHaveCount(7);
    await expect(page.getByTestId('sales-bar')).toHaveCount(7);
    await openFolds(page); // §REPORTES-A: el CSV vive con la tabla por día, plegada
    const download = page.waitForEvent('download');
    await page.getByTestId('sales-csv').click();
    expect((await download).suggestedFilename()).toMatch(/^ventas_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}_day\.csv$/);

    // §REPORTES-CEO F1 (CR-2b): el enlace guardado de «Actividad» aterriza en las metas de lanzamiento del Resumen.
    await page.goto('/es/admin/m9?tab=actividad');
    await expect(page).toHaveURL(/\/admin\/reportes[^#]*#metas/);
    await expect(page.getByTestId('franja-metas')).toBeVisible();
  });

  test('Resumen, Ventas y Finanzas dicen contra qué se compara; con «Todo» no hay contra qué', async ({ page }) => {
    await loginAs(page, 'admin');
    for (const path of ['/es/admin/reportes', '/es/admin/m9', '/es/admin/m7']) {
      await page.goto(path);
      await expect(page.getByTestId('kpis'), path).toBeVisible();
      await expect(page.getByTestId('compare-label'), path).toContainText('contra');
      await page.getByTestId('preset-all').click();
      await expect(page.getByTestId('compare-label'), path).toContainText('sin periodo anterior');
      for (const jerga of ['MTD', 'YTD', 'basis', 'clamped']) await expect(page.locator('main')).not.toContainText(jerga);
    }
  });

  test('Reportes › Ventas: «Ventas de hoy» para súper-admin enlaza al informe con `preset=today`', async ({ page }) => {
    await loginAs(page, 'admin');
    await page.goto('/es/admin/m9');
    await page.getByTestId('fold-legacy').locator('summary').first().click();
    const card = page.getByTestId('sales-today-card');
    await expect(card).toContainText(t('es', 'admin.dashboard.salesToday.title'));
    await card.getByRole('link', { name: t('es', 'admin.dashboard.salesToday.link') }).click();
    await expect(page).toHaveURL(/\/admin\/m9\?preset=custom/);
    await expect(page.getByTestId('sales-row')).toHaveCount(1);
  });

  test('operador: Inicio sin «Ventas de hoy» ni dinero del periodo, y el informe de Ventas le sale restringido (criterio 613, CR-4)', async ({ page }) => {
    await loginAs(page, 'operator');
    // En mocks el rol del panel es el dial «Ver como» (localStorage); en real lo dicta el JWT del operador.
    if (!IS_REAL) await page.addInitScript(() => window.localStorage.setItem('tcg.role', 'vault_operator'));
    await page.goto('/es/admin');
    await expect(page.getByRole('heading', { name: t('es', 'admin.modules.dashboard') })).toBeVisible();
    await expect(page.getByText(t('es', 'admin.dashboard.workQueue')).first()).toBeVisible();
    await expect(page.getByTestId('sales-today-card')).toHaveCount(0);
    await page.goto('/es/admin/m9');
    await expect(page.getByText(t('es', 'admin.superAdminGateTitle'))).toBeVisible();
    await expect(page.getByTestId('sales-today-card')).toHaveCount(0);
    await expect(page.getByTestId('sales-row')).toHaveCount(0);
  });
});
