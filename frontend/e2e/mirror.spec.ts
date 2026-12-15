import { test, expect, type Page } from '@playwright/test';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §BOVEDA-WA-ACC_4 (BWA-77/82/83) · ESPEJO panel ↔ cliente, en mocks: los mismos datos producen las mismas líneas,
 * cantidades y estados en «Qué debe haber» (panel) y en «Mi bóveda» (cliente), y el pedido muestra accesorios,
 * envío cobrado, «Reembolsada · MX$X» (el faltante en curso y el reemplazo NO se ven) y reembolsos. Mock-only: el stack real no tiene estos datos de prueba.
 */
async function readAccessories(page: Page, listTestId: string) {
  return page.getByTestId(listTestId).evaluate((el) => {
    const out: Record<string, string[]> = {};
    el.querySelectorAll<HTMLElement>('[data-accessory-id]').forEach((row) => {
      out[row.dataset.accessoryId!] = Array.from(row.querySelectorAll<HTMLElement>('[data-state]')).map((s) => `${s.dataset.state}:${s.dataset.qty}`);
    });
    return out;
  });
}

test.describe('espejo cliente ↔ dueño (mock)', () => {
  test('«Qué debe haber» del panel y «Tu cajón» del cliente listan lo mismo', async ({ browser }) => {
    mockOnly('usa los datos de espejo del mock de u-777');
    const adminPage = await (await browser.newContext()).newPage();
    await loginAs(adminPage, 'admin');
    await adminPage.goto('/es/admin/vaults/u-777?tab=physical');
    await expect(adminPage.getByTestId('physical-accessories')).toBeVisible();
    const panel = await readAccessories(adminPage, 'physical-accessories');

    const clientPage = await (await browser.newContext()).newPage();
    await loginAs(clientPage, 'customer');
    await clientPage.goto('/es/vault');
    await clientPage.getByRole('tab', { name: 'Tu cajón' }).click();
    await expect(clientPage.getByTestId('vault-physical-accessories')).toBeVisible();
    const client = await readAccessories(clientPage, 'vault-physical-accessories');

    // `_4` §4.1 (excepción del dueño): el faltante del panel se pliega a «En cajón» del cliente; el resto es idéntico.
    expect(panel['acc-sleeves']).toEqual(['custody:1', 'missing:1']);
    expect(client).toEqual({ ...panel, 'acc-sleeves': ['custody:2'] });
    expect(panel['acc-energy-fire']).toEqual(['custody:5']);
    // Nada interno al cliente: ni folio ni ubicación del cajón.
    await expect(clientPage.getByTestId('vault-physical')).not.toContainText(/INV-\d|C\d{2}-F\d{2}/);
    await expect(clientPage.getByTestId('vault-physical')).not.toContainText(/faltante|reemplaz/i);
  });

  test('el pedido del cliente muestra accesorios, envío cobrado, «Reembolsada · MX$X» y reembolsos', async ({ page }) => {
    mockOnly('ord-9005 con datos de espejo');
    await loginAs(page, 'customer');
    await page.goto('/es/orders/ord-9005');
    const list = page.getByTestId('order-accessories');
    await expect(list).toBeVisible();
    await expect(list.locator('[data-line-id]')).toHaveCount(2);
    await expect(list.locator('[data-refund-state="succeeded"]')).toContainText('Reembolsada · MX$180.00');
    await expect(page.locator('main')).not.toContainText(/faltante|no encontrada|dañada|reemplaz/i);
    await expect(page.getByTestId('order-shipping-fee')).toHaveAttribute('data-cents', '17500');
    await expect(page.getByTestId('order-refunds').locator('[data-refund-state="succeeded"]')).toHaveAttribute('data-cents', '18000');
  });
});
