import path from 'node:path';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { loginAs, mockOnly } from './utils/auth';
import { t } from './utils/i18n';

/**
 * BINDER-MOVIL-PRECIOS (dueño, 27-dic, desde su celular): «No sale en el binder de inventario en móvil el apartado de
 * comprar y poner en bounty». La sección «Precios» del panel de la carta nace abierta para la cuenta del dueño; plegada
 * es un renglón que se toca entero (≥ 44 px, con galón); a otra cuenta se le dice por qué no puede cambiar nada.
 *
 * Solo en mocks (`mockOnly`): usa la casilla «Pikachu ex» de Surging Sparks del simulador y su selector de rol
 * (`tcg.role`, que `loginAs` fija según la cuenta).
 */
const FIXTURE = 'binder admin del simulador: casilla «Pikachu ex» de Surging Sparks y rol simulado `tcg.role`';
const SHOT_DIR = process.env.E2E_SHOT_DIR;
const VIEWPORTS = [
  { width: 390, height: 844 },
  // Panel a todo lo ancho (por debajo de `lg`): tableta o página ampliada; el rótulo quedaba lejos del título.
  { width: 820, height: 1180 },
  { width: 1280, height: 800 },
];
type Locale = 'es' | 'en';

async function openDrawer(page: Page, locale: Locale) {
  await page.goto(`/${locale}/admin/m1`);
  await page.getByLabel(t(locale, 'masterSet.searchSet')).fill('Surging Sparks');
  await page.getByRole('button', { name: /Surging Sparks/ }).first().click();
  const grid = page.getByRole('list', { name: t(locale, 'masterSet.binderGridLabel') });
  await grid.getByRole('button', { name: /Pikachu ex/ }).first().click();
  const drawer = page.getByRole('dialog', { name: /Pikachu ex/ });
  await expect(drawer).toBeVisible();
  // La casilla no tiene piezas: al resolver la lista, «Alta rápida» se abre sola y EMPUJA «Precios» hacia abajo. Se
  // espera a que la lista y el alta estén pintadas antes de medir o capturar.
  await expect(drawer.getByText(t(locale, 'admin.drawer.noPieces'))).toBeVisible();
  await expect(drawer.getByRole('region', { name: t(locale, 'admin.quickAdd.title') }).getByTestId('ids-price')).toBeVisible();
  return drawer;
}

/** El botón que contiene el título «Precios» exacto (no «Guardar precios»). */
const toggleOf = (drawer: Locator, locale: Locale) =>
  drawer
    .locator('button[aria-expanded]')
    .filter({ has: drawer.page().getByRole('heading', { name: t(locale, 'admin.drawer.prices'), exact: true }) });

async function shot(page: Page, toggle: Locator, name: string) {
  await toggle.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  if (SHOT_DIR) await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
  // Sigue entero en pantalla DESPUÉS de capturar: nada lo movió mientras se tomaba.
  await expect(toggle).toBeInViewport({ ratio: 1, timeout: 1 });
}

/** El renglón entero se toca: alto ≥ 44 px, ancho el de la sección, galón visible dentro. */
async function expectTappableRow(toggle: Locator) {
  const box = (await toggle.boundingBox())!;
  const sectionWidth = await toggle.evaluate((el) => el.parentElement!.getBoundingClientRect().width);
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(sectionWidth - 1);
  await expect(toggle.getByTestId('prices-indicator').locator('svg')).toBeVisible();
}

for (const locale of ['es', 'en'] as const) {
  test(`«Precios» (${locale}) · cuenta del dueño: abierta, con «Compra» y bounty, y se pliega desde el renglón`, async ({ page }) => {
    mockOnly(FIXTURE);
    await loginAs(page, 'admin');
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      const drawer = await openDrawer(page, locale);
      const toggle = toggleOf(drawer, locale);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const console_ = drawer.getByRole('region', { name: t(locale, 'admin.pricing.console.title') });
      await expect(console_.getByText(t(locale, 'admin.pricing.console.buyLong'), { exact: true })).toBeVisible();
      const bounty = console_.getByRole('switch', { name: t(locale, 'admin.bounty.toggle') });
      await bounty.scrollIntoViewIfNeeded();
      await expect(bounty).toBeVisible();
      await expect(drawer.getByText(t(locale, 'admin.drawer.pricesOwnerOnly'))).toHaveCount(0);
      await expectTappableRow(toggle);
      await shot(page, toggle, `dueno-abierta-${locale}-${viewport.width}`);
      // Se toca el extremo izquierdo del renglón, lejos del rótulo «Ocultar».
      await toggle.click({ position: { x: 6, y: 6 } });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(console_).toHaveCount(0);
      await shot(page, toggle, `dueno-plegada-${locale}-${viewport.width}`);
    }
  });

  test(`«Precios» (${locale}) · otra cuenta: plegada; al abrir se le dice que es cosa de la cuenta del dueño`, async ({ page }) => {
    mockOnly(FIXTURE);
    await loginAs(page, 'operator');
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      const drawer = await openDrawer(page, locale);
      const toggle = toggleOf(drawer, locale);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      const line = drawer.getByText(t(locale, 'admin.drawer.pricesOwnerOnly'));
      await expect(line).toHaveCount(0);
      await expectTappableRow(toggle);
      await shot(page, toggle, `operador-plegada-${locale}-${viewport.width}`);
      await toggle.click();
      await expect(line).toBeVisible();
      const console_ = drawer.getByRole('region', { name: t(locale, 'admin.pricing.console.title') });
      await expect(console_).toBeVisible();
      await expect(console_.getByRole('switch')).toHaveCount(0);
      await expect(console_.getByRole('textbox')).toHaveCount(0);
      await shot(page, toggle, `operador-abierta-${locale}-${viewport.width}`);
    }
  });
}
