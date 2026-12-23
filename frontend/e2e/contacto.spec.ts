import { test, expect, type Page } from '@playwright/test';
import { t, type Locale } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';
import { fillGuestDetails, GUEST_DETAILS } from './utils/guest-details';

/**
 * §CONTACTO lote 1 (docs/API_CONTRACT_CONTACTO.md §3; CT-5, CT-7, CT-8) con el servidor falso, a 390 y 1280 px, ES y EN.
 * Capturas solo con `CONTACTO_SHOTS=<carpeta>`.
 */
test.beforeEach(() => mockOnly('pedidos para recoger del servidor falso'));

const VIEWPORTS = [
  { name: '390', size: { width: 390, height: 844 } },
  { name: '1280', size: { width: 1280, height: 800 } },
] as const;

async function noOverflow(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
}

async function snap(page: Page, name: string) {
  const dir = process.env.CONTACTO_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

async function toPickup(page: Page, locale: Locale) {
  await page.goto(`/${locale}/catalog`);
  await page.getByRole('button', { name: t(locale, 'catalog.addToCart') }).first().click();
  await page.goto(`/${locale}/checkout`);
  await page.getByTestId('destination-pickup').click();
}

for (const locale of ['es', 'en'] as const) {
  for (const vp of VIEWPORTS) {
    test.describe(`checkout de invitado · recoger en persona · ${locale} · ${vp.name}`, () => {
      test.use({ viewport: vp.size });

      test('mismo formulario, no se borra al cambiar de entrega, el aviso lleva al campo que falta y se paga', async ({ page }) => {
        await toPickup(page, locale);
        await expect(page.locator('#guest-shipping-group')).toHaveText(t(locale, 'checkout.pickupLak.detailsTitle'));
        await expect(page.getByTestId('pickup-details')).toContainText(t(locale, 'checkout.pickupLak.hint'));
        await page.locator('#guest-email').fill('recoge@example.com');
        await page.locator('#guest-email-confirm').check();
        await page.locator('#guest-terms').check();
        const pay = page.getByRole('button', { name: locale === 'es' ? /^Pagar/ : /^Pay/ }).last();
        await pay.click();
        const reason = page.getByRole('button', { name: t(locale, 'checkout.pickupLak.formIncomplete') });
        await expect(reason).toBeAttached();
        await reason.click();
        await expect(page.locator('#guest-recipientFirstName')).toBeFocused();

        await fillGuestDetails(page, locale);
        await page.getByRole('button', { name: new RegExp(t(locale, 'checkout.destination.ship')) }).click();
        await page.getByTestId('destination-pickup').click();
        await expect(page.locator('#guest-recipientFirstName')).toHaveValue(GUEST_DETAILS.first);
        await expect(page.locator('#guest-phone')).toHaveValue(GUEST_DETAILS.phone);
        await page.locator('#guest-terms').focus();
        await noOverflow(page);
        await expect(pay).toBeEnabled();
        await snap(page, `checkout-${locale}-${vp.name}`);
        await pay.click();
        await expect(page.getByRole('dialog')).toBeVisible();
      });
    });

    test.describe(`rechazo del servidor al pagar · ${locale} · ${vp.name}`, () => {
      test.use({ viewport: vp.size });

      test('el aviso queda a la vista y con foco, dice que no se cobró y lleva a la casilla', async ({ page }) => {
        await page.addInitScript(() => window.localStorage.setItem('tcg.mock.guestReject', 'PHONE_INVALID'));
        await toPickup(page, locale);
        await page.locator('#guest-email').fill('recoge@example.com');
        await page.locator('#guest-email-confirm').check();
        await fillGuestDetails(page, locale);
        await page.locator('#guest-terms').check();
        await page.getByRole('button', { name: locale === 'es' ? /^Pagar/ : /^Pay/ }).last().click();
        const box = page.getByTestId('pay-rejection');
        await expect(box).toBeFocused();
        await expect(box).toBeInViewport({ ratio: 1 });
        await expect(box).toContainText(t(locale, 'checkout.guest.rejected'));
        // La barra fija de PAGAR (teléfono) no lo tapa.
        const bar = page.getByTestId('checkout-pay-bar');
        if (await bar.count()) {
          const [b, p] = [await box.boundingBox(), await bar.boundingBox()];
          expect(b!.y + b!.height).toBeLessThanOrEqual(p!.y);
        }
        await noOverflow(page);
        if (process.env.CONTACTO_SHOTS) await page.screenshot({ path: `${process.env.CONTACTO_SHOTS}/rejected-${locale}-${vp.name}.png` });
        await box.getByRole('button').first().click();
        await expect(page.locator('#guest-phone')).toBeFocused();
      });
    });

    test.describe(`back-office · recoger en guía · ${locale} · ${vp.name}`, () => {
      test.use({ viewport: vp.size });

      test('CT-11: guía a mano se entrega; con Skydropx primero se anula', async ({ page }) => {
        await loginAs(page, 'admin');
        await page.addInitScript(() => window.localStorage.setItem('tcg.mock.guestPickup', '1'));
        await page.goto(`/${locale}/admin/m4?tab=envios`);
        const manual = page.getByTestId('shipment-row-shp-pickup-guia-1');
        const sky = page.getByTestId('shipment-row-shp-pickup-guia-2');
        const deliver = t(locale, 'admin.m4.statusActions.inPerson.button');
        await expect(manual.getByTestId('pickup-guia-note-shp-pickup-guia-1')).toHaveText(t(locale, 'admin.m4.pickupContact.guiaManual'));
        await expect(sky.getByTestId('pickup-guia-note-shp-pickup-guia-2')).toHaveText(t(locale, 'admin.m4.pickupContact.guiaSkydropx'));
        await expect(sky.getByRole('button', { name: deliver })).toHaveCount(0);
        await noOverflow(page);
        await snap(page, `guia-${locale}-${vp.name}`);

        await manual.getByRole('button', { name: deliver }).click();
        await page.getByRole('dialog').getByRole('button', { name: t(locale, 'admin.m4.statusActions.inPerson.confirm') }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(manual.getByRole('button', { name: deliver })).toHaveCount(0);

        await sky.getByRole('button', { name: t(locale, 'admin.m4.label.cancel.pickupCta') }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toContainText(t(locale, 'admin.m4.label.cancel.pickupBody'));
        await expect(dialog).not.toContainText(locale === 'es' ? /comprar otra|compras otra|guía nueva/ : /buy another|new label/);
        await dialog.getByRole('textbox').fill('El cliente recoge en persona');
        await dialog.getByRole('button').last().click();
        await expect(sky.getByRole('button', { name: deliver })).toBeVisible();
        // Al quitarse la guía el bloque desaparece (y con él su mensaje final): queda la fila lista para entregar.
        await expect(sky.getByTestId('sdx-label-block-shp-pickup-guia-2')).toHaveCount(0);
        await expect(sky.getByTestId('pickup-guia-note-shp-pickup-guia-2')).toHaveCount(0);
        await expect(page.getByText(t(locale, 'admin.m4.label.cancel.pickupDone'))).toHaveCount(0);
        await snap(page, `anulada-${locale}-${vp.name}`);
      });
    });

    test.describe(`back-office · tarjeta para recoger · ${locale} · ${vp.name}`, () => {
      test.use({ viewport: vp.size });

      test('CT-5 y CT-7: con datos, nombre y WhatsApp; sin datos, el texto con correo; sin guía ni dirección', async ({ page }) => {
        await loginAs(page, 'admin');
        await page.addInitScript(() => window.localStorage.setItem('tcg.mock.guestPickup', '1'));
        await page.goto(`/${locale}/admin/m4`);
        const withData = page.getByTestId('prep-order-shp-pickup-1');
        await expect(withData.getByTestId('prep-pickup-shp-pickup-1')).toContainText(t(locale, 'admin.m4.pickupContact.here'));
        await expect(withData.getByTestId('prep-whatsapp-shp-pickup-1')).toHaveAttribute('href', /wa\.me\/525512345670/);
        const old = page.getByTestId('prep-order-shp-pickup-2');
        await expect(old.getByTestId('prep-pickup-nodata-shp-pickup-2')).toContainText(t(locale, 'admin.m4.pickupContact.noData'));
        await expect(old.getByRole('link', { name: 'recoge@example.com' })).toHaveAttribute('href', /^mailto:recoge@example\.com\?subject=.*TCG-000902/);
        for (const card of [withData, old]) {
          await expect(card.getByRole('button', { name: t(locale, 'admin.m4.prep.ship.guide.cta') })).toHaveCount(0);
          await expect(card).not.toContainText(t(locale, 'admin.m4.prep.addressToggle'));
          await expect(card).toContainText(t(locale, 'admin.m4.pickupContact.stepPack'));
          await expect(card).not.toContainText(t(locale, 'admin.m4.prep.nameMissing.tag'));
          await expect(card.getByRole('button', { name: t(locale, 'admin.m4.statusActions.inPerson.button') })).toBeEnabled();
        }
        await noOverflow(page);
        await withData.scrollIntoViewIfNeeded();
        if (process.env.CONTACTO_SHOTS) {
          await withData.screenshot({ path: `${process.env.CONTACTO_SHOTS}/card-${locale}-${vp.name}.png` });
          await old.screenshot({ path: `${process.env.CONTACTO_SHOTS}/card-old-${locale}-${vp.name}.png` });
        }
      });
    });
  }
}
