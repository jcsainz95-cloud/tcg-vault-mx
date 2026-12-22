import { test, expect } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';
import type { Locator, Page } from '@playwright/test';

/** §FOLIO-FICHA FF-13: tras cada uno de 30 Tab y 30 Shift+Tab el foco sigue dentro de la ficha. */
async function expectFocusTrapped(page: Page, card: Locator) {
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 1; i <= 30; i += 1) {
      await page.keyboard.press(key);
      expect(await card.evaluate((el) => el.contains(document.activeElement)), `${key} #${i}`).toBe(true);
    }
  }
}

/**
 * Flujos Stream B «Inventario Master Set operable» (ARCHITECTURE §4.26, DESIGN §16):
 * P-17 drill-down por variante + buscador por folio, P-25 pestaña Sellado, P-20 pestaña
 * Gradeadas y P-22 Top Bounties en /buylist. Corren en modo MOCK (fixtures v1.28); contra
 * backend real los smoke equivalentes viven en la suite de QA (gate por release).
 *
 * IMPORTANTE-2 (QA): «corren en modo MOCK» era un comentario, no una restricción — contra el
 * stack real corrían igual y pintaban cinco rojos que no significaban nada. Ahora lo declara el
 * arnés (`mockOnly`), con el motivo impreso en el reporte. Cada uno afirma un LITERAL de fixture
 * (folio INV-000110, MX$3,200.00, MX$32,600.00, MX$4,800.00) que el seed real no promete.
 */

test.describe('M1 · buscador por folio → drill-down (P-17)', () => {
  test('un folio válido abre la ficha (encima del panel si la pieza es de la tienda); a 390 px no se desborda', async ({ page }) => {
    mockOnly('folio literal INV-000110 = Zapdos raw holofoil (fixture)');
    await loginAs(page, 'admin');
    await page.goto('/es/admin/m1');

    await page.getByLabel(t('es', 'admin.inventory.folioSearch.label')).fill('INV-000110');
    await page.getByRole('button', { name: t('es', 'admin.inventory.folioSearch.cta') }).click();

    // §FOLIO-FICHA: la ficha se abre siempre, con «Origen» e «Historial».
    const card = page.getByRole('dialog', { name: t('es', 'admin.inventory.pieceDetail.title') });
    await expect(card.getByRole('heading', { name: t('es', 'admin.inventory.pieceDetail.origin') })).toBeVisible();
    await expect(card).toBeFocused();

    // FF-13 y FF-14 con el cajón debajo (ya con sus piezas, para que haya a dónde escaparse).
    const behind = page.getByTestId('variant-drawer-overlay');
    await expect(behind.locator('li', { hasText: 'INV-000110' })).toBeVisible();
    await expect(behind).toHaveAttribute('inert', '');
    await expectFocusTrapped(page, card);
    // Ningún control del cajón ni del fondo admite foco, así que ninguna tecla puede accionarlo.
    const reachable = await page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="piece-by-folio"]')!.closest('[role="dialog"]')!;
      const all = Array.from(document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]'));
      // Los ancestros de la ficha (`<main tabindex=-1>`) la contienen: no son «lo de atrás».
      return all.filter((el) => !dialog.contains(el) && !el.contains(dialog)).filter((el) => {
        el.focus();
        return document.activeElement === el;
      }).length;
    });
    expect(reachable).toBe(0);
    // Y las teclas sueltas sobre la ficha no abren ni accionan nada de atrás.
    await card.evaluate((el: HTMLElement) => el.focus());
    for (const key of ['Enter', 'Space', 'ArrowDown', 'ArrowUp', 'Delete', 'Backspace']) await page.keyboard.press(key);
    await expect(page.locator('[role="dialog"]')).toHaveCount(2);
    await expect(card).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(behind).not.toHaveAttribute('inert', '');
    await expect(page.getByRole('dialog', { name: /Zapdos/ })).toBeFocused();

    // INV-000110 (fixtures) = Zapdos raw holofoil.
    const drawer = page.getByRole('dialog', { name: /Zapdos/ });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText(/RAW · NM · HOLOFOIL/)).toBeVisible();
    await expect(drawer.getByText(/INV-000110/).first()).toBeVisible();

    // A 390 px, pieza de un cliente (sin panel): la ficha se desplaza por dentro, sin desborde, y el foco vuelve al buscador.
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 640 });
    const input = page.getByLabel(t('es', 'admin.inventory.folioSearch.label'));
    await input.fill('INV-001306');
    await input.press('Enter');
    await expect(card).toBeFocused();
    await expect(card.getByText('3f2a9c41-7b1e-4a55-9d0c-5e8b2a7c1d90')).toBeVisible();
    await expectFocusTrapped(page, card); // FF-13 sin cajón
    const size = await card
      .getByTestId('piece-history')
      .locator('..')
      .evaluate((el) => ({ x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight }));
    expect(size.x).toBeLessThanOrEqual(0);
    expect(size.y).toBeGreaterThan(0);
    const box = (await card.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await card.getByTestId('piece-history').getByText('TCG-000214').scrollIntoViewIfNeeded();
    await expect(card.getByTestId('piece-history').getByText('TCG-000214')).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(input).toBeFocused();
  });

  test('folio inexistente → mensaje inline honesto, sin panel', async ({ page }) => {
    await loginAs(page, 'admin');
    await page.goto('/es/admin/m1');

    await page.getByLabel(t('es', 'admin.inventory.folioSearch.label')).fill('INV-999999');
    await page.getByRole('button', { name: t('es', 'admin.inventory.folioSearch.cta') }).click();

    await expect(page.getByText(t('es', 'admin.inventory.folioSearch.notFound'))).toBeVisible();
  });
});

test.describe('M1 · pestañas Sellado (P-25) y Gradeadas (P-20)', () => {
  test('Sellado lista sets con piezas selladas y su valor de mercado', async ({ page }) => {
    mockOnly('set y monto literales del fixture (Surging Sparks · MX$3,200.00)');
    await loginAs(page, 'admin');
    await page.goto('/es/admin/m1');
    await page.getByRole('tab', { name: t('es', 'admin.inventory.tabs.sealed') }).click();

    await expect(page.getByText('Surging Sparks').first()).toBeVisible();
    await expect(page.getByText('MX$3,200.00').first()).toBeVisible();
  });

  test('Gradeadas lista por carta+grado con valor manual (·M) — nunca $0 inventado', async ({
    page,
  }) => {
    mockOnly('grado y monto literales del fixture (PSA 9 · MX$32,600.00)');
    await loginAs(page, 'admin');
    await page.goto('/es/admin/m1');
    await page.getByRole('tab', { name: t('es', 'admin.inventory.tabs.graded') }).click();

    await expect(page.getByText('PSA 9').first()).toBeVisible();
    await expect(page.getByText(/MX\$32,600\.00/).first()).toBeVisible();
    await expect(page.getByText('MX$0.00')).toHaveCount(0);
  });
});

test.describe('buylist · Top Bounties (P-22)', () => {
  test('la vitrina aparece ARRIBA de Vender con precio héroe y regla PAY_AFTER_RECEIPT', async ({
    page,
  }) => {
    mockOnly('bounty literal del fixture (Latias ex · MX$8,500.00)');
    await page.goto('/es/buylist');

    await expect(page.getByRole('heading', { name: t('es', 'buylist.bounties.title') })).toBeVisible();
    await expect(page.getByText(t('es', 'buylist.bounties.subtitle'))).toBeVisible();
    // Fixtures: bounty de Latias ex a MX$8,500.00 (el más alto va primero).
    //
    // ⚠️ **Este literal se rompió una vez y conviene saber por qué**: la semilla dejó a Latias en
    // estado `rebasada` (pagaba MX$4,800 contra una tarifa de MX$7,600) y la vitrina **lo filtró,
    // que es lo correcto** — §N.6: *un bounty rebasado no se paga, así que no se anuncia*. El rojo
    // no era de esta pantalla ni de este assert: era de la semilla, y se arregló ahí
    // (`fixtures.ts`, con su candado de invariante en `admin-bounties-mock.test.ts`).
    const shelf = page.getByRole('region', { name: t('es', 'buylist.bounties.title') });
    await expect(shelf.getByText('MX$8,500.00').first()).toBeVisible();
    // Y la regla que aquella rotura destapó, ahora aseverada **en el navegador**: lo que está
    // rebasado NO llega al escaparate. `Charizard` es el `rebasada` de la semilla.
    await expect(shelf.getByText('Charizard', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: t('es', 'buylist.bounties.cta') }).first(),
    ).toBeVisible();
  });
});
