import { test, expect } from '@playwright/test';
import { loginAs, mockOnly } from './utils/auth';

/**
 * Saldos a favor SPEI (docs/API_CONTRACT_SPEI_EXCEDENTE.md §3, SPEI-31..34) — solo mock: los datos viven en
 * `lib/api/spei-excess.ts`. Súper-admin: 4 motivos, aviso de antigüedad, fila vieja resaltada y «Devolver» con confirmación.
 */
test.describe('admin · saldos a favor SPEI (mock)', () => {
  test('lista los 4 motivos, resalta >60 días y devuelve con confirmación', async ({ page }) => {
    mockOnly('Los saldos viven en el mock de lib/api/spei-excess.ts.');
    await loginAs(page, 'admin');
    await page.goto('/es/admin/refunds?tab=saldos');

    await expect(page.getByTestId('spei-excess-age-warning')).toContainText('75-90');
    for (const [id, m] of [['sx-1', 'Pagó de más'], ['sx-2', 'Pedido vencido'], ['sx-3', 'Pagó tarde'], ['sx-4', 'Sin pedido']]) {
      await expect(page.getByTestId(`spei-excess-row-${id}`).getByText(m, { exact: true })).toBeVisible();
    }
    await expect(page.getByTestId('spei-excess-row-sx-2')).toHaveAttribute('data-old', 'true');
    await expect(page.getByTestId('spei-excess-row-sx-1')).not.toHaveAttribute('data-old', 'true');

    await page.getByTestId('spei-excess-return-sx-1').click();
    await expect(page.getByTestId('spei-excess-confirm-body')).toContainText('a la cuenta de origen');
    await page.getByRole('button', { name: /^Devolver MX\$/ }).click();
    await expect(page.getByTestId('spei-excess-done')).toBeVisible();
  });

  test('marcar como resuelto pide nota y cierra la fila', async ({ page }) => {
    mockOnly('Los saldos viven en el mock de lib/api/spei-excess.ts.');
    await loginAs(page, 'admin');
    await page.goto('/es/admin/refunds?tab=saldos');
    await page.getByTestId('spei-excess-resolve-sx-4').click();
    await expect(page.getByTestId('spei-excess-resolve-confirm')).toBeDisabled();
    await page.getByTestId('spei-excess-resolve-note').fill('Devuelto por fuera');
    await page.getByTestId('spei-excess-resolve-confirm').click();
    await expect(page.getByTestId('spei-excess-done')).toContainText('resuelto');
    await expect(page.getByTestId('spei-excess-row-sx-4')).toHaveCount(0);
  });
});
