import { test, expect } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, IS_REAL } from './utils/auth';
import { disposeTempPasswordActor, provisionTempPasswordActor, type TempPasswordActor } from './utils/temp-actors';

/**
 * §FICHA-CLIENTE (diseño A): la ficha completa del cliente en M6. Corre igual contra el servidor falso y contra el
 * backend real con el seed (sin salvaguarda de solo-mock: no depende de un cliente concreto, toma el primero de la lista).
 * Totales visibles, notas internas (crear/fijar), celular editable por el súper-admin y los enlaces `?userId=` a M4/M5.
 */
test.describe('admin · ficha del cliente (M6)', () => {
  test('cabecera, cuatro cifras, notas y enlaces con ?userId=', async ({ page }) => {
    await loginAs(page, 'admin');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/es/admin/m6');
    await page.getByRole('button', { name: t('es', 'admin.m6.view') }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('ficha-header')).toBeVisible();
    await expect(dialog.getByTestId('strip-purchases')).toContainText('$');
    await expect(dialog.getByTestId('strip-sales')).toContainText('$');

    const note = `Nota e2e ${Date.now()}`;
    await dialog.getByLabel(t('es', 'admin.m6.ficha.notes.label')).fill(note);
    await dialog.getByRole('button', { name: t('es', 'admin.m6.ficha.notes.add') }).click();
    await expect(dialog.getByText(note)).toBeVisible();

    // Las secciones están y todo enlace a pedidos/ventas lleva el filtro del cliente. En modo mock el cliente trae
    // pedidos y ventas: los enlaces DEBEN existir (con el seed real puede no haberlos y solo se recorren los que haya).
    await expect(dialog.locator('#ficha-orders')).toBeVisible();
    await expect(dialog.locator('#ficha-sells')).toBeVisible();
    const links = await dialog.locator('#ficha-orders a[href*="/admin/m4"], #ficha-sells a[href*="/admin/m5"]').all();
    if (!IS_REAL) expect(links.length).toBeGreaterThan(0);
    for (const a of links) {
      await expect(a).toHaveAttribute('href', /userId=/);
    }
    if (process.env.FICHA_SHOT) await page.screenshot({ path: process.env.FICHA_SHOT, fullPage: false });
  });

  test('el súper-admin valida el celular de 10 dígitos', async ({ page }) => {
    await loginAs(page, 'admin');
    await page.goto('/es/admin/m6');
    await page.getByRole('button', { name: t('es', 'admin.m6.view') }).first().click();
    const dialog = page.getByRole('dialog');
    // Acotado al campo del celular: «Editar» también existe en las notas (strict mode).
    await dialog.getByTestId('phone-field').getByRole('button', { name: t('es', 'admin.m6.ficha.phoneEdit') }).click();
    await dialog.getByLabel(/Celular de/).fill('55 12');
    await expect(dialog.getByText(t('es', 'admin.m6.ficha.phoneError'))).toBeVisible();
    await dialog.getByLabel(/Celular de/).fill('+52 55-1234-5678');
    await dialog.getByTestId('ficha-header').getByRole('button', { name: t('es', 'admin.m6.ficha.phoneSave'), exact: true }).click();
    await expect(dialog.getByTestId('phone-field')).toContainText('5678');
  });

  test('§NOMBRE-APELLIDO NA-10: la ficha muestra Nombre y Apellidos; el super_admin los edita con validación y queda guardado', async ({ page }) => {
    // En real se edita un cliente desechable propio (no el primero de la lista, que es del seed y lo comparten otras
    // suites); en mock el primero de la lista es el del servidor falso. Se borra al terminar.
    let actor: TempPasswordActor | null = null;
    try {
      if (IS_REAL) actor = await provisionTempPasswordActor('customer');
      await loginAs(page, 'admin');
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('/es/admin/m6');
      if (actor) {
        await page.getByLabel(t('es', 'admin.m6.searchLabel')).fill(actor.email);
        await expect(page.getByRole('row')).toHaveCount(2); // cabecera + el desechable (la búsqueda ya filtró)
      }
      await page.getByRole('button', { name: t('es', 'admin.m6.view') }).first().click();
      const dialog = page.getByRole('dialog');
      const field = dialog.getByTestId('name-field');
      await expect(field).toContainText('Nombre:');
      await expect(field).toContainText('Apellidos:');
      await field.getByRole('button', { name: 'Editar nombre y apellidos' }).click();
      const edit = dialog.getByTestId('name-field-edit');
      await edit.getByLabel('Nombre', { exact: true }).fill('Ana2');
      await edit.getByLabel('Apellidos', { exact: true }).fill('López');
      await edit.getByLabel('Apellidos', { exact: true }).blur();
      await expect(edit.getByText('Solo letras, sin números, @ ni _')).toBeVisible();
      await expect(edit.getByRole('button', { name: 'Guardar' })).toBeDisabled();
      await edit.getByLabel('Nombre', { exact: true }).fill('Ana María');
      await edit.getByRole('button', { name: 'Guardar' }).click();
      await expect(dialog.getByTestId('name-field')).toContainText('Ana María López');
    } finally {
      await disposeTempPasswordActor(actor);
    }
  });
});
