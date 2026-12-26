import { test, expect, type Locator, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §MESA-VERSION criterios 8 y 16 a 390 y 1280 px, es y en. Solo mock: el interruptor `tcg.mock.mesaVersion`
 * (`src/lib/api/buylist-mesa-version-mock.ts`) prepara `sr-3005` y responde como el servidor real.
 */
const SHOTS = process.env.MESA_SHOTS;

async function openDesk(page: Page, locale: 'es' | 'en') {
  await page.addInitScript(() => window.localStorage.setItem('tcg.mock.mesaVersion', '1'));
  await loginAs(page, 'admin');
  await page.goto(`/${locale}/admin/m5`);
  await page.getByRole('tab', { name: new RegExp(`^${t(locale, 'admin.m5.tabs.verificando')}`) }).click();
  return page.getByTestId('m5-request-sr-3005');
}

/** Ancho propio y no posición: a 390 px la mesa ya se desplaza en horizontal por «Colas del ciclo» (ver `m5-por-pagar`). */
async function expectFits(locator: Locator, width: number) {
  const box = await locator.evaluate((el) => ({ own: el.getBoundingClientRect().width, extra: el.scrollWidth - el.clientWidth }));
  expect(box.own).toBeLessThanOrEqual(width);
  expect(box.extra).toBeLessThanOrEqual(0);
}

/** Para la captura, la barra fija de pago no debe tapar lo que se enseña (no cambia lo que se prueba: solo corre con `MESA_SHOTS`). */
const shot = async (locator: Locator, name: string) => {
  if (!SHOTS) return;
  const style = await locator.page().addStyleTag({ content: '[class*="sticky"],[class*="fixed"]{position:static !important}' });
  await locator.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
  await style.evaluate((el) => (el as Element).remove());
};

for (const width of [390, 1280]) {
  for (const locale of ['es', 'en'] as const) {
    test(`MESA-8 · ${width}px ${locale}: del «sin precio» a la propuesta enviada`, async ({ page }) => {
      mockOnly('versión sin precio del servidor falso (`sr-3005`)');
      await page.setViewportSize({ width, height: 900 });
      const request = await openDesk(page, locale);
      const row = request.getByTestId('m5-item-sri-cyc-1');
      await row.getByTestId('received-version-sri-cyc-1').locator('button[data-lang="es"]').click();
      await row.getByTestId('f2-approve-sri-cyc-1').click();
      const banner = row.getByTestId('version-unavailable-sri-cyc-1');
      await expect(banner).toContainText(t(locale, 'admin.m5.flow.f2.version.errors.unavailableManual'));
      await expectFits(banner, width);
      await shot(row, `aviso-${locale}-${width}`);
      await banner.getByRole('button', { name: t(locale, 'admin.m5.flow.f2.actions.reduce'), exact: true }).click();
      const panel = row.getByTestId('f2-panel-reduce-sri-cyc-1');
      await expect(panel.getByTestId('f2-revise-ceiling-sri-cyc-1')).toHaveText(t(locale, 'admin.m5.flow.f2.revise.ceiling'));
      await expect(panel.getByTestId('f2-revise-reason-sri-cyc-1')).toHaveCount(0);
      await expect(panel.getByTestId('f2-revise-fixed-reason-sri-cyc-1')).toHaveText(t(locale, 'admin.m5.flow.f2.revise.reasonFixed'));
      await expect(panel.getByRole('textbox', { name: t(locale, 'admin.m5.flow.f2.revise.noteOptional') })).toBeVisible();
      await panel.getByTestId('f2-revise-amount-sri-cyc-1').fill('30');
      await expect(panel.getByTestId('f2-revise-net-value-sri-cyc-1')).toBeVisible();
      await expect(panel.getByTestId('f2-revise-send-sri-cyc-1')).toBeEnabled();
      await expectFits(panel, width);
      await shot(panel, `panel-tope-${locale}-${width}`);
      await panel.getByTestId('f2-revise-send-sri-cyc-1').click();
      await expect(row.getByTestId('f2-waiting-sri-cyc-1')).toBeVisible();
      await expect(banner).toHaveCount(0);
    });

    test(`MESA-16 · ${width}px ${locale}: «No llegó» que llega, de elegir a la baja; y la rechazada por otra causa`, async ({ page }) => {
      mockOnly('línea «No llegó» del servidor falso (`sr-3005`)');
      await page.setViewportSize({ width, height: 900 });
      const request = await openDesk(page, locale);
      const row = request.getByTestId('m5-item-sri-cyc-2');
      await expect(row.getByTestId('version-reappeared-sri-cyc-2')).toHaveText(t(locale, 'admin.m5.flow.f2.version.reappeared'));
      const selector = row.getByTestId('received-version-sri-cyc-2');
      await expect(selector.locator('button[aria-pressed="true"]')).toHaveCount(0);
      const approve = row.getByTestId('f2-approve-sri-cyc-2');
      await expect(approve).toBeDisabled();
      await expectFits(selector, width);
      await shot(row, `no-llego-selector-${locale}-${width}`);
      await selector.locator('button[data-lang="es"]').click();
      await approve.click();
      await expect(row.getByTestId('f2-waiting-sri-cyc-2')).toBeVisible();
      await expect(request.getByText(t(locale, 'admin.m5.flow.f2.version.lowered'))).toBeVisible();

      const other = request.getByTestId('m5-item-sri-cyc-3');
      await other.getByTestId('received-version-sri-cyc-3').locator('button[data-lang="es"]').click();
      await other.getByTestId('f2-approve-sri-cyc-3').click();
      const notice = request.getByText(t(locale, 'admin.m5.flow.f2.version.itemFinalRejected'));
      await expect(notice).toBeVisible();
      const box = notice.locator('xpath=ancestor-or-self::*[@role="status"][1]');
      await expectFits(box, width);
      await shot(box, `item-final-${locale}-${width}`);
    });
  }
}

/**
 * §MESA-VERSION «Tras las compuertas»: criterios 17 (parte de navegador), 18 y el orden nota → botones. Capturas `vuelta2-*`.
 */
for (const width of [390, 1280]) {
  for (const locale of ['es', 'en'] as const) {
    test(`MESA-17 · ${width}px ${locale}: la nota antes del envío y «el precio escrito a mano ya no aplica»`, async ({ page }) => {
      mockOnly('el `409` de la regla 9 lo provoca el servidor falso (`tcg.mock.mesaVersionPriceBack`)');
      await page.setViewportSize({ width, height: 900 });
      const request = await openDesk(page, locale);
      const row = request.getByTestId('m5-item-sri-cyc-1');
      await row.getByTestId('received-version-sri-cyc-1').locator('button[data-lang="es"]').click();
      await row.getByTestId('f2-approve-sri-cyc-1').click();
      const banner = row.getByTestId('version-unavailable-sri-cyc-1');
      await banner.getByRole('button', { name: t(locale, 'admin.m5.flow.f2.actions.reduce'), exact: true }).click();
      const panel = row.getByTestId('f2-panel-reduce-sri-cyc-1');
      await panel.getByTestId('f2-revise-amount-sri-cyc-1').fill('30');
      await expect(panel.getByTestId('f2-revise-net-value-sri-cyc-1')).toBeVisible();
      const note = panel.getByRole('textbox', { name: t(locale, 'admin.m5.flow.f2.revise.noteOptional') });
      const send = panel.getByTestId('f2-revise-send-sri-cyc-1');
      const noteBox = (await note.boundingBox())!;
      const sendBox = (await send.boundingBox())!;
      expect(noteBox.y + noteBox.height).toBeLessThanOrEqual(sendBox.y);
      // Teclado: de la nota se llega a «Cancelar» y a «Enviar propuesta».
      await note.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(send).toBeFocused();
      await expectFits(panel, width);
      await shot(panel, `vuelta2-panel-nota-${locale}-${width}`);

      await page.evaluate(() => window.localStorage.setItem('tcg.mock.mesaVersionPriceBack', '1'));
      await send.click();
      const alert = panel.getByRole('alert');
      await expect(alert).toHaveText(t(locale, 'admin.m5.flow.f2.revise.errors.manualNotApplicable'));
      await expect(panel.getByTestId('f2-revise-reason-sri-cyc-1')).toBeVisible();
      await expect(panel.getByTestId('f2-revise-ceiling-sri-cyc-1')).toHaveCount(0);
      await expect(banner).toHaveCount(0);
      await expect(row.getByTestId('f2-waiting-sri-cyc-1')).toHaveCount(0);
      await expectFits(panel, width);
      await shot(panel, `vuelta2-no-aplica-${locale}-${width}`);

      // Regla 11 (criterio 19): este panel ya no envía; cambiar monto, motivo o nota no lo reactiva ni borra la frase.
      const gone = t(locale, 'admin.m5.flow.f2.revise.errors.manualNotApplicable');
      const stillBlocked = async () => {
        await expect(send).toBeDisabled();
        await expect(alert).toHaveText(gone);
      };
      await stillBlocked();
      await panel.getByTestId('f2-revise-amount-sri-cyc-1').fill('25');
      await expect(panel.getByTestId('f2-revise-net-value-sri-cyc-1')).toBeVisible();
      await stillBlocked();
      await panel.getByTestId('f2-revise-reason-sri-cyc-1').selectOption('other');
      await stillBlocked();
      await panel.getByRole('textbox', { name: t(locale, 'admin.m5.flow.f2.revise.noteLabel') }).fill('nota inventada de prueba');
      await stillBlocked();
      await shot(panel, `vuelta3-bloqueado-${locale}-${width}`);

      // «Cancelar» cierra; abierto otra vez es el panel normal y, con monto válido y la versión elegida, envía.
      await panel.getByRole('button', { name: t(locale, 'admin.m5.flow.f2.revise.cancel'), exact: true }).click();
      await expect(panel).toHaveCount(0);
      await row.getByTestId('f2-reduce-sri-cyc-1').click();
      await expect(panel.getByRole('alert')).toHaveCount(0);
      await expect(panel.getByTestId('f2-revise-reason-sri-cyc-1')).toBeVisible();
      await expect(row.getByTestId('received-version-sri-cyc-1').locator('button[data-lang="es"]')).toHaveAttribute('aria-pressed', 'true');
      await panel.getByTestId('f2-revise-amount-sri-cyc-1').fill('30');
      await expect(panel.getByTestId('f2-revise-net-value-sri-cyc-1')).toBeVisible();
      await expect(send).toBeEnabled();
      await shot(panel, `vuelta3-reabierto-${locale}-${width}`);
      await send.click();
      await expect(row.getByTestId('f2-waiting-sri-cyc-1')).toBeVisible();
    });

    for (const path of ['aprobar', 'panel'] as const) {
      test(`MESA-18 · ${width}px ${locale}: baja desde «Por pagar» por ${path}: aviso con folio y botón`, async ({ page }) => {
        mockOnly('solicitud `sr-3005` en «Por pagar» del servidor falso (`tcg.mock.mesaVersionPayable`)');
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(() => {
          window.localStorage.setItem('tcg.mock.mesaVersion', '1');
          window.localStorage.setItem('tcg.mock.mesaVersionPayable', '1');
        });
        await loginAs(page, 'admin');
        await page.goto(`/${locale}/admin/m5`);
        const payTab = page.getByRole('tab', { name: new RegExp(`^${t(locale, 'admin.m5.tabs.por_pagar')}`) });
        await payTab.click();
        const request = page.getByTestId('m5-request-sr-3005');
        const row = request.getByTestId('m5-item-sri-cyc-2');
        await row.getByTestId('received-version-sri-cyc-2').locator('button[data-lang="es"]').click();
        if (path === 'aprobar') {
          await row.getByTestId('f2-approve-sri-cyc-2').click();
        } else {
          await row.getByTestId('f2-reduce-sri-cyc-2').click();
          await row.getByTestId('f2-revise-amount-sri-cyc-2').fill('30');
          await row.getByTestId('f2-revise-send-sri-cyc-2').click();
        }
        const notice = page.getByTestId('m5-page-notice');
        await expect(notice.getByRole('status')).toContainText(
          t(locale, 'admin.m5.payableLowered').replace('{id}', 'sr-3005'),
        );
        await expect(request).toHaveCount(0);
        await expect(payTab).toHaveAttribute('aria-selected', 'true');
        await expect(notice).toBeInViewport();
        await expectFits(notice, width);
        if (SHOTS && path === 'aprobar') await page.screenshot({ path: `${SHOTS}/vuelta2-aviso-por-pagar-${locale}-${width}.png`, animations: 'disabled' });
        await notice.getByRole('button', { name: t(locale, 'admin.m5.receiveReview.goVerifying') }).click();
        await expect(page.getByTestId('m5-request-sr-3005')).toBeVisible();
      });
    }
  }
}
