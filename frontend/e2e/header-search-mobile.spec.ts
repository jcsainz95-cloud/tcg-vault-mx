import { test, expect, type Page } from '@playwright/test';
import { mockOnly } from './utils/auth';

/**
 * §BUSCADOR-MOVIL (pedido del dueño): en el celular (390×844) el buscador se ve sin bajar ni abrir nada, en la barra fija.
 */
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const box = (page: Page) => page.getByTestId('header-search').getByRole('searchbox');

/** Geometría de la barra, el campo y (en Comprar) la fila de FILTROS. */
async function geometry(page: Page) {
  return page.evaluate(() => {
    const header = document.querySelector('header')!.getBoundingClientRect();
    const input = document.querySelector<HTMLInputElement>('[data-testid="header-search"] input')!;
    const r = input.getBoundingClientRect();
    const row = document.querySelector('[data-testid="catalog-mobile-actions"]')?.getBoundingClientRect();
    return {
      headerH: header.height,
      headerBottom: header.bottom,
      inputTop: r.top,
      inputBottom: r.bottom,
      inputW: r.width,
      inputH: r.height,
      font: parseFloat(getComputedStyle(input).fontSize),
      rowTop: row?.top ?? null,
      vh: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
}

for (const path of ['/es', '/es/catalog', '/en', '/en/catalog']) {
  test(`${path}: el campo está en la primera pantalla, a lo ancho, con letra ≥ 16 px @real`, async ({ page }) => {
    await page.goto(path);
    await expect(box(page)).toBeInViewport({ ratio: 1 });
    const g = await geometry(page);
    test.info().annotations.push({ type: `buscador ${path}`, description: JSON.stringify(g) });
    expect(g.font, JSON.stringify(g)).toBeGreaterThanOrEqual(16);
    expect(g.inputH, JSON.stringify(g)).toBeGreaterThanOrEqual(44);
    expect(g.inputW, JSON.stringify(g)).toBeGreaterThanOrEqual(348);
    expect(g.inputBottom, JSON.stringify(g)).toBeLessThanOrEqual(g.headerBottom);
    expect(g.headerH, JSON.stringify(g)).toBeLessThanOrEqual(137.5);
    expect(g.scrollWidth, JSON.stringify(g)).toBe(390);
    if (g.rowTop !== null) expect(g.rowTop, JSON.stringify(g)).toBeGreaterThanOrEqual(g.headerBottom);

    // La barra es fija: tras desplazar, el campo sigue a la vista.
    await page.mouse.wheel(0, 600);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(box(page)).toBeInViewport({ ratio: 1 });
  });
}

test('en lg (1280) el campo de la cabecera no se ve @real', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/es');
  await expect(box(page)).toBeHidden();
});

for (const [term, expected] of [
  ['Pikachu', 'Pikachu'],
  ['PRE 078', 'Noctowl'],
] as const) {
  test(`desde Inicio, buscar «${term}» enseña resultados en Comprar`, async ({ page }) => {
    mockOnly(`datos del fixture: «${term}» ⇒ ${expected}`);
    await page.goto('/es');
    await box(page).fill(term);
    await box(page).press('Enter');
    await expect(page).toHaveURL(new RegExp(`/es/catalog\\?q=${encodeURIComponent(term).replace('%20', '(%20|\\+)')}$`));
    await expect(box(page)).toHaveValue(term);
    await expect(page.locator('main').getByRole('link', { name: new RegExp(expected) }).first()).toBeVisible();
  });

  test(`en Comprar, buscar «${term}» filtra ahí mismo`, async ({ page }) => {
    mockOnly(`datos del fixture: «${term}» ⇒ ${expected}`);
    await page.goto('/es/catalog?sort=price_asc');
    await box(page).fill(term);
    await box(page).press('Enter');
    await expect(page).toHaveURL(/q=/);
    await expect(page).toHaveURL(/sort=price_asc/);
    await expect(page.locator('main').getByRole('link', { name: new RegExp(expected) }).first()).toBeVisible();
    await expect(page.locator('main').getByRole('link', { name: /Charizard/ })).toHaveCount(0);
  });
}

test('en Comprar la ✕ borra solo el término y conserva filtro y orden @real', async ({ page }) => {
  await page.goto('/es/catalog?q=a&productType=graded&sort=price_desc');
  await expect(box(page)).toHaveValue('a');
  await page.getByTestId('header-search').getByRole('button', { name: 'Borrar búsqueda' }).click();
  await expect(box(page)).toHaveValue('');
  await expect(page).not.toHaveURL(/[?&]q=/);
  await expect(page).toHaveURL(/productType=graded/);
  await expect(page).toHaveURL(/sort=price_desc/);
});

test('con el menú abierto en un celular chico, el menú entero se alcanza @real', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 568 });
  await page.goto('/es');
  await page.getByRole('button', { name: 'Menú' }).click();
  const header = page.locator('header');
  const last = header.getByRole('navigation').last().locator('a, button').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
});
