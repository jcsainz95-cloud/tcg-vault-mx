import { test, expect } from '@playwright/test';

/**
 * §SSR-SELLADO (SSR-1/3/7) — lo que ve un visitante SIN JavaScript en /es/sellado: los productos con nombre, precio en
 * pesos e imagen vienen en el HTML del servidor, la presentación y la paginación son enlaces, y navegar con uno
 * devuelve productos de verdad (no un cascarón). Corre en modo mocks (fixtures) y en real (cuenta lo que haya).
 */
test.describe('sellado sin JS (SSR)', () => {
  test.use({ javaScriptEnabled: false });

  test('SSR-1 · /es/sellado trae productos con nombre, precio e imagen en el HTML', async ({ page }) => {
    const res = await page.goto('/es/sellado');
    expect(res?.status()).toBe(200);
    const tiles = page.locator('a[href^="/es/sellado/"]');
    const n = await tiles.count();
    expect(n, 'productos visibles sin JS').toBeGreaterThan(0);
    await expect(page.getByText(/MX\$[\d,]+\.\d{2}/).first()).toBeVisible();
    await expect(tiles.first().locator('img')).toHaveCount(1);
    await expect(page.getByText('Sin productos')).toHaveCount(0);
    // JSON-LD: ItemList con tantos elementos como tejas, sin Offer.
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    const all = ld.join('\n');
    expect(all).toContain('"ItemList"');
    expect(all).not.toContain('"Offer"');
    // Exacto: los ListItem del ItemList (las migas son otro bloque BreadcrumbList y cuentan aparte).
    const lists = ld.flatMap((raw) => {
      const j = JSON.parse(raw) as { '@graph'?: unknown[] };
      return (j['@graph'] ?? [j]) as Array<{ '@type'?: string; itemListElement?: unknown[] }>;
    });
    const itemList = lists.filter((x) => x['@type'] === 'ItemList');
    expect(itemList).toHaveLength(1);
    expect(itemList[0]!.itemListElement).toHaveLength(n);
  });

  test('SSR-3 · la presentación es un enlace que navega y filtra sin JS', async ({ page }) => {
    await page.goto('/es/sellado');
    const link = page.getByRole('navigation', { name: 'Tipos de producto' }).locator('a[href*="sealedSubtype=box"]');
    await expect(link).toHaveCount(1);
    await link.click();
    await expect(page).toHaveURL(/sealedSubtype=box/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/es\/sellado\?sealedSubtype=box$/);
  });

  test('un filtro de set/orden va con noindex', async ({ page }) => {
    await page.goto('/es/sellado?sort=price_asc');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('?page fuera de rango redirige a una página válida (sin «N productos» junto a «Aún no hay sellado»)', async ({ page }) => {
    await page.goto('/es/sellado?page=999');
    await expect(page).not.toHaveURL(/page=999/);
    await expect(page.getByText('Aún no hay sellado')).toHaveCount(0);
  });
});
