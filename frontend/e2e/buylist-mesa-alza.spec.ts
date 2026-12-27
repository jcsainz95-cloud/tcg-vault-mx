import { test, expect, type Locator, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §MESA-ALZA criterios 12, 13, 14 y 19 a 390 y 1280 px, es y en. Solo mock: `tcg.mock.mesaAlza`
 * (`src/lib/api/buylist-mesa-alza-mock.ts`) prepara `sr-3005` y responde como dice el contrato. Montos inventados.
 */
const SHOTS = process.env.MESA_SHOTS;

async function openDesk(page: Page, locale: 'es' | 'en', flags: string[] = [], role: 'admin' | 'operator' = 'admin') {
  await page.addInitScript(
    (keys) => keys.forEach((k) => window.localStorage.setItem(k, '1')),
    ['tcg.mock.mesaAlza', ...flags],
  );
  await loginAs(page, role);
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

/** Para la captura, la barra fija no debe tapar lo que se enseña (no cambia lo que se prueba: solo corre con `MESA_SHOTS`). */
const shot = async (locator: Locator, name: string) => {
  if (!SHOTS) return;
  const style = await locator.page().addStyleTag({ content: '[class*="sticky"],[class*="fixed"]{position:static !important}' });
  await locator.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
  await style.evaluate((el) => (el as Element).remove());
};

/**
 * Cuántos de 9 puntos del elemento se pueden tocar (dentro de la pantalla y sin nada encima). `toBeVisible` no sirve: lo que
 * queda debajo de la barra fija sigue siendo «visible» para Playwright.
 */
const expectUncovered = (locator: Locator, timeout?: number) =>
  expect
    .poll(() =>
      locator.evaluate((el) => {
        const box = el.getBoundingClientRect();
        let hits = 0;
        for (const fx of [0.05, 0.5, 0.95])
          for (const fy of [0.08, 0.5, 0.92]) {
            const hit = document.elementFromPoint(box.left + box.width * fx, box.top + box.height * fy);
            if (hit && el.contains(hit)) hits += 1;
          }
        return hits;
      }),
      { timeout },
    )
    .toBe(9);

/** El peor caso: el botón que se va a tocar queda pegado al borde de arriba de la barra fija. */
async function pinToBar(button: Locator, bar: Locator) {
  // Se reintenta entero: el mercado y la foto llegan tarde y mueven la fila.
  await expect(async () => {
    const [b, edge] = [await button.boundingBox(), await bar.boundingBox()];
    // `scrollTo(0, …)`: a 390 px la mesa desborda a lo ancho (la tabla de «Colas del ciclo», anterior a §MESA-ALZA) y el
    // toque de Playwright a veces la deja corrida; con el botón medio fuera por la izquierda quedaban 6 de 9 puntos (MA-S4).
    await button.page().evaluate((d) => window.scrollTo(0, window.scrollY + d), b!.y + b!.height - edge!.y + 2);
    const after = [await button.boundingBox(), await bar.boundingBox()];
    expect(Math.abs(after[1]!.y - (after[0]!.y + after[0]!.height) - 2)).toBeLessThanOrEqual(2);
    // Dentro del reintento: la fila puede moverse entre pegar y mirar (MA-S4).
    await expectUncovered(button, 1_000);
  }).toPass();
}

/** El texto de una clave, con sus `{huecos}` como comodín: las cifras las comprueba cada prueba. */
const phrase = (locale: 'es' | 'en', key: string) =>
  new RegExp(
    t(locale, key)
      .split(/\{\w+\}/)
      .map((s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&'))
      .join('.+'),
  );

/** Con todo decidido la solicitud pasa a «Por pagar»: allí está su ficha. */
const toPayable = (page: Page, locale: 'es' | 'en') =>
  page.getByRole('tab', { name: new RegExp(`^${t(locale, 'admin.m5.tabs.por_pagar')}`) }).click();

/** Criterio 20: la casilla «Leí la cifra» del aviso y su renglón entero (casilla + frase). */
const readBox = (notice: Locator) => notice.getByRole('checkbox');
const readRow = (notice: Locator) => notice.locator('label');

const spanish = (row: Locator, id: string) => row.getByTestId(`received-version-${id}`).locator('button[data-lang="es"]').click();

for (const width of [390, 1280]) {
  for (const locale of ['es', 'en'] as const) {
    test(`ALZA-12 · ${width}px ${locale}: la cifra antes de pagar de más`, async ({ page }) => {
      mockOnly('versión más cara del servidor falso (`sr-3005`, `tcg.mock.mesaAlza`)');
      await page.setViewportSize({ width, height: 900 });
      const request = await openDesk(page, locale);
      const row = request.getByTestId('m5-item-sri-cyc-1');
      const approve = row.getByTestId('f2-approve-sri-cyc-1');
      const english = row.getByTestId('received-version-sri-cyc-1').locator('button[data-lang="en"]');
      await english.click();
      await expect(approve).toHaveText(t(locale, 'admin.m5.flow.f2.actions.approve'));
      await spanish(row, 'sri-cyc-1');
      await expect(approve).toHaveText(t(locale, 'admin.m5.flow.f2.actions.approveArrived'));
      await shot(row, `01-boton-lo-que-llego-${locale}-${width}`);
      const bar = request.getByTestId('payout-bar-sr-3005');
      const net = await bar.getByTestId('payout-net').textContent();
      const notice = row.getByTestId('price-rise-sri-cyc-1');

      // MA-Q2: con la carta pegada a la barra, que al primer toque crece, botón y aviso quedan enteros y tocables.
      for (const height of width === 390 ? [844] : [720, 900]) {
        await page.setViewportSize({ width, height });
        await pinToBar(approve, bar);
        await approve.click();
        await expect(bar.getByTestId('increase-payout')).toBeVisible();
        await expectUncovered(approve);
        await expectUncovered(notice.getByRole('alert'));
        await expectUncovered(readRow(notice));
        await english.click();
        await spanish(row, 'sri-cyc-1');
      }
      await page.setViewportSize({ width, height: 900 });

      await approve.click();
      await expect(notice.getByRole('alert')).toHaveText(phrase(locale, 'admin.m5.flow.f2.increase.notice'));
      await expect(notice).toContainText('1,600.00');
      await expect(approve).toHaveText(phrase(locale, 'admin.m5.flow.f2.increase.confirm'));
      await expect(notice).toBeFocused();
      await expect(approve).toBeDisabled();
      await expect(readBox(notice)).not.toBeChecked();
      // Criterio 20: el segundo toque de un doble toque cae en el botón apagado y no guarda.
      await approve.click({ force: true });
      await expect(row.getByTestId('f2-approved-sri-cyc-1')).toHaveCount(0);
      await expect(notice).toBeVisible();
      const line = bar.getByTestId('increase-payout');
      await expect(line).toContainText('1,501.00');
      await expect(bar.getByTestId('payout-net')).toHaveText(net!);
      await expectFits(notice, width);
      await expectFits(bar, width);
      await shot(row, `02-aviso-409-${locale}-${width}`);
      await shot(bar, `03-linea-bajo-la-barra-${locale}-${width}`);

      // Cambiar la elección borra aviso, cifra y línea.
      await english.click();
      await expect(notice).toHaveCount(0);
      await expect(line).toHaveCount(0);
      await spanish(row, 'sri-cyc-1');
      await approve.click();
      await expect(approve).toHaveText(phrase(locale, 'admin.m5.flow.f2.increase.confirm'));

      // Con teclado: el foco está en el aviso; Tab llega a la casilla, la barra la marca y Shift+Tab vuelve al botón.
      await expect(notice).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(readBox(notice)).toBeFocused();
      await page.keyboard.press('Space');
      await expect(approve).toBeEnabled();
      for (let i = 0; i < 6 && !(await approve.evaluate((el) => el === document.activeElement)); i += 1) {
        await page.keyboard.press('Shift+Tab');
      }
      await expect(approve).toBeFocused();
      await page.keyboard.press('Enter');
      await toPayable(page, locale);
      await expect(row.getByTestId('f2-approved-sri-cyc-1')).toContainText(t(locale, 'admin.m5.flow.f2.status.approvedArrived'));
      await expect(line).toHaveCount(0);
      await expect(bar.getByTestId('payout-net')).toContainText('1,501.00');
      await shot(row, `07-insignia-${locale}-${width}`);
    });

    test(`ALZA-13 · ${width}px ${locale}: sobre el tope del operador; el dueño lo termina`, async ({ page }) => {
      mockOnly('tope de operador del servidor falso (`tcg.mock.mesaAlza`)');
      await page.setViewportSize({ width, height: 900 });
      const request = await openDesk(page, locale, [], 'operator');
      const row = request.getByTestId('m5-item-sri-cyc-1');
      const approve = row.getByTestId('f2-approve-sri-cyc-1');
      await spanish(row, 'sri-cyc-1');
      await pinToBar(approve, request.getByTestId('payout-bar-sr-3005'));
      await approve.click();
      const notice = row.getByTestId('price-rise-sri-cyc-1');
      await expect(notice.getByRole('alert')).toHaveText(phrase(locale, 'admin.m5.flow.f2.increase.overCap'));
      await expectUncovered(notice.getByRole('alert'));
      await expect(notice).toBeFocused();
      await expect(notice).toContainText('1,500.00');
      await expect(notice.getByRole('button')).toHaveCount(0);
      await expect(approve).toBeDisabled();
      await expect(request.getByText(t(locale, 'admin.m5.persona.errors.OVER_OPERATOR_CAP'))).toHaveCount(0);
      await expectFits(notice, width);
      await shot(row, `04-aviso-403-${locale}-${width}`);

      await loginAs(page, 'admin');
      await page.reload();
      await page.getByRole('tab', { name: new RegExp(`^${t(locale, 'admin.m5.tabs.verificando')}`) }).click();
      await spanish(row, 'sri-cyc-1');
      await approve.click();
      await expect(approve).toHaveText(phrase(locale, 'admin.m5.flow.f2.increase.confirm'));
      await readBox(notice).check();
      await approve.click();
      await toPayable(page, locale);
      await expect(row.getByTestId('f2-approved-sri-cyc-1')).toContainText(t(locale, 'admin.m5.flow.f2.status.approvedArrived'));
    });

    test(`ALZA-14 · ${width}px ${locale}: «No llegó» que llega más cara`, async ({ page }) => {
      mockOnly('línea «No llegó» más cara del servidor falso (`tcg.mock.mesaAlza`)');
      await page.setViewportSize({ width, height: 900 });
      const request = await openDesk(page, locale);
      const row = request.getByTestId('m5-item-sri-cyc-2');
      const approve = row.getByTestId('f2-approve-sri-cyc-2');
      await spanish(row, 'sri-cyc-2');
      await expect(approve).toHaveText(t(locale, 'admin.m5.flow.f2.actions.approveArrived'));
      // La última carta antes de la barra.
      await pinToBar(approve, request.getByTestId('payout-bar-sr-3005'));
      await approve.click();
      const notice = row.getByTestId('price-rise-sri-cyc-2');
      await expect(notice).toContainText('300.00');
      await expectUncovered(approve);
      await expectUncovered(notice.getByRole('alert'));
      await expect(approve).toHaveText(phrase(locale, 'admin.m5.flow.f2.increase.confirm'));
      await expect(request.getByTestId('increase-payout')).toBeVisible();
      await expectFits(notice, width);
      await expectUncovered(readRow(notice));
      await shot(row, `05-no-llego-mas-cara-${locale}-${width}`);
      await readBox(notice).check();
      await approve.click();
      await expect(row.getByTestId('f2-approved-sri-cyc-2')).toContainText(t(locale, 'admin.m5.flow.f2.status.approvedArrived'));
    });

    test(`ALZA-19 · ${width}px ${locale}: la baja cambió mientras se miraba`, async ({ page }) => {
      mockOnly('«otra pestaña» del servidor falso (`tcg.mock.mesaAlzaOtraPestana`)');
      await page.setViewportSize({ width, height: 900 });
      const request = await openDesk(page, locale, ['tcg.mock.mesaAlzaBaja']);
      const row = request.getByTestId('m5-item-sri-cyc-1');
      const waiting = row.getByTestId('f2-waiting-sri-cyc-1');
      const approve = row.getByTestId('f2-approve-sri-cyc-1');
      await expect(waiting).toContainText('600.00');
      await row.getByTestId('received-version-sri-cyc-1').locator('button[data-lang="en"]').click();
      await expect(approve).toHaveText(t(locale, 'admin.m5.flow.f2.actions.approveCancels'));
      await page.evaluate(() => window.localStorage.setItem('tcg.mock.mesaAlzaOtraPestana', '1'));
      await pinToBar(approve, request.getByTestId('payout-bar-sr-3005'));
      await approve.click();
      const changed = row.getByTestId('card-changed-sri-cyc-1');
      await expect(changed.getByRole('alert')).toHaveText(t(locale, 'admin.m5.flow.f2.revise.errors.cardChanged'));
      await expect(waiting).toContainText('550.00');
      await expect(changed).toBeFocused();
      await expectUncovered(changed.getByRole('alert'));
      await expectFits(changed, width);
      await shot(row, `06-carta-cambio-${locale}-${width}`);
      await approve.click();
      await toPayable(page, locale);
      await expect(row.getByTestId('f2-approved-sri-cyc-1')).toBeVisible();
      await expect(changed).toHaveCount(0);
    });
  }
}
