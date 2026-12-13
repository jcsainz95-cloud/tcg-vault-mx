import { test, expect } from '@playwright/test';
import { IS_REAL, loginAs } from './utils/auth';

/**
 * §CS-CONTACTOS-ORDEN (CSC-7/8) — Card Show › Contactos en un navegador: «Registro» es la columna 2, el selector «Ordenar»
 * trae «Más recientes» por defecto y «A-Z», y el panel lateral solo existe al elegir un contacto (sin él la tabla usa todo el
 * ancho). En mocks el servidor falso trae tres contactos con fechas y nombres cruzados (orden exacto); contra el backend real
 * el orden exacto depende del dato sembrado, así que ahí se mide lo estructural y, si hay ≥ 2 filas, que A-Z esté ordenado.
 */
const COLLATOR = new Intl.Collator('es', { sensitivity: 'base' });

test.describe('admin · Card Show · Contactos', () => {
  test.beforeEach(async ({ page }) => {
    await loginAs(page, 'admin');
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.goto('/es/admin/card-show?tab=contactos');
    await expect(page.getByTestId('cs-contacts-table')).toBeVisible();
  });

  test('CSC-7 · «Registro» es la columna 2, visible sin scroll horizontal, y el panel no ocupa sitio sin selección', async ({ page }) => {
    const heads = await page.getByTestId('cs-contacts-table').locator('thead th').allTextContents();
    expect(heads[0]).toBe('Contacto');
    expect(heads[1]).toBe('Registro');
    const wrap = page.getByTestId('cs-contacts-table').locator('xpath=..');
    const { sw, cw } = await wrap.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(sw, 'sin scroll horizontal a 1200 px').toBeLessThanOrEqual(cw);
    await expect(page.getByTestId('cs-contacts-layout')).toHaveAttribute('data-panel', 'closed');
    await expect(page.getByRole('complementary', { name: 'Historial' })).toHaveCount(0);
    const tbl = await page.getByTestId('cs-contacts-table').boundingBox();
    const lay = await page.getByTestId('cs-contacts-layout').boundingBox();
    expect(tbl!.width).toBeGreaterThan(lay!.width * 0.95);
  });

  test('CSC-8 · el selector «Ordenar» cambia el orden (recientes por defecto, A-Z) y el panel aparece y se cierra', async ({ page }) => {
    const sel = page.getByLabel('Ordenar');
    await expect(sel).toHaveValue('recent');
    const names = async () => page.locator('[data-testid^="cs-contact-"] button b').allTextContents();
    if (!IS_REAL) expect(await names()).toEqual(['Zeta Prueba', 'Beta Prueba', 'Alfa Prueba']);
    await sel.selectOption('name');
    await expect(sel).toHaveValue('name');
    const az = await names();
    if (!IS_REAL) await expect.poll(names).toEqual(['Alfa Prueba', 'Beta Prueba', 'Zeta Prueba']);
    else expect(az).toEqual([...az].sort((a, b) => COLLATOR.compare(a, b)));
    await sel.selectOption('recent');
    if (!IS_REAL) await expect.poll(names).toEqual(['Zeta Prueba', 'Beta Prueba', 'Alfa Prueba']);

    await page.locator('[data-testid^="cs-contact-"] button').first().click();
    await expect(page.getByRole('complementary', { name: 'Historial' })).toBeVisible();
    await expect(page.getByTestId('cs-contacts-layout')).toHaveAttribute('data-panel', 'open');
  });
});
