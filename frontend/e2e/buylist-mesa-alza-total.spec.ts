import { test, expect, type Locator, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §MESA-ALZA-TOTAL criterios 13 y 14 a 390 y 1280 px, es y en. Solo mock (`src/lib/api/buylist-mesa-alza-mock.ts`): el
 * simulado anota cada envío en `window.__mesaAlzaSends` y cada INE «pedida» en `window.__mesaAlzaIneRequests`. Contesta los
 * errores sin demora, el peor caso para un segundo toque. Montos inventados.
 */
const SHOTS = process.env.MESA_SHOTS;
type Loc = 'es' | 'en';
/** El principio del rótulo de la pestaña (detrás lleva su contador). */
const VERIFYING_TAB: Record<Loc, RegExp> = { es: /^Verificando/, en: /^Verifying/ };

async function setFlags(page: Page, flags: Record<string, string>) {
  await page.addInitScript((entries) => entries.forEach(([k, v]) => window.localStorage.setItem(k!, v!)), Object.entries(flags));
}

async function toDesk(page: Page, locale: Loc) {
  await page.goto(`/${locale}/admin/m5`);
  await page.getByRole('tab', { name: VERIFYING_TAB[locale] }).click();
  const request = page.getByTestId('m5-request-sr-3005');
  const row = request.getByTestId('m5-item-sri-cyc-1');
  await row.getByTestId('received-version-sri-cyc-1').locator('button[data-lang="es"]').click();
  return row;
}

async function openDesk(page: Page, locale: Loc, flags: string[], role: 'admin' | 'operator' = 'admin') {
  await setFlags(page, Object.fromEntries(['tcg.mock.mesaAlza', ...flags].map((k) => [k, '1'])));
  await loginAs(page, role);
  return toDesk(page, locale);
}

const approveOf = (row: Locator) => row.getByTestId('f2-approve-sri-cyc-1');
const noticeOf = (row: Locator) => row.getByTestId('price-rise-sri-cyc-1');
const sends = (page: Page) => page.evaluate(() => (window as unknown as { __mesaAlzaSends?: Record<string, unknown>[] }).__mesaAlzaSends ?? []);
const requested = (page: Page) => page.evaluate(() => (window as unknown as { __mesaAlzaIneRequests?: string[] }).__mesaAlzaIneRequests ?? []);

/** Los trozos fijos de la plantilla, en orden, con al menos un carácter en cada `{hueco}`. */
function follows(text: string, template: string): boolean {
  let from = 0;
  for (const [i, part] of template.split(/\{\w+\}/).entries()) {
    const at = from <= text.length ? text.indexOf(part, from) : -1;
    if (at < 0) return false;
    from = at + part.length + 1;
  }
  return true;
}

/** El elemento dice el texto de esa clave del aviso (reintenta; al fallar enseña lo que sí decía). */
async function expectPhrase(locator: Locator, locale: Loc, key: string) {
  const template = t(locale, `admin.m5.flow.f2.increase.${key}`);
  await expect
    .poll(async () => {
      const text = (await locator.textContent()) ?? '';
      return follows(text, template) ? 'ok' : text;
    })
    .toBe('ok');
}

const shot = async (locator: Locator, name: string) => {
  if (!SHOTS) return;
  const style = await locator.page().addStyleTag({ content: '[class*="sticky"],[class*="fixed"]{position:static !important}' });
  await locator.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
  await style.evaluate((el) => (el as Element).remove());
};

async function expectFits(locator: Locator, width: number) {
  const box = await locator.evaluate((el) => ({ own: el.getBoundingClientRect().width, extra: el.scrollWidth - el.clientWidth }));
  expect(box.own).toBeLessThanOrEqual(width);
  expect(box.extra).toBeLessThanOrEqual(0);
}

const GESTURES = ['tap-120', 'tap-300', 'enter-120', 'enter-2000', 'enter-held'] as const;

/**
 * Un gesto repetido sobre el MISMO sitio: el dedo cae donde estaba el botón, no donde haya quedado. Las pausas de dentro SON el
 * gesto (el ritmo del segundo toque y de la tecla sostenida). No espera al final: quien llama comprueba primero lo que la
 * pantalla debe enseñar (reintenta solo) y después cuenta los envíos.
 */
async function repeat(page: Page, button: Locator, gesture: (typeof GESTURES)[number]) {
  await expect(button).toBeEnabled();
  if (gesture === 'tap-120' || gesture === 'tap-300') {
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.click(x, y);
    await page.waitForTimeout(gesture === 'tap-120' ? 120 : 300);
    await page.mouse.click(x, y);
  } else {
    await button.focus();
    if (gesture === 'enter-held') {
      for (let i = 0; i < 12; i += 1) {
        await page.keyboard.down('Enter');
        await page.waitForTimeout(50);
      }
      await page.keyboard.up('Enter');
    } else {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(gesture === 'enter-120' ? 120 : 2000);
      await page.keyboard.press('Enter');
    }
  }
}

/** Con el foco en el aviso: Tab a la casilla, espacio, y de vuelta al botón con Shift+Tab. */
async function checkByKeyboard(page: Page, row: Locator) {
  // La pantalla enfoca el aviso al llegar la respuesta: se espera ESE foco (enfocar aquí competiría con él).
  await expect(noticeOf(row)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(noticeOf(row).getByRole('checkbox')).toBeFocused();
  await page.keyboard.press('Space');
  const button = approveOf(row);
  await expect(button).toBeEnabled();
  for (let i = 0; i < 8 && !(await button.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('Shift+Tab');
  await expect(button).toBeFocused();
}

async function adjust(page: Page, row: Locator, locale: Loc, pesos = '1500') {
  await row.getByRole('button', { name: t(locale, 'admin.m5.adjust'), exact: true }).click();
  await page.getByLabel(t(locale, 'admin.m5.adjustPriceLabel')).fill(pesos);
  return page.getByRole('button', { name: t(locale, 'admin.m5.adjustConfirm'), exact: true });
}

/** El aviso de INE sin confirmar: su texto, su botón apagado y sin marcar, y nada pedido ni guardado. */
async function expectIneAsk(page: Page, row: Locator, locale: Loc, width: number) {
  const notice = noticeOf(row);
  await expectPhrase(notice.getByRole('alert'), locale, 'noticeIne');
  await expect(notice).toContainText(/900\.00/);
  await expectPhrase(approveOf(row), locale, 'confirmIne');
  await expect(approveOf(row)).toBeDisabled();
  await expect(notice.getByRole('checkbox')).not.toBeChecked();
  await expectPhrase(notice.locator('label'), locale, 'readCheckIne');
  await expect(notice.getByText(t(locale, 'admin.m5.flow.f2.increase.ineRequested'))).toHaveCount(0);
  await expect(row.getByTestId('f2-approved-sri-cyc-1')).toHaveCount(0);
  expect(await requested(page)).toEqual([]);
  await expectFits(notice, width);
}

async function expectIneRequested(page: Page, row: Locator, locale: Loc) {
  await expect(noticeOf(row).getByRole('alert')).toHaveText(t(locale, 'admin.m5.flow.f2.increase.ineRequested'));
  await expect(noticeOf(row).getByRole('checkbox')).toHaveCount(0);
  await expect(approveOf(row)).toBeDisabled();
  expect(await requested(page)).toEqual(['sri-cyc-1']);
}

for (const width of [390, 1280]) {
  for (const locale of ['es', 'en'] as const) {
    test(`TOTAL-13a · ${width}px ${locale}: sin INE tras «Aprobar», un envío por gesto`, async ({ page }) => {
      test.setTimeout(150_000);
      mockOnly('INE que falta en el servidor falso (`tcg.mock.mesaAlzaSinIne`)');
      await page.setViewportSize({ width, height: 900 });
      let row = await openDesk(page, locale, ['tcg.mock.mesaAlzaSinIne']);
      for (const gesture of GESTURES) {
        await test.step(gesture, async () => {
          row = await toDesk(page, locale);
          await repeat(page, approveOf(row), gesture);
          await expectIneAsk(page, row, locale, width);
          expect((await sends(page)).length).toBe(1);
        });
      }
      await shot(row, `ine-sin-marcar-${locale}-${width}`);
      for (const gesture of GESTURES) {
        await test.step(`marcada + ${gesture}`, async () => {
          row = await toDesk(page, locale);
          await approveOf(row).click();
          await noticeOf(row).getByRole('checkbox').check();
          if (gesture === 'tap-120') await shot(row, `ine-marcada-${locale}-${width}`);
          await repeat(page, approveOf(row), gesture);
          await expectIneRequested(page, row, locale);
          const log = await sends(page);
          expect(log.length).toBe(2);
          expect(log[1]).toEqual({ ...log[0], expectedApprovedCents: 160_000 });
          expect(log[1]!.decision).toBe('approve');
        });
      }
      await test.step('solo teclado', async () => {
        row = await toDesk(page, locale);
        await approveOf(row).focus();
        await page.keyboard.press('Enter');
        await checkByKeyboard(page, row);
        await page.keyboard.press('Enter');
        await expectIneRequested(page, row, locale);
        expect((await sends(page)).length).toBe(2);
      });
    });

    test(`TOTAL-13b · ${width}px ${locale}: sin INE tras «Ajustar», reenvía el ajuste`, async ({ page }) => {
      test.setTimeout(150_000);
      mockOnly('solicitud sin oferta y sin INE en el servidor falso (`tcg.mock.mesaAlzaAjuste`)');
      await page.setViewportSize({ width, height: 900 });
      let row = await openDesk(page, locale, ['tcg.mock.mesaAlzaSinIne', 'tcg.mock.mesaAlzaAjuste']);
      for (const gesture of GESTURES) {
        await test.step(gesture, async () => {
          row = await toDesk(page, locale);
          await repeat(page, await adjust(page, row, locale), gesture);
          await expectIneAsk(page, row, locale, width);
          expect((await sends(page)).length).toBe(1);
        });
      }
      for (const gesture of GESTURES) {
        await test.step(`marcada + ${gesture}`, async () => {
          row = await toDesk(page, locale);
          await (await adjust(page, row, locale)).click();
          await noticeOf(row).getByRole('checkbox').check();
          await repeat(page, approveOf(row), gesture);
          await expectIneRequested(page, row, locale);
          const log = await sends(page);
          expect(log.length).toBe(2);
          expect(log[1]).toEqual({ ...log[0], expectedApprovedCents: 150_000 });
          expect(log[1]).toMatchObject({ decision: 'adjust', approvedPriceCents: 150_000 });
          await expect(row.getByTestId('f2-approved-sri-cyc-1')).toHaveCount(0);
        });
      }
      await test.step('solo teclado', async () => {
        row = await toDesk(page, locale);
        await (await adjust(page, row, locale)).press('Enter');
        await expect(noticeOf(row)).toBeFocused();
        await checkByKeyboard(page, row);
        await page.keyboard.press('Enter');
        await expectIneRequested(page, row, locale);
        expect((await sends(page)).map((s) => s.decision)).toEqual(['adjust', 'adjust']);
      });
    });

    test(`TOTAL-13c · ${width}px ${locale}: sobre el máximo por solicitud, el dueño lo autoriza`, async ({ page }) => {
      test.setTimeout(150_000);
      mockOnly('máximo por solicitud del servidor falso (`tcg.mock.mesaAlzaTope`)');
      await page.setViewportSize({ width, height: 900 });
      let row = await openDesk(page, locale, ['tcg.mock.mesaAlzaTope']);
      for (const gesture of GESTURES) {
        await test.step(gesture, async () => {
          row = await toDesk(page, locale);
          await repeat(page, approveOf(row), gesture);
          await expectPhrase(noticeOf(row).getByRole('alert'), locale, 'overRequest');
          await expectPhrase(noticeOf(row).locator('label'), locale, 'readCheckCap');
          await expectPhrase(approveOf(row), locale, 'confirm');
          await expect(approveOf(row)).toBeDisabled();
          await expect(noticeOf(row).getByRole('checkbox')).not.toBeChecked();
          await expect(row.getByTestId('f2-approved-sri-cyc-1')).toHaveCount(0);
          expect((await sends(page)).length).toBe(1);
        });
      }
      await expectFits(noticeOf(row), width);
      await shot(row, `maximo-${locale}-${width}`);
      for (const gesture of GESTURES) {
        await test.step(`marcada + ${gesture}`, async () => {
          row = await toDesk(page, locale);
          await approveOf(row).click();
          await noticeOf(row).getByRole('checkbox').check();
          if (gesture === 'tap-120') await shot(row, `maximo-marcada-${locale}-${width}`);
          await repeat(page, approveOf(row), gesture);
          // Aprobada la carta, la solicitud queda lista para pagar y la pantalla lo anuncia: con eso ya hay respuesta.
          await expect(page.getByText(t(locale, 'admin.m5.readyToPay.notice').replace('{id}', 'sr-3005'))).toBeVisible();
          const log = await sends(page);
          expect(log.length).toBe(2);
          expect(log[1]).toMatchObject({ decision: 'approve', expectedApprovedCents: 160_000 });
          expect(typeof log[1]!.expectedRequestGrossCents).toBe('number');
        });
      }
    });

    test(`TOTAL-13d · ${width}px ${locale}: INE rechazada, y el operador sobre el máximo`, async ({ page }) => {
      mockOnly('INE rechazada y tope por solicitud del servidor falso');
      await page.setViewportSize({ width, height: 900 });
      let row = await openDesk(page, locale, ['tcg.mock.mesaAlzaIneRechazada']);
      await approveOf(row).click();
      await expectPhrase(noticeOf(row).getByRole('alert'), locale, 'ineRejected');
      await expect(noticeOf(row).getByRole('checkbox')).toHaveCount(0);
      await expect(noticeOf(row).getByRole('button')).toHaveCount(0);
      await expect(approveOf(row)).toBeDisabled();
      expect(await requested(page)).toEqual([]);
      await expectFits(noticeOf(row), width);
      await shot(row, `ine-rechazada-${locale}-${width}`);

      await page.evaluate(() => window.localStorage.removeItem('tcg.mock.mesaAlzaIneRechazada'));
      await page.context().clearCookies();
      const other = await page.context().newPage();
      await other.setViewportSize({ width, height: 900 });
      await other.addInitScript(() => window.localStorage.removeItem('tcg.mock.mesaAlzaIneRechazada'));
      row = await openDesk(other, locale, ['tcg.mock.mesaAlzaTope'], 'operator');
      await approveOf(row).click();
      await expectPhrase(noticeOf(row).getByRole('alert'), locale, 'overRequestCap');
      await expect(noticeOf(row).getByRole('checkbox')).toHaveCount(0);
      await expect(noticeOf(row).getByRole('button')).toHaveCount(0);
      await expect(approveOf(row)).toBeDisabled();
      await expectFits(noticeOf(row), width);
      await shot(row, `operador-${locale}-${width}`);
    });

    test(`TOTAL-13e · ${width}px ${locale}: tope tras el ajuste reenviado desde la fila, «Aprobar» apagado`, async ({ page }) => {
      test.setTimeout(150_000);
      mockOnly('INE que llega entre dos toques y topes del operador en el servidor falso');
      await page.setViewportSize({ width, height: 900 });
      let row = await openDesk(page, locale, ['tcg.mock.mesaAlzaSinIne', 'tcg.mock.mesaAlzaAjuste'], 'operator');
      // Con $1,600 el total pasa además el tope del operador del simulado; con $1,500 solo el máximo por solicitud.
      for (const [name, key, pesos] of [['operador', 'overCap', '1600'], ['solicitud', 'overRequestCap', '1500']] as const) {
        for (const gesture of ['tap-120', 'enter-2000'] as const) {
          await test.step(`${name} + ${gesture}`, async () => {
            row = await toDesk(page, locale);
            await (await adjust(page, row, locale, pesos)).click();
            await expectPhrase(noticeOf(row).getByRole('alert'), locale, 'noticeIne');
            // Entre el aviso y la confirmación el vendedor sube su INE: ahora frena un tope.
            await page.evaluate((requestCap) => {
              window.localStorage.removeItem('tcg.mock.mesaAlzaSinIne');
              if (requestCap) window.localStorage.setItem('tcg.mock.mesaAlzaTope', '1');
            }, name === 'solicitud');
            await noticeOf(row).getByRole('checkbox').check();
            await repeat(page, approveOf(row), gesture);
            await expectPhrase(noticeOf(row).getByRole('alert'), locale, key);
            await expect(noticeOf(row).getByRole('checkbox')).toHaveCount(0);
            await expect(approveOf(row)).toBeDisabled();
            await approveOf(row).click({ force: true });
            await expect(row.getByTestId('f2-approved-sri-cyc-1')).toHaveCount(0);
            const log = await sends(page);
            expect(log.map((s) => s.decision)).toEqual(['adjust', 'adjust']);
            expect(log[1]).toEqual({ ...log[0], expectedApprovedCents: Number(pesos) * 100 });
          });
        }
        await expectFits(noticeOf(row), width);
        await shot(row, `tope-tras-ajuste-${name}-${locale}-${width}`);
      }
    });

    test(`TOTAL-14 · ${width}px ${locale}: la cuenta verificada sin archivo dice «Sin INE» y deja subirla`, async ({ page }) => {
      mockOnly('cuenta sin archivo de INE en el servidor falso (`tcg.mock.kycSinArchivo`)');
      await page.setViewportSize({ width, height: 900 });
      await setFlags(page, { 'tcg.mock.kycSinArchivo': 'verified' });
      await loginAs(page, 'customer');
      await page.goto(`/${locale}/account#kyc`);
      const section = page.locator('#kyc');
      await expect(section.getByText(t(locale, 'account.kyc.ineMissing'))).toBeVisible();
      await expect(section.getByText(t(locale, 'account.kyc.noFileBody'))).toBeVisible();
      await expect(section.getByText(t(locale, 'account.kyc.noneBody'))).toHaveCount(0);
      await expect(section.getByText(t(locale, 'account.kyc.ineFront'))).toBeVisible();
      await expect(section.getByText(t(locale, 'account.kyc.ineVerified'))).toHaveCount(0);
      await expect(section.getByText(t(locale, 'account.kyc.verified.body'))).toHaveCount(0);
      await expectFits(section, width);
      await shot(section, `cuenta-sin-archivo-${locale}-${width}`);
    });
  }
}
