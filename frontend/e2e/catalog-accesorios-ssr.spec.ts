import { test, expect, type Page } from '@playwright/test';

/**
 * §SSR-CATALOGO (SSRC-1/2/3/5/6) — lo que ve un visitante SIN JavaScript en /es/catalog y /es/accesorios: productos
 * VISIBLES (no solo presentes en el HTML: un `<div hidden>` de Suspense los esconde sin JS) con nombre, precio en pesos e
 * imagen; ItemList sin Offer; paginación y categorías como enlaces; `?page` fuera de rango redirige. Corre en mocks
 * (fixtures) y en real (cuenta lo que haya, sin cifras fijas).
 */
/** El HTML que se pinta: sin `<script>` (el payload RSC de Next lleva la query en su árbol de rutas, que no se muestra). */
const visibleHtml = async (page: Page) => (await page.content()).replace(/<script[\s\S]*?<\/script>/g, '');

test.describe('catálogo sin JS (SSR)', () => {
  test.use({ javaScriptEnabled: false });

  test('SSRC-2 · /es/catalog: ≥ 1 teja VISIBLE con precio, imagen y enlace a su ficha; ItemList sin Offer', async ({ page }) => {
    const res = await page.goto('/es/catalog');
    expect(res?.status()).toBe(200);
    const tiles = page.locator('a[href^="/es/catalog/"]:has(img)');
    expect(await tiles.count(), 'tejas con imagen y enlace').toBeGreaterThan(0);
    await expect(tiles.first()).toBeVisible();
    await expect(page.getByText(/MX\$[\d,]+\.\d{2}/).first()).toBeVisible();
    await expect(page.getByText('Ninguna carta coincide')).toHaveCount(0);
    // Ningún contenedor oculto por Suspense (`<div hidden>`) con tejas dentro.
    expect(await page.locator('div[hidden] a[href^="/es/catalog/"]').count()).toBe(0);
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).join('\n');
    expect(ld).toContain('"ItemList"');
    expect(ld).not.toContain('"Offer"');
  });

  test('SSRC-5 / B2.4 · búsqueda, orden, tipo y vacío van con noindex,follow; la raíz y ?page=2 no', async ({ page }) => {
    for (const q of ['?q=x', '?sort=price_asc', '?productType=graded', '?q=zq9xnadaquecoincida']) {
      await page.goto(`/es/catalog${q}`);
      await expect(page.locator('meta[name="robots"]'), q).toHaveAttribute('content', /noindex/);
      await expect(page.locator('meta[name="robots"]'), q).toHaveAttribute('content', /follow/);
    }
    for (const q of ['', '?page=2']) {
      await page.goto(`/es/catalog${q}`);
      expect(await page.locator('meta[name="robots"][content*="noindex"]').count(), q).toBe(0);
    }
  });

  test('SSRC-6 · /es/catalog?page=999 redirige a una página válida (307) y basura no se refleja', async ({ page }) => {
    await page.goto('/es/catalog?page=999');
    await expect(page).not.toHaveURL(/page=999/);
    const res = await page.goto('/es/catalog?page=abc&sort=zq9x&productType=zq9x');
    expect(res?.status()).toBe(200);
    expect(await visibleHtml(page)).not.toContain('zq9x');
  });
});

test.describe('accesorios sin JS (SSR)', () => {
  test.use({ javaScriptEnabled: false });

  test('SSRC-2 · /es/accesorios: ≥ 1 producto VISIBLE con nombre, precio e imagen; ItemList sin Offer', async ({ page }) => {
    const res = await page.goto('/es/accesorios');
    expect(res?.status()).toBe(200);
    const tiles = page.locator('[data-testid^="accessory-tile-"]');
    expect(await tiles.count(), 'productos sin JS').toBeGreaterThan(0);
    await expect(tiles.first()).toBeVisible();
    await expect(tiles.first().locator('a[href^="/es/accesorios/"]').first()).toBeVisible();
    await expect(tiles.first().getByText(/MX\$[\d,]+\.\d{2}/)).toBeVisible();
    await expect(tiles.first().locator('img')).toHaveCount(1);
    await expect(page.getByText('Pronto tendremos accesorios aquí')).toHaveCount(0);
    expect(await page.locator('div[hidden] [data-testid^="accessory-tile-"]').count()).toBe(0);
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).join('\n');
    expect(ld).toContain('"ItemList"');
    expect(ld).not.toContain('"Offer"');
  });

  test('SSRC-3/5 · una categoría es un enlace que navega sin JS; con filtro la página va con noindex y canonical a la raíz', async ({ page }) => {
    await page.goto('/es/accesorios');
    const link = page.getByRole('navigation', { name: 'Categorías de accesorios' }).locator('a[href*="category="]').first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/category=/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/es\/accesorios$/);
  });

  test('SSRC-5 · la raíz es indexable con canonical propio', async ({ page }) => {
    await page.goto('/es/accesorios');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/es\/accesorios$/);
    expect(await page.locator('meta[name="robots"][content*="noindex"]').count()).toBe(0);
  });

  test('SSRC-6 · ?page=999 redirige a una página válida y valores basura no se reflejan', async ({ page }) => {
    await page.goto('/es/accesorios?page=999');
    await expect(page).not.toHaveURL(/page=999/);
    const res = await page.goto('/es/accesorios?page=abc&category=zq9x');
    expect(res?.status()).toBe(200);
    expect(await visibleHtml(page)).not.toContain('zq9x');
    await expect(page.locator('[data-testid^="accessory-tile-"]').first()).toBeVisible();
  });
});
