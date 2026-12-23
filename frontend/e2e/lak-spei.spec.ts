import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { mockOnly } from './utils/auth';
import { fillGuestDetails } from './utils/guest-details';

/**
 * §LAK / §SPEI (docs/API_CONTRACT_LAK_SPEI.md; LAK-1/2/3/7, SPEI-1/17/21) a 390 px, con el servidor falso. El interruptor de SPEI se
 * simula con `localStorage['mock-spei']='off'`. Capturas `docs/mockups/lak-spei-*.png` solo con `LAK_SHOTS=1`.
 */
test.use({ viewport: { width: 390, height: 844 } });
test.beforeEach(() => mockOnly('el servidor falso responde la sesión pública con Lak y SPEI'));

async function snap(page: Page, name: string) {
  if (!process.env.LAK_SHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `../docs/mockups/lak-spei-${name}-390.png`, fullPage: true });
}

async function noOverflow(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
}

async function toCheckout(page: Page) {
  await page.goto('/es/catalog');
  await page.getByRole('button', { name: t('es', 'catalog.addToCart') }).first().click();
  await page.goto('/es/checkout');
  await page.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true }).fill('invitado@dominio.com');
  await page.getByRole('checkbox', { name: /Confirmo que/ }).check();
}

test.describe('§LAK · recoger en Lak (con cita)', () => {
  test('checkout de invitado: «Tus datos», desglose «Recoger en persona · gratis» y sin desborde', async ({ page }) => {
    await toCheckout(page);
    await page.getByTestId('destination-pickup').click();
    await expect(page.getByTestId('destination-pickup')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('pickup-details')).toContainText('Pico de Verapaz 435');
    // §CONTACTO: quien recoge llena el mismo formulario que a domicilio.
    await expect(page.locator('#guest-shipping-group')).toHaveText(t('es', 'checkout.pickupLak.detailsTitle'));
    await fillGuestDetails(page, 'es');
    await page.getByRole('checkbox', { name: /Acepto los términos/ }).check();
    // A 390 px el desglose vive tras la barra de pago: la línea de la barra dice «Recoger en persona · gratis».
    await expect(page.getByText(t('es', 'checkout.pickupLak.bar'))).toBeVisible();
    await noOverflow(page);
    await snap(page, 'checkout-lak');
  });

  test('con el interruptor apagado en el servidor, la opción no existe', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('mock-spei', 'off'));
    await toCheckout(page);
    await expect(page.getByTestId('destination-pickup')).toBeVisible();
    await expect(page.getByTestId('payment-method-spei')).toHaveCount(0);
  });
});

test.describe('§SPEI · transferencia', () => {
  test('SPEI + Lak: pantalla con CLABE, banco, referencia, monto y vigencia; la cita espera al pago; sin desborde', async ({ page }) => {
    await toCheckout(page);
    await page.getByTestId('destination-pickup').click();
    await page.getByTestId('payment-method-spei').click();
    await fillGuestDetails(page, 'es');
    await page.getByRole('checkbox', { name: /Acepto los términos/ }).check();
    await page.getByRole('button', { name: t('es', 'checkout.paymentMethod.speiPay') }).last().click();
    const screen = page.getByTestId('spei-screen');
    await expect(screen).toBeVisible();
    await expect(screen.getByTestId('spei-clabe')).toHaveText(/^\d{18}$/);
    await expect(screen.getByTestId('spei-reference')).toBeVisible();
    await expect(screen.getByTestId('spei-amount')).toContainText('$');
    await expect(screen.getByTestId('spei-expires')).toBeVisible();
    await expect(screen.getByTestId('spei-status')).toHaveText(t('es', 'checkout.spei.statusWaiting'));
    await expect(screen.getByTestId('lak-whatsapp')).toHaveCount(0);
    await noOverflow(page);
    await snap(page, 'spei');
  });
});

/**
 * SPEI-PANTALLA SP-17/18/19 — invitado: al salir las instrucciones, título y número enteros bajo el encabezado, foco en el
 * título y el primer Tab en «Copiar» el número; no queda token ni carrito. A 390×844 y 1366, ES/EN, con clic y con Enter.
 */
test.describe('§SPEI · pantalla del invitado', () => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1366, height: 768 },
  ]) {
    for (const locale of ['es', 'en'] as const) {
      for (const how of ['clic', 'Enter'] as const) {
        test(`${viewport.width}px · ${locale} · ${how}`, async ({ page }) => {
          await page.setViewportSize(viewport);
          await page.goto(`/${locale}/catalog`);
          await page.getByRole('button', { name: t(locale, 'catalog.addToCart') }).first().click();
          await page.goto(`/${locale}/checkout`);
          await page.getByLabel(t(locale, 'checkout.guest.email.label'), { exact: true }).fill('invitado@dominio.com');
          await page.getByRole('checkbox', { name: locale === 'es' ? /Confirmo que/ : /I confirm/ }).check();
          await fillGuestDetails(page, locale);
          await page.getByRole('checkbox', { name: locale === 'es' ? /Acepto los términos/ : /I accept the/i }).check();
          await page.getByTestId('payment-method-spei').click();
          const pay = page.getByRole('button', { name: t(locale, 'checkout.paymentMethod.speiPay') }).last();
          await expect(pay).toBeEnabled(); // `press` no espera (la cotización puede seguir llegando); `click` sí.
          if (how === 'clic') await pay.click();
          else await pay.press('Enter');

          const title = page.getByRole('heading', { level: 1, name: t(locale, 'checkout.spei.screenTitle') });
          await expect(title).toBeFocused();
          const header = await page.locator('header').first().boundingBox();
          for (const el of [title, page.getByTestId('guest-order-number')]) {
            await expect(el).toBeInViewport({ ratio: 1 });
            const box = await el.boundingBox();
            expect(box!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
          }
          await page.keyboard.press('Tab');
          await expect(page.getByRole('button', { name: t(locale, 'checkout.confirmation.copyOrderNumber'), exact: true })).toBeFocused();
          await expect(page.getByTestId('spei-guest-return')).toBeVisible();
          const stored = await page.evaluate(() => ({
            token: window.sessionStorage.getItem('tcg.guestCheckoutRetry'),
            cart: JSON.parse(window.localStorage.getItem('tcg.cart') ?? '{"ids":[]}').ids.length,
          }));
          expect(stored).toEqual({ token: null, cart: 0 });
        });
      }
    }
  }
});

/** SPEI-PANTALLA SP-24 · SP-26 — `/pedido` sin pagar en los cinco estados (servidor falso), ES/EN a 390 y 1366. */
test.describe('§SPEI · /pedido sin pagar', () => {
  const STATES = [
    { name: 'esperando', token: 'mock-spei-waiting', note: { es: 'usa los datos de abajo', en: 'use the details below' }, unpaid: true },
    { name: 'parcial', token: 'mock-spei-partial', note: { es: 'Recibimos solo una parte', en: 'We received only part of it' }, unpaid: true },
    { name: 'vencido', token: 'mock-spei-lapsed', note: { es: 'Si ya transferiste, revisaremos tu pago', en: 'If you already sent it' }, unpaid: true },
    { name: 'cancelado', token: 'mock-spei-cancel', note: { es: 'liberamos las piezas', en: 'we released the items' }, unpaid: true },
    { name: 'cancelado antes del plazo', token: 'mock-spei-void', note: { es: 'se canceló y no está pagado', en: 'was cancelled and is not paid' }, unpaid: true },
    { name: 'pagado', token: 'mock-demo-token', note: null, unpaid: false },
  ];
  for (const width of [390, 1366]) {
    for (const locale of ['es', 'en'] as const) {
      for (const state of STATES) {
        test(`${width}px · ${locale} · ${state.name}`, async ({ page }) => {
          await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
          await page.goto(`/${locale}/pedido?token=${state.token}`);
          await expect(page.getByTestId('tracking-order-number')).toBeVisible();
          const title = state.unpaid ? (locale === 'es' ? 'TOTAL DEL PEDIDO' : 'ORDER TOTAL') : t(locale, 'track.totalPaidLabel');
          await expect(page.getByRole('heading', { level: 2, name: title, exact: true })).toBeVisible();
          if (state.note) {
            await expect(page.getByText(state.note[locale])).toBeVisible();
            await expect(page.getByText(t(locale, 'track.supportNote'))).toHaveCount(0);
            await expect(page.getByText(t(locale, 'track.totalPaidLabel'), { exact: true })).toHaveCount(0);
          }
          await noOverflow(page);
        });
      }
      test(`${width}px · ${locale} · recargar: pantalla neutra con «abre de nuevo su enlace»`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
        await page.goto(`/${locale}/pedido?token=mock-spei-waiting`);
        await expect(page.getByTestId('tracking-order-number')).toBeVisible();
        await page.reload();
        await expect(page.getByTestId('tracking-neutral-state')).toContainText(
          locale === 'es' ? 'Si tienes el correo de tu pedido, abre de nuevo su enlace.' : 'If you have your order email, open its link again.',
        );
      });
    }
  }
});
