import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §LECTURA LEC-18 (`docs/API_CONTRACT_LECTURA.md`): «Acceso de lectura» en Panel › Ajustes (`/admin/reportes/ajustes`),
 * solo súper-admin. Corre a 390 y a 1280 px. Capturas en `docs/mockups/lectura-*.png` con `LECTURA_SHOTS=1`.
 */
const MOCK_REASON = 'los accesos sembrados (uno por caducar en 20 días) son del servidor falso; el endpoint real aún no está en el seed';
const L = (k: string, v?: Record<string, string | number>) => t('es', `admin.reports.settings.lectura.${k}`, v);

async function snap(page: Page, name: string, w: number) {
  if (!process.env.LECTURA_SHOTS) return;
  await page.screenshot({ path: `../docs/mockups/lectura-${name}-${w}.png`, fullPage: true });
}

for (const w of [390, 1280]) {
  test.describe(`admin · Acceso de lectura (${w}px)`, () => {
    test.use({ viewport: { width: w, height: w === 390 ? 844 : 800 } });

    test('lista, aviso a 30 días, crear con token una vez, copiar y revocar con confirmación', async ({ page, context }) => {
      mockOnly(MOCK_REASON);
      await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
      await loginAs(page, 'admin');
      await page.goto('/es/admin/reportes/ajustes');
      const section = page.getByTestId('lectura-access');
      await expect(section.getByRole('heading', { name: L('title') })).toBeVisible();
      await expect(page.getByTestId('lectura-row')).toHaveCount(3);
      await expect(page.getByTestId('lectura-expires-soon')).toHaveCount(1);
      await expect(page.getByTestId('lectura-recent')).toBeVisible();
      await snap(page, 'lista', w);

      await page.getByTestId('lectura-create').click();
      await page.getByLabel(L('col.name')).fill('Mi asistente');
      await page.getByTestId('lectura-create-submit').click();
      const secret = page.locator('#lectura-new-secret');
      await expect(secret).toHaveValue(/^tcghr_/);
      await expect(page.getByTestId('lectura-new-dialog')).toContainText('TIENDA_LECTURA_TOKEN');
      await expect(page.getByTestId('lectura-new-done')).toBeDisabled();
      await snap(page, 'token', w);
      await page.getByTestId('lectura-new-copy').click();
      await expect(page.getByTestId('lectura-new-copy')).toHaveText(L('new.copied'));
      await page.getByRole('checkbox').check();
      await page.getByTestId('lectura-new-done').click();
      await expect(page.locator('#lectura-new-secret')).toHaveCount(0);
      await expect(page.getByTestId('lectura-row')).toHaveCount(4);

      // 4.º activo no cabe (máx. 3): el servidor falso responde 409 y la pantalla lo explica.
      await page.getByTestId('lectura-create').click();
      await page.getByLabel(L('col.name')).fill('Otro');
      await page.getByTestId('lectura-create-submit').click();
      await expect(page.getByTestId('lectura-create-dialog').getByRole('alert')).toContainText(L('errMax'));
      await page.getByRole('button', { name: L('cancel') }).click();

      await page.getByTestId('lectura-revoke').first().click();
      await expect(page.getByTestId('lectura-revoke-dialog')).toBeVisible();
      await snap(page, 'revocar', w);
      await page.getByTestId('lectura-revoke-confirm').click();
      await expect(page.getByTestId('lectura-revoke-dialog')).toHaveCount(0);
      await expect(page.locator('[data-testid="lectura-row"][data-status="revoked"]')).toHaveCount(2);
    });
  });
}

test('el operador no ve «Acceso de lectura»', async ({ page }) => {
  mockOnly(MOCK_REASON);
  await loginAs(page, 'operator');
  await page.addInitScript(() => window.localStorage.setItem('tcg.role', 'vault_operator'));
  await page.goto('/es/admin/reportes/ajustes');
  await expect(page.getByTestId('report-settings')).toHaveCount(0);
  await expect(page.getByTestId('lectura-access')).toHaveCount(0);
  await expect(page.getByText(L('title'))).toHaveCount(0);
});
