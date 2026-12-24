import { test, expect, type Locator } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §M5-POR-PAGAR · MP-11: a 390 y 1280 px, es y en, las pestañas, sus contadores y el aviso «ya está lista para pagar»
 * caben en el ancho de la pantalla. Solo mock (`sr-3005`: dos líneas compradas sin veredicto; al decidirlas pasa a ser pagable).
 * El aviso «no se pudo confirmar» no se puede provocar aquí (el servidor falso siempre manda `isPayable`): lo mide qa.
 */
/**
 * Se mide cada pieza, no `scrollWidth` de la página: a 390 px la página ya se desborda por la tabla de «Colas del ciclo»
 * (anterior a esto y ajena).
 */
async function expectFits(locator: Locator, width: number) {
  const box = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, extra: el.scrollWidth - el.clientWidth };
  });
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(width);
  expect(box.extra).toBeLessThanOrEqual(0);
}

for (const width of [390, 1280]) {
  for (const locale of ['es', 'en'] as const) {
    test(`MP-11 · ${width}px ${locale}: pestañas, contadores y aviso sin desbordar`, async ({ page }) => {
      mockOnly('sigue `sr-3005` del fixture y decide sus líneas');
      const tab = (key: string) => page.getByRole('tab', { name: new RegExp(`^${t(locale, `admin.m5.tabs.${key}`)}`) });
      await page.setViewportSize({ width, height: 900 });
      await loginAs(page, 'admin');
      await page.goto(`/${locale}/admin/m5`);

      const expectTabsFit = async () => {
        for (const key of ['por_ofertar', 'con_vendedor', 'verificando', 'por_pagar']) {
          await expect(tab(key)).toHaveText(/\d+$/);
          await expectFits(tab(key), width);
        }
      };
      await expectTabsFit();

      await tab('verificando').click();
      const card = page.getByTestId('m5-request-sr-3005');
      await expect(card).toBeVisible();
      const notice = page.getByTestId('m5-ready-notice');
      // Cada raw pide confirmar el idioma que llegó antes de «Aprobar al pactado».
      for (const id of ['sri-cyc-1', 'sri-cyc-2']) {
        const row = card.getByTestId(`m5-item-${id}`);
        await row.getByRole('button', { name: new RegExp(`${t(locale, 'admin.m5.flow.f2.version.declared')}$`) }).click();
        const approve = row.getByRole('button', { name: t(locale, 'admin.m5.flow.f2.actions.approve'), exact: true });
        await approve.click();
        await expect(approve).toHaveCount(0);
      }
      await expect(notice).toContainText(t(locale, 'admin.m5.readyToPay.notice', { id: 'sr-3005' }));
      await expect(tab('verificando')).toHaveAttribute('aria-selected', 'true');
      await expectFits(notice.getByRole('status'), width);
      await expectTabsFit();

      await notice.getByRole('button', { name: t(locale, 'admin.m5.readyToPay.go') }).click();
      await expect(tab('por_pagar')).toHaveAttribute('aria-selected', 'true');
      await expect(card).toBeVisible();
      await expectTabsFit();
    });
  }
}
