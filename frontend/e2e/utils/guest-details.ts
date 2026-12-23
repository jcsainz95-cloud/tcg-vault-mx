import { expect, type Page } from '@playwright/test';
import { t, type Locale } from './i18n';

/** §CONTACTO: datos ficticios del formulario de invitado (domicilio y recoger en persona). */
export const GUEST_DETAILS = { first: 'Persona', last: 'Ficticia', postalCode: '03100', line1: 'Calle Inventada 10', phone: '5512345670' };

export async function fillGuestDetails(page: Page, locale: Locale) {
  await page.locator('#guest-recipientFirstName').fill(GUEST_DETAILS.first);
  await page.locator('#guest-recipientLastName').fill(GUEST_DETAILS.last);
  await page.locator('#guest-postalCode').fill(GUEST_DETAILS.postalCode);
  const colonia = page.getByLabel(t(locale, 'addresses.neighborhood'), { exact: true });
  await expect(colonia.locator('option').nth(1)).toBeAttached();
  await colonia.selectOption({ index: 1 });
  await page.locator('#guest-line1').fill(GUEST_DETAILS.line1);
  await page.locator('#guest-phone').fill(GUEST_DETAILS.phone);
}
