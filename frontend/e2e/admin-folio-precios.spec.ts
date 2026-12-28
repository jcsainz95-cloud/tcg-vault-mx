import path from 'node:path';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { loginAs, mockOnly } from './utils/auth';
import { t } from './utils/i18n';

/**
 * BINDER-FOLIO-SIN-PRECIOS (BM-Q1): al panel de la carta también se llega por «Buscar por folio» y por una liga
 * `?folio=INV-…`. Con una pieza suelta de la tienda trae «Precios», con la misma regla que desde el álbum.
 */
const FIXTURE = 'folio INV-000201 del simulador (Charizard suelta, acabado normal) y rol simulado `tcg.role`';
const FOLIO = 'INV-000201';
const SHOT_DIR = process.env.E2E_SHOT_DIR;
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];
const ENTRIES = ['buscador', 'liga'] as const;
type Locale = 'es' | 'en';

async function openByFolio(page: Page, locale: Locale, entry: (typeof ENTRIES)[number]) {
  if (entry === 'liga') {
    await page.goto(`/${locale}/admin/m1?folio=${FOLIO}`);
  } else {
    await page.goto(`/${locale}/admin/m1`);
    await page.getByLabel(t(locale, 'admin.inventory.folioSearch.label')).fill(FOLIO);
    await page.getByRole('button', { name: t(locale, 'admin.inventory.folioSearch.cta') }).click();
  }
  const drawer = page.getByRole('dialog', { name: /Charizard/ });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: FOLIO, exact: true })).toBeVisible();
  return drawer;
}

const toggleOf = (drawer: Locator, locale: Locale) =>
  drawer
    .locator('button[aria-expanded]')
    .filter({ has: drawer.page().getByRole('heading', { name: t(locale, 'admin.drawer.prices'), exact: true }) });

async function shot(page: Page, toggle: Locator, name: string) {
  await toggle.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  if (SHOT_DIR) await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

for (const locale of ['es', 'en'] as const) {
  test(`folio ⇒ «Precios» (${locale}) · cuenta del dueño: abierta, con «Compra», «Venta» y bounty`, async ({ page }) => {
    mockOnly(FIXTURE);
    await loginAs(page, 'admin');
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const entry of ENTRIES) {
        const drawer = await openByFolio(page, locale, entry);
        const toggle = toggleOf(drawer, locale);
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        const console_ = drawer.getByRole('region', { name: t(locale, 'admin.pricing.console.title') });
        await expect(console_.getByText(t(locale, 'admin.pricing.console.buyLong'), { exact: true })).toBeVisible();
        await expect(console_.getByText(t(locale, 'admin.pricing.console.sellLong'), { exact: true })).toBeVisible();
        await expect(console_.getByRole('switch', { name: t(locale, 'admin.bounty.toggle') })).toHaveCount(1);
        await expect(drawer.getByRole('button', { name: FOLIO, exact: true })).toHaveCount(1);
        await shot(page, toggle, `dueno-${entry}-${locale}-${viewport.width}`);
      }
    }
  });

  test(`folio ⇒ «Precios» (${locale}) · otra cuenta: plegada, de solo lectura y con la línea del dueño`, async ({ page }) => {
    mockOnly(FIXTURE);
    await loginAs(page, 'operator');
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const entry of ENTRIES) {
        const drawer = await openByFolio(page, locale, entry);
        const toggle = toggleOf(drawer, locale);
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await toggle.click();
        await expect(drawer.getByText(t(locale, 'admin.drawer.pricesOwnerOnly'))).toBeVisible();
        const console_ = drawer.getByRole('region', { name: t(locale, 'admin.pricing.console.title') });
        await expect(console_).toBeVisible();
        await expect(console_.getByRole('switch')).toHaveCount(0);
        await expect(console_.getByRole('textbox')).toHaveCount(0);
        await shot(page, toggle, `operador-${entry}-${locale}-${viewport.width}`);
      }
    }
  });
}
