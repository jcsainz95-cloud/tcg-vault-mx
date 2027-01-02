import { test, expect, type Page } from '@playwright/test';
import { IS_REAL, loginAs } from './utils/auth';

/**
 * §REPORTES-A · RA-12 (a11y), sobre los tableros de §REPORTES-TABLERO — 7 áreas × 1280 y 390 px: encabezado, cifras con etiqueta
 * en TEXTO, cada gráfica `role=img` anunciada y las tablas plegadas en `<details>`. La navegación por meses, los filtros y los
 * escenarios van en `reportes-tablero.spec.ts`. Mocks; contra el stack real lo mide QA (las cifras dependen del seed).
 */
test.skip(IS_REAL, 'mocks: las cifras dependen del seed');
const AREAS = ['reportes', 'm7', 'm9', 'reportes/compras', 'reportes/inventario', 'reportes/operacion', 'marketing'] as const;
const SIZES = [
  { w: 1280, h: 900 },
  { w: 390, h: 844 },
] as const;

async function open(page: Page, path: string) {
  await page.goto(`/es/admin/${path}`);
  await expect(page.getByTestId('kpis')).toBeVisible();
}

for (const path of AREAS) {
  for (const s of SIZES) {
    test(`RA-12 · ${path} a ${s.w} px`, async ({ page }) => {
      await page.setViewportSize({ width: s.w, height: s.h });
      await loginAs(page, 'admin');
      await open(page, path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      for (const kpi of await page.locator('[data-testid^="kpi-"]').all()) await expect(kpi).not.toBeEmpty();
      for (const img of await page.locator('main [role="img"]').all()) expect(((await img.getAttribute('aria-label')) ?? '').length).toBeGreaterThan(3);
      for (const d of await page.locator('main details').all()) expect(await d.getAttribute('open')).toBeNull();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    });
  }
}

test('foco visible en «Ver tabla» (teclado) y las tablas se abren con su contenido', async ({ page }) => {
  await loginAs(page, 'admin');
  await open(page, 'reportes');
  const fold = page.getByTestId('fold-dash-trend');
  await fold.locator('summary').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  expect(await fold.locator('summary').evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(fold).toHaveAttribute('open', '');
  await expect(fold.getByTestId('series-table')).toBeVisible();
});

test('ajustes: el súper-admin cambia el tamaño del ranking y el Resumen lo respeta', async ({ page }) => {
  await loginAs(page, 'admin');
  await page.goto('/es/admin/reportes/ajustes');
  await page.getByLabel('Tamaño de los rankings').fill('3');
  await page.getByRole('button', { name: 'Guardar ajustes' }).click();
  await expect(page.getByText('Ajustes guardados.')).toBeVisible();
  // Navegación del cliente (en un celular el menú va en cajón; a 1280 está a la vista): el servidor falso guarda en memoria.
  await page.locator('a[href^="/es/admin/reportes"]:not([href*="ajustes"])').first().click();
  await expect(page.getByTestId('kpis')).toBeVisible();
  await page.getByTestId('fold-legacy').locator('summary').first().click();
  const topSets = page.getByTestId('q-topSets');
  // Hay MÁS sets que el tope (filas de la tabla plegada): las 3 barras son el ajuste, no falta de datos.
  await expect.poll(() => topSets.locator('tbody tr').count()).toBeGreaterThan(3);
  await expect(topSets.getByTestId('chart-hbars').locator('li')).toHaveCount(3);
});
