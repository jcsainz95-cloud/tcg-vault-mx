import { test, expect, type Locator, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §PATRON-COMPRA criterios 18 y 19 a 390 y 1280 px, es y en. Solo mock: el interruptor `tcg.mock.buylistPattern`
 * (`src/lib/api/buylist-pattern-mock.ts`) declara con patrón `sri-cyc-1` (mesa) y `sri-1` de `sr-3001` (portal).
 */
const SHOTS = process.env.PATRON_SHOTS;

async function setup(page: Page, role: 'admin' | 'customer') {
  await page.addInitScript(() => window.localStorage.setItem('tcg.mock.buylistPattern', '1'));
  await loginAs(page, role);
}

/** Ancho propio y no posición: a 390 px la mesa ya se desplaza en horizontal por «Colas del ciclo» (ver `m5-por-pagar`). */
async function expectFits(locator: Locator, width: number) {
  const box = await locator.evaluate((el) => ({ own: el.getBoundingClientRect().width, extra: el.scrollWidth - el.clientWidth }));
  expect(box.own).toBeLessThanOrEqual(width);
  expect(box.extra).toBeLessThanOrEqual(0);
}

for (const width of [390, 1280]) {
  for (const locale of ['es', 'en'] as const) {
    test(`PATRON-19 · mesa ${width}px ${locale}: se elige el declarado, el otro patrón o Normal`, async ({ page }) => {
      mockOnly('línea con patrón del servidor falso (`sr-3005`)');
      await page.setViewportSize({ width, height: 900 });
      await setup(page, 'admin');
      await page.goto(`/${locale}/admin/m5`);
      await page.getByRole('tab', { name: new RegExp(`^${t(locale, 'admin.m5.tabs.verificando')}`) }).click();
      const row = page.getByTestId('m5-request-sr-3005').getByTestId('m5-item-sri-cyc-1');
      const selector = row.getByTestId('received-version-sri-cyc-1');
      const approve = row.getByTestId('f2-approve-sri-cyc-1');
      const declared = selector.locator('button[data-stamp="610001"]');
      await expect(declared).toHaveText(`Poké Ball${t(locale, 'admin.m5.flow.f2.version.declared')}`);
      await expect(selector.locator('button[data-stamp="610002"]')).toHaveText('Master Ball');
      await selector.locator('button[data-lang="en"]').click();
      await expect(approve).toBeDisabled();
      const mismatch = selector.getByTestId('received-version-mismatch-sri-cyc-1');
      for (const value of ['610002', 'normal', '610001']) {
        const option = selector.locator(`button[data-stamp="${value}"]`);
        await option.click();
        await expect(option).toHaveAttribute('aria-pressed', 'true');
        await expect(approve).toBeEnabled();
        // §MESA-ALZA: con otra versión el botón deja de decir «al pactado».
        await expect(approve).toHaveText(t(locale, `admin.m5.flow.f2.actions.${value === '610001' ? 'approve' : 'approveArrived'}`));
        await expect(mismatch).toHaveCount(value === '610001' ? 0 : 1);
        if (value !== '610001') await expect(mismatch).toContainText('Poké Ball');
        await expectFits(selector, width);
      }
      if (SHOTS && locale === 'es') await row.screenshot({ path: `${SHOTS}/mesa-${width}.png` });
      await approve.click();
      await expect(selector).toHaveCount(0);
    });

    test(`PATRON-18 · portal ${width}px ${locale}: «llegó como; declaraste» con los dos patrones`, async ({ page }) => {
      mockOnly('línea con patrón del servidor falso (`sr-3001`)');
      await page.setViewportSize({ width, height: 900 });
      await setup(page, 'customer');
      await page.goto(`/${locale}/buylist/requests/sr-3001`);
      const lang = t(locale, 'sellerFlujo.version.name.en');
      const arrived = page.getByTestId('seller-version-arrived-sri-1');
      await expect(arrived).toHaveText(
        t(locale, 'sellerFlujo.version.arrivedAs')
          .replace('{received}', `${lang} · Master Ball`)
          .replace('{declared}', `${lang} · Poké Ball`),
      );
      const block = page.getByTestId('seller-version-sri-1');
      await expectFits(block, width);
      if (SHOTS && locale === 'es') await block.locator('xpath=ancestor::li[1]').screenshot({ path: `${SHOTS}/portal-${width}.png` });
    });
  }
}
