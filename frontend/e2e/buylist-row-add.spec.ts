import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { mockOnly } from './utils/auth';

/**
 * §BUYLIST-AGREGAR-FILA (AF-1..AF-8): buscar una carta en «Vender mis cartas» → «Agregar» en la fila → «En la lista · 1».
 * Mock-only: usa cartas literales del fixture. Con `SHOT_DIR` además guarda capturas (qa/dueño).
 */
test.use({ viewport: { width: Number(process.env.SHOT_W ?? 1280), height: 800 } });
const ES_SHOT = !!process.env.SHOT_ES; // solo capturas con el dial de español encendido en el fixture (corrida aparte)

const shot = async (page: Page, name: string) => {
  const dir = process.env.SHOT_DIR;
  if (!dir) return;
  const w = page.viewportSize()?.width ?? 0;
  await page.locator('section[aria-labelledby="quoter-card-search-title"]').screenshot({ path: `${dir}/${name}-${w}.png` });
};
async function search(page: Page, q: string) {
  await page.goto('/es/buylist');
  await page.getByLabel(t('es', 'masterSet.searchSetOrCard')).fill(q);
  await expect(page.getByTestId('card-search-price').first()).not.toHaveText('…', { timeout: 15000 });
}

test.describe('buylist · agregar desde la fila del buscador', () => {
  test.beforeEach(() => mockOnly('cartas literales del fixture'));

  test('carta con inglés/español: dos botones con su cifra (dial encendido)', async ({ page }) => {
    test.skip(!ES_SHOT, 'requiere spanishEnabled=true en el fixture (solo corrida de capturas)');
    await search(page, 'Pikachu ex');
    await expect(page.getByRole('button', { name: /en español/ }).first()).toBeVisible();
    await shot(page, 'en-es');
  });

  test('carta de un acabado: buscar → Agregar → «En la lista · 1» → FAB cuenta 1 → Quitar', async ({ page }) => {
    test.skip(ES_SHOT, 'corrida de capturas ES');
    await search(page, 'Pikachu ex');
    const add = page.getByTestId('row-add').first();
    await expect(add).toHaveText('Agregar');
    await shot(page, 'un-acabado');
    await add.click();
    await expect(add).toHaveText('En la lista · 1');
    await expect(page.getByTestId('sell-cart-fab')).toHaveAttribute('aria-label', /1 carta/);
    await shot(page, 'en-la-lista-1');
    await page.getByTestId('row-remove').first().click();
    await expect(add).toHaveText('Agregar');
    await expect(page.getByTestId('sell-cart-fab')).not.toHaveAttribute('aria-label', /1 carta/);
  });

  test('carta multiacabado: un botón por acabado con importe, ≥44 px y sin scroll horizontal', async ({ page }) => {
    test.skip(ES_SHOT, 'corrida de capturas ES');
    await search(page, 'Charizard');
    await shot(page, 'multiacabado');
    const buttons = page.getByTestId('row-add');
    expect(await buttons.count()).toBeGreaterThanOrEqual(2);
    await expect(buttons.first()).toContainText('MX$');
    for (const b of await buttons.all()) {
      const box = await b.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(43.5);
      expect(box!.width).toBeGreaterThanOrEqual(43.5);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('carta sin precio: «Sin precio por ahora» y 0 botones', async ({ page }) => {
    test.skip(ES_SHOT, 'corrida de capturas ES');
    await search(page, 'Zapdos');
    await shot(page, 'sin-precio');
    await expect(page.getByText(t('es', 'masterSet.cardNoPrice')).first()).toBeVisible();
    await expect(page.getByTestId('row-add')).toHaveCount(0);
  });

  test('tocar la fila (no el botón) sigue abriendo el binder', async ({ page }) => {
    test.skip(ES_SHOT, 'corrida de capturas ES');
    await search(page, 'Pikachu ex');
    await page.getByTestId('card-search-row').first().click();
    await expect(page.getByTestId('card-search-row')).toHaveCount(0);
  });
});
