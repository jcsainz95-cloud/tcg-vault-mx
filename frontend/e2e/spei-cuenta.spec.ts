import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * SPEI-PANTALLA — pago por transferencia CON CUENTA (bóveda), con el servidor falso: las instrucciones se ven tras
 * pedirlas y se puede volver a ellas después de recargar. A 390 px y a 1280 px, en ES y EN.
 */
test.beforeEach(() => mockOnly('el servidor falso responde SPEI y recuerda el pedido'));

async function noOverflow(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
}

async function expectInstructions(page: Page) {
  const block = page.getByTestId('spei-instructions');
  await expect(block.getByTestId('spei-clabe')).toHaveText(/^\d{18}$/);
  await expect(block.getByTestId('spei-reference')).toHaveText(/\d+/);
  await expect(block.getByTestId('spei-amount')).toContainText('$');
  await expect(block.getByTestId('spei-expires')).toBeVisible();
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  for (const locale of ['es', 'en'] as const) {
    test(`con cuenta · transferencia · ${viewport.width}px · ${locale}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await loginAs(page, 'customer');
      await page.goto(`/${locale}/catalog`);
      await page.getByRole('button', { name: t(locale, 'catalog.addToCart') }).first().click();
      await page.goto(`/${locale}/checkout`);
      await page.getByTestId('payment-method-spei').click();
      await page.getByRole('button', { name: t(locale, 'checkout.paymentMethod.speiPay') }).last().click();

      await expectInstructions(page);
      await expect(page.getByTestId('spei-instructions')).toBeFocused();
      await expect(page.getByText(t(locale, 'checkout.empty'))).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: t(locale, 'checkout.spei.screenTitle') })).toBeInViewport();
      await noOverflow(page);

      await page.reload();
      await page.getByTestId('pending-spei-orders').getByRole('link').first().click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/orders/`));
      await expectInstructions(page);
      await noOverflow(page);
    });
  }
}
