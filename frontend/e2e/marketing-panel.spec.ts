import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { IS_REAL, loginAs } from './utils/auth';

/**
 * Enlace «Marketing» del menú lateral, por `href` y acotado al `<aside>` del menú.
 *
 * ⛔ NO por nombre exacto: el nombre accesible del enlace del súper-admin es «MarketingSúper» (lleva la etiqueta
 * `admin.superAdminTag` dentro del `<a>`), así que `getByRole('link', { name: 'Marketing', exact: true })` daba 0
 * para los DOS roles y la aserción negativa del operador no podía ponerse roja (QA, contra el stack real). Por `href`
 * (`$=` para no depender del prefijo de locale; sin `?query`, que es lo que llevan las pestañas de la pantalla).
 */
const menuLink = (page: Page, path: string) => page.locator(`aside nav a[href$="${path}"]`);

/**
 * Flujo del Panel de Marketing (`DESIGN_SYSTEM §MKT-UX`; contrato §MKT.E/§MKT.G): abrir el panel, cambiar de pantalla y
 * de periodo, crear y borrar una anotación, descargar el Excel. Asierta ESTRUCTURA (pestaña activa, rótulo, la fila
 * creada, el nombre del archivo del contrato), no cifras: contra el stack real la cifra depende del seed.
 *
 * Sin `@real` todavía: escrito para correr en las dos pasadas, pero contra el stack NO se ha corrido (lo cierra QA y,
 * si queda verde, se tagea `@real`). La etiqueta de la anotación es única por corrida y no lleva datos personales.
 */
test.describe('admin · Marketing', () => {
  test('pantallas, periodo, anotación (crear y borrar) y Excel de la semana', async ({ page }) => {
    await loginAs(page, 'admin');
    await page.goto('/es/admin/marketing');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('es', 'admin.modules.marketing'));
    // Positivo del menú (pareja del negativo del operador): el súper-admin SÍ ve «Marketing».
    await expect(menuLink(page, '/admin/marketing')).toHaveCount(1);
    await expect(menuLink(page, '/admin/marketing')).toContainText(t('es', 'admin.modules.marketing'));

    const tabs = page.getByRole('tablist', { name: t('es', 'admin.marketing.tabs.label') });
    await expect(tabs.getByRole('tab', { name: t('es', 'admin.marketing.tabs.r') })).toHaveAttribute('aria-selected', 'true');
    // §REPORTES-TABLERO: el tablero va arriba y el Resumen de §MKT-V2 se conserva debajo, plegado.
    await expect(page.getByTestId('kpis')).toBeVisible();
    await page.getByTestId('fold-mkt-resumen').locator('summary').first().click();
    // §MKT-V2: «Resumen» es la primera pestaña; cifras con flecha, avisos y (sesión del dueño = exact) el día por día.
    await expect(page.getByTestId('mkt-screen-r')).toBeVisible();
    await expect(page.getByTestId('mkt-r1')).toBeVisible();
    await expect(page.getByTestId('mkt-r2')).toBeVisible();
    await expect(page.getByTestId('mkt-r3-private')).toHaveText(t('es', 'admin.marketing.resumen.daily.private'));
    await expect(page.getByTestId('mkt-figure').first()).toBeVisible();
    await expect(page.getByTestId('mkt-period-label')).toContainText('hora del centro de México');

    // Cambiar de pantalla: Catálogo.
    await tabs.getByRole('tab', { name: t('es', 'admin.marketing.tabs.d') }).click();
    await expect(page.getByTestId('mkt-screen-d')).toBeVisible();
    await expect(page).toHaveURL(/pantalla=d/);

    // Cambiar de periodo: la semana anterior y luego Mes.
    const select = page.getByTestId('mkt-period-select');
    const second = await select.locator('option').nth(1).getAttribute('value');
    await select.selectOption(second!);
    await expect(page).toHaveURL(new RegExp(`week=${second}`));
    await page.getByRole('button', { name: t('es', 'admin.marketing.period.month'), exact: true }).click();
    await expect(page).toHaveURL(/periodo=mes/);
    await expect(page.getByTestId('mkt-download-weekly')).toHaveText(t('es', 'admin.marketing.download.month'));
    await page.getByRole('button', { name: t('es', 'admin.marketing.period.week'), exact: true }).click();

    // Anotaciones: crear y borrar (sin datos personales).
    await tabs.getByRole('tab', { name: t('es', 'admin.marketing.tabs.h') }).click();
    await expect(page.getByTestId('mkt-ann-pii').first()).toBeVisible();
    const label = `Prueba e2e ${Date.now().toString(36)}`;
    await page.getByTestId('mkt-ann-new').click();
    const dlg = page.getByTestId('mkt-ann-dialog');
    await dlg.getByLabel(t('es', 'admin.marketing.ann.field.kind')).selectOption('evento');
    await dlg.getByLabel(t('es', 'admin.marketing.ann.field.label')).fill(label);
    await page.getByTestId('mkt-ann-save').click();
    await expect(dlg).toHaveCount(0);
    const row = page.getByTestId('mkt-ann-row').filter({ hasText: label });
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: t('es', 'admin.marketing.ann.delete') }).click();
    await page.getByTestId('mkt-ann-delete-confirm').click();
    await expect(page.getByTestId('mkt-ann-status')).toHaveText(t('es', 'admin.marketing.ann.deleted'));
    await expect(page.getByTestId('mkt-ann-row').filter({ hasText: label })).toHaveCount(0);

    // Excel de la semana: fetch + blob, nombre del contrato (§MKT.E).
    const download = page.waitForEvent('download');
    await page.getByTestId('mkt-download-weekly').click();
    expect((await download).suggestedFilename()).toMatch(/^tcghunt_semana_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}_corte-\d{8}-\d{4}\.xlsx$/);
    await expect(page.getByTestId('mkt-download-status')).toContainText('Se descargó');
  });

  test('el operador no ve «Marketing» en el menú y por URL llega al aviso sin permiso', async ({ page }) => {
    await loginAs(page, 'operator');
    if (!IS_REAL) await page.addInitScript(() => window.localStorage.setItem('tcg.role', 'vault_operator'));
    await page.goto('/es/admin/marketing');
    await expect(page.getByTestId('mkt-forbidden')).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    // Testigo: el menú está pintado para el operador (si no, el 0 de abajo sería vacuo).
    await expect(menuLink(page, '/admin/m4')).toHaveCount(1);
    await expect(menuLink(page, '/admin/marketing')).toHaveCount(0);
  });
});
