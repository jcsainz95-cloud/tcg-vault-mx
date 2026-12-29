import { expect, test, type Page } from '@playwright/test';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §CARDSHOW-BOLETOS E1 en un navegador, a 390 y 1280 px: la página pública (precio vigente y el otro, menores, Pase anual)
 * y el panel (precios propuestos y Pase anual) en es y en. Todo con datos de prueba del modo mocks.
 */
const SHOTS = process.env.CS1_SHOTS;
const WIDTHS = [390, 1280] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const width of WIDTHS) {
  test.describe(`Card Show · boletos (${width} px)`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('página pública: Early Bird y precio del día, menores, Pase anual y nada que comprar', async ({ page, context, baseURL }) => {
      mockOnly('escenario de la página por cookie del modo mocks');
      await context.addCookies([{ name: 'cs-mock-page', value: 'boletos', url: baseURL as string }]);
      await page.goto('/card-show');
      const entry = page.locator('#entradas');
      await expect(entry.getByTestId('cs-price-current')).toContainText('MX$60.00');
      await expect(entry.getByTestId('cs-price-other')).toContainText('MX$100.00');
      await expect(entry).toContainText('A los niños menores de 12 años no se les cobra');
      await expect(entry).toContainText('La venta abre pronto');
      const pass = page.locator('#pase');
      await expect(pass).toContainText('2 ediciones más en 2027: fecha y sede por confirmar');
      await expect(pass).toContainText('MX$150.00');
      await expect(page.getByRole('link', { name: /Comprar/ })).toHaveCount(0);
      expect(await overflow(page), 'sin desplazamiento horizontal').toBeLessThanOrEqual(0);
      await shot(page, `pagina-es-${width}`);
      await entry.scrollIntoViewIfNeeded();
      if (SHOTS) await entry.screenshot({ path: `${SHOTS}/pagina-entradas-${width}.png` });
      if (SHOTS) await pass.screenshot({ path: `${SHOTS}/pagina-pase-${width}.png` });
    });

    for (const locale of ['es', 'en'] as const) {
      test(`panel (${locale}): precios propuestos sin guardar y Pase anual con la venta apagada`, async ({ page }) => {
        mockOnly('evento y temporada de prueba del modo mocks');
        const es = locale === 'es';
        // La apertura propuesta es la mayor entre 15-ene-2027 y hoy (§8): reloj del navegador fijo antes del 15.
        await page.clock.setFixedTime(new Date('2027-01-10T12:00:00Z'));
        await loginAs(page, 'admin');
        await page.goto(`/${locale}/admin/card-show`);

        const price = page.getByLabel(es ? 'Precio del pase' : 'Pass price');
        await expect(price).toHaveValue('150');
        await expect(page.getByLabel(es ? 'Cupo de pases' : 'Passes available')).toHaveValue('200');
        await expect(page.getByTestId('cs-pass-status')).toContainText(es ? 'No se está vendiendo' : 'Not on sale');
        await expect(page.getByRole('switch', { name: /Pase anual|Annual Pass/ })).toHaveAttribute('aria-checked', 'false');
        await shot(page, `panel-pase-${locale}-${width}`);
        await page.getByRole('button', { name: es ? 'Guardar Pase anual' : 'Save Annual Pass' }).click();
        await expect(page.getByText(es ? '✓ Guardado' : '✓ Saved')).toBeVisible();

        await page.getByRole('button', { name: es ? 'Abrir Card Show de prueba' : 'Open Card Show de prueba' }).click();
        await page.getByRole('tab', { name: es ? 'Editar' : 'Edit' }).click();
        await expect(page.getByTestId('cs-sale-status')).toContainText(es ? 'No se está vendiendo' : 'Not on sale');
        await expect(page.getByLabel(es ? 'Abre la venta en línea' : 'Online sales open')).toHaveValue('2027-01-15T00:00');
        await shot(page, `panel-datos-${locale}-${width}`);

        await page.getByRole('tab', { name: es ? 'Entradas y torneos' : 'Entry and tournaments' }).click();
        const early = page.getByLabel('Early Bird', { exact: true });
        const day = page.getByLabel(es ? 'Precio del día' : 'Day price', { exact: true });
        await expect(early).toHaveValue('60');
        await expect(day).toHaveValue('100');
        await early.fill('120');
        await page.getByRole('button', { name: es ? 'Guardar precios' : 'Save prices' }).click();
        await expect(page.getByText(es ? 'El Early Bird no puede ser mayor que el precio del día.' : 'Early Bird cannot be higher than the day price.')).toBeVisible();
        expect(await overflow(page), 'sin desplazamiento horizontal').toBeLessThanOrEqual(0);
        await shot(page, `panel-precios-${locale}-${width}`);
      });
    }
  });
}
