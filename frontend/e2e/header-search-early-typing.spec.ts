import { test, expect, type Page } from '@playwright/test';

/**
 * BM-Q1 (§BUSCADOR-MOVIL): en un celular con red lenta el HTML llega antes que el JavaScript. Lo que el cliente escribe
 * en el campo de la cabecera en ese hueco no se borra al cargar, y Enter busca con ello. Los `.js` se retienen
 * interceptando la ruta: la página está pintada, pero React todavía no la tomó.
 */
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const form = (page: Page) => page.getByTestId('header-search');
const box = (page: Page) => form(page).getByRole('searchbox');
const clear = (page: Page) => form(page).getByRole('button', { name: 'Borrar búsqueda' });

/** Abre `path` sin JavaScript todavía; devuelve cómo soltarlo. */
async function openHoldingScripts(page: Page, path: string) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let held = 0;
  await page.route(/\/_next\/static\/.*\.js(\?.*)?$/, async (route) => {
    held += 1;
    await gate;
    await route.continue();
  });
  await page.goto(path, { waitUntil: 'commit' });
  await expect(box(page)).toBeVisible();
  await expect.poll(() => held).toBeGreaterThan(0);
  return release;
}

/** Escribe «Pik» antes de cargar, suelta los `.js` y teclea «achu» sin volver a tocar el campo. */
async function typeAcrossLoad(page: Page, path: string) {
  const release = await openHoldingScripts(page, path);
  await box(page).tap();
  await page.keyboard.type('Pik');
  await expect(clear(page)).toHaveCount(0); // todavía es el HTML del servidor
  release();
  await expect(clear(page)).toBeVisible(); // ya cargó, y conserva lo escrito
  await expect(box(page)).toHaveValue('Pik');
  await expect(box(page)).toBeFocused();
  await page.keyboard.type('achu');
  await expect(box(page)).toHaveValue('Pikachu');
  // Marca en la ventana: sobrevive si Comprar filtra ahí mismo (sin recargar el documento).
  await page.evaluate(() => Object.assign(window, { __sameDocument: true }));
}

const sameDocument = (page: Page) => page.evaluate(() => '__sameDocument' in window);

test('Inicio: lo escrito antes de cargar se conserva y Enter navega a Comprar', async ({ page }) => {
  await typeAcrossLoad(page, '/es');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/es\/catalog\?q=Pikachu$/);
  await expect(box(page)).toHaveValue('Pikachu');
  await expect(page.locator('main').getByRole('link', { name: /Pikachu/ }).first()).toBeVisible();
  expect(await sameDocument(page)).toBe(true);
});

test('Comprar: lo escrito antes de cargar filtra ahí mismo y conserva el orden', async ({ page }) => {
  await typeAcrossLoad(page, '/es/catalog?sort=price_asc');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/[?&]q=Pikachu(&|$)/);
  await expect(page).toHaveURL(/sort=price_asc/);
  await expect(page.locator('main').getByRole('link', { name: /Pikachu/ }).first()).toBeVisible();
  await expect(page.locator('main').getByRole('link', { name: /Charizard/ })).toHaveCount(0);
  await expect(box(page)).toHaveValue('Pikachu');
  expect(await sameDocument(page)).toBe(true);
});

test('Comprar con ?q= en la URL: gana lo que escribió el cliente; pestaña y orden se conservan', async ({ page }) => {
  await typeAcrossLoad(page, '/es/catalog?q=Char&productType=graded&sort=price_desc');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/[?&]q=Pikachu(&|$)/);
  await expect(page).toHaveURL(/productType=graded/);
  await expect(page).toHaveURL(/sort=price_desc/);
  await expect(box(page)).toHaveValue('Pikachu');
  expect(await sameDocument(page)).toBe(true);
});

test('Comprar: escribir antes de cargar y dar Enter sin teclear más también busca', async ({ page }) => {
  const release = await openHoldingScripts(page, '/es/catalog?sort=price_asc');
  await box(page).tap();
  await page.keyboard.type('Pikachu');
  release();
  await expect(clear(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/[?&]q=Pikachu(&|$)/);
  await expect(page).toHaveURL(/sort=price_asc/);
  await expect(page.locator('main').getByRole('link', { name: /Charizard/ })).toHaveCount(0);
});

test('lo escrito en otra página, sin enviar, no se aplica al volver a Comprar con ?q=', async ({ page }) => {
  await page.goto('/es/catalog?q=Char');
  await expect(box(page)).toHaveValue('Char');
  await page.evaluate(() => Object.assign(window, { __sameDocument: true }));
  await page.locator('header').getByRole('link', { name: 'TCG HUNT — inicio' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/es$/);
  await expect(box(page)).toHaveValue('');
  await box(page).fill('Mew');
  await page.goBack();
  await expect(page).toHaveURL(/\/es\/catalog\?q=Char$/);
  await expect(box(page)).toHaveValue('Char');
  await expect(page).toHaveURL(/\/es\/catalog\?q=Char$/);
  expect(await sameDocument(page)).toBe(true);
});
