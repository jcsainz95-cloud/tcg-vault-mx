import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { chooseNeighborhood } from './utils/address';

/**
 * Candado de `docs/API_CONTRACT_GEMELAS.md` §5: DOS páginas del mismo navegador (carrito y registro de intentos
 * compartidos en `localStorage`; token en el `sessionStorage` de cada una), contra el bundle de mocks.
 *
 * El simulador de reservas vive en el `sessionStorage` de cada pestaña: `shareServer` copia a la otra lo que
 * «el servidor» ya sabe. Las llaves van escritas a mano a propósito (el spec no importa código de la app).
 */
const MOCK_RESERVATIONS = 'tcg.mock.reservations';
const PREFIX = 'tcg.guestAttempt.';

async function shareServer(from: Page, to: Page) {
  const state = await from.evaluate((k) => sessionStorage.getItem(k), MOCK_RESERVATIONS);
  await to.evaluate(([k, v]) => sessionStorage.setItem(k, v), [MOCK_RESERVATIONS, state!] as const);
}
const cartIds = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('tcg.cart') ?? '{}').ids ?? []) as string[]);
const attempts = (page: Page) => page.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)).length, PREFIX);
const payButton = (page: Page) => page.getByRole('complementary').getByRole('button', { name: /^Pagar/ });
const modal = (page: Page) => page.getByRole('dialog', { name: t('es', 'checkout.payTitle') });
const held = (page: Page) => page.getByTestId('twin-held');

async function fill(page: Page) {
  await page.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true }).fill('invitado@dominio.com');
  await page.locator('#guest-recipientFirstName').fill('Juan');
  await page.locator('#guest-recipientLastName').fill('Pérez');
  await page.getByLabel(t('es', 'addresses.line1')).fill('Av. Vallarta 1234');
  await page.getByLabel(t('es', 'addresses.postalCode')).fill('44100');
  await chooseNeighborhood(page, 'Guadalajara Centro');
  await page.getByLabel(t('es', 'addresses.phone')).fill('3312345678');
  await page.getByRole('checkbox', { name: /Confirmo que/ }).check();
  await page.locator('#guest-terms').check();
  await expect(payButton(page)).toBeEnabled();
}

/** Recarga del formulario en una pestaña que ya tiene token/correo o que vuelve del catálogo. */
async function fill2(page: Page) {
  await page.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true }).fill('invitado@dominio.com');
  await page.locator('#guest-recipientFirstName').fill('Juan');
  await page.locator('#guest-recipientLastName').fill('Pérez');
  await page.getByLabel(t('es', 'addresses.line1')).fill('Av. Vallarta 1234');
  await page.getByLabel(t('es', 'addresses.postalCode')).fill('44100');
  await chooseNeighborhood(page, 'Guadalajara Centro');
  await page.getByLabel(t('es', 'addresses.phone')).fill('3312345678');
  await page.getByRole('checkbox', { name: /Confirmo que/ }).check();
  await page.locator('#guest-terms').check();
}

/** Las dos pestañas, ya cotizadas y con el formulario lleno ANTES de que nadie pague. */
async function twoTabs(a: Page) {
  await a.goto('/es/catalog');
  await a.getByRole('button', { name: t('es', 'catalog.addToCart') }).first().click();
  await a.goto('/es/checkout');
  const b = await a.context().newPage();
  await b.goto('/es/checkout');
  await fill(a);
  await fill(b);
  return b;
}

test.describe('dos pestañas de invitado (GEMELAS)', () => {
  test('el intento se anota ANTES de la respuesta; la perdedora conserva el carrito y lee por qué; la ganadora paga aunque el carrito se vacíe', async ({ page: a }) => {
    const b = await twoTabs(a);
    const cart = await cartIds(a);

    await payButton(a).click();
    // El simulador tarda en responder: la anotación ya está y la ventana todavía no.
    expect(await attempts(b)).toBe(1);
    await expect(modal(a)).toBeHidden({ timeout: 1 });
    await expect(modal(a)).toBeVisible();
    await shareServer(a, b);

    await payButton(b).click();
    await expect(held(b)).toContainText('Lo que falta está apartado por un pago que empezaste en este navegador');
    await expect(payButton(b)).toBeDisabled();
    await expect(b.getByTestId('unavailable-notice')).toHaveCount(0);
    expect(await cartIds(b)).toEqual(cart);
    expect(await attempts(b)).toBe(1);
    await expect(modal(a)).toBeVisible();

    await b.reload();
    await expect(held(b)).toBeVisible();
    await expect(b.getByTestId('unavailable-notice')).toHaveCount(0);

    // Vaciar el carrito en B no cierra la ventana de A.
    await b.evaluate(() => {
      localStorage.setItem('tcg.cart', JSON.stringify({ ids: [], updatedAt: Date.now() }));
      window.dispatchEvent(new Event('tcg.cart.changed'));
    });
    await expect(b.getByText(t('es', 'checkout.empty'))).toBeVisible();
    await expect(modal(a)).toBeVisible();
    await modal(a).getByRole('button', { name: /Pagar .*\(simulado\)|Pagar \(simulado\)/ }).click();
    await expect(a.getByText(/TCG-\d{6}/).first()).toBeVisible();
    expect(await attempts(a)).toBe(0);
  });

  test('409 sin intento de otra pestaña (la pieza la tiene OTRO navegador): se poda y avisa como hoy', async ({ page: a }) => {
    const b = await twoTabs(a);
    await payButton(a).click();
    await expect(modal(a)).toBeVisible();
    await shareServer(a, b);
    // «Otro navegador»: este no tiene ninguna anotación del pago ganador.
    await b.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)).forEach((k) => localStorage.removeItem(k)), PREFIX);

    await payButton(b).click();
    await expect(b.getByTestId('unavailable-notice')).toBeVisible();
    expect(await cartIds(b)).toEqual([]);
    expect(await attempts(b)).toBe(0);
  });

  test('GI-5: otro navegador se lleva la pieza: avisan LAS DOS pestañas y el anuncio no queda guardado', async ({ page: a, browser }) => {
    const b = await twoTabs(a);
    const other = await browser.newContext();
    const c = await other.newPage();
    await c.goto('/es/catalog');
    await c.getByRole('button', { name: t('es', 'catalog.addToCart') }).first().click();
    await c.goto('/es/checkout');
    await fill(c);
    await payButton(c).click();
    await expect(modal(c)).toBeVisible();
    await shareServer(c, b); // solo B sabrá por el servidor; a A solo le llega el anuncio de B
    await other.close();

    await payButton(b).click();
    for (const page of [b, a]) {
      await expect(page.getByTestId('unavailable-notice')).toBeVisible();
      expect(await cartIds(page)).toEqual([]);
      expect(await page.evaluate(() => localStorage.getItem('tcg.guestPruned'))).toBeNull();
    }
  });
});

test.describe('dos pestañas (GEMELAS, segundo arreglo)', () => {
  test('retenida + pieza nueva: hay salida', async ({ page: a }) => {
    const b = await twoTabs(a);
    const [mine] = await cartIds(a);
    await payButton(a).click();
    await expect(modal(a)).toBeVisible();
    await shareServer(a, b);
    await a.close(); // la ganadora se cierra sin pagar

    await payButton(b).click();
    await expect(held(b)).toBeVisible();
    await b.goto('/es/catalog');
    await b.getByRole('button', { name: t('es', 'catalog.addToCart') }).nth(1).click();
    await b.goto('/es/checkout');
    await fill2(b);
    await expect(held(b)).toBeVisible();
    await expect(payButton(b)).toBeDisabled();
    await held(b).getByRole('button', { name: /^Quitar / }).click();
    await expect(held(b)).toHaveCount(0);
    const rest = await cartIds(b);
    expect(rest).toHaveLength(1);
    expect(rest).not.toContain(mine);
    await expect(payButton(b)).toBeEnabled();
    await payButton(b).click();
    await expect(modal(b)).toBeVisible();
  });

  test('cerrar sesión con la ventana abierta', async ({ page: a }) => {
    await a.goto('/es/catalog');
    await a.evaluate(() => {
      localStorage.setItem('tcg.accessToken', 'mock.session.token');
      localStorage.setItem('tcg.user', JSON.stringify({ id: 'u-e2e', email: 'anterior@example.com', name: 'Ana Anterior', role: 'customer', locale: 'es', emailVerified: true }));
    });
    await a.reload();
    await a.getByRole('button', { name: t('es', 'catalog.addToCart') }).first().click();
    await a.goto('/es/checkout');
    const address = a.getByTestId('vault-address-summary');
    await expect(address).toBeVisible();
    const shown = (await address.textContent())!;
    await payButton(a).click();
    await expect(modal(a)).toBeVisible();

    const b = await a.context().newPage();
    await b.goto('/es/catalog');
    await b.evaluate(() => {
      localStorage.removeItem('tcg.accessToken');
      localStorage.removeItem('tcg.user');
    });

    await expect(modal(a)).toHaveCount(0);
    // La pieza quedó apartada por el pedido de la cuenta: para el invitado, como hoy, ya no está disponible.
    await expect(a.getByText(t('es', 'checkout.empty'))).toBeVisible();
    await expect(a.locator('body')).not.toContainText(shown);
    await a.goto('/es/catalog');
    await a.getByRole('button', { name: t('es', 'catalog.addToCart') }).nth(1).click();
    await a.goto('/es/checkout');
    await expect(a.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true })).toHaveValue('');
    await expect(a.locator('body')).not.toContainText(shown);
    await expect(a.locator('body')).not.toContainText('anterior@example.com');
  });
});

test.describe('dos pestañas (GEMELAS, GEM-Q5)', () => {
  test('deck solo retenido: quitar sus cartas deja carrito vacío', async ({ page: a }) => {
    // Un deck del simulador cuyas «cartas» son dos piezas del catálogo (su `pullToken` es legible a propósito).
    await a.goto('/es/catalog');
    for (const n of [0, 1]) await a.getByRole('button', { name: t('es', 'catalog.addToCart') }).nth(n).click();
    await expect.poll(async () => (await cartIds(a)).length).toBe(2);
    await a.evaluate(() => {
      const cart = JSON.parse(localStorage.getItem('tcg.cart')!);
      const token = `mock-pull:dragapult-ex:${[...cart.ids].sort().join(',')}`;
      cart.deckPulls = [{ token, slug: 'dragapult-ex', withEnergyBundle: true, deckName: 'Dragapult ex' }];
      localStorage.setItem('tcg.cart', JSON.stringify(cart));
    });
    await a.goto('/es/checkout');
    const b = await a.context().newPage();
    await b.goto('/es/checkout');
    await fill(a);
    await fill(b);
    const cards = (await cartIds(a)).length;
    await payButton(a).click();
    await expect(modal(a)).toBeVisible();
    await shareServer(a, b);
    await a.close();

    await payButton(b).click();
    await expect(held(b)).toBeVisible();
    // Las cartas van antes que el paquete en la lista; se quitan una a una.
    for (let left = cards; left > 0; left--) {
      await held(b).getByRole('button', { name: /^Quitar / }).first().click();
      await expect.poll(async () => (await cartIds(b)).length).toBe(left - 1);
    }

    const emptied = async () => {
      await expect(b.getByText(t('es', 'checkout.empty'))).toBeVisible();
      await expect(b.getByText(t('es', 'common.errorTitle'))).toHaveCount(0);
      expect(await b.evaluate(() => JSON.parse(localStorage.getItem('tcg.cart')!).deckPulls)).toEqual([]);
    };
    await expect(b.getByTestId('accessory-notices')).toContainText('El paquete de energías de');
    await emptied();
    await b.reload();
    await emptied();
  });

  test('llega con un paquete sin su deck en el carrito: sale con su aviso y queda vacío', async ({ page }) => {
    await page.goto('/es/catalog');
    await page.evaluate(() => {
      const deckPulls = [{ token: 't', slug: 'deck-x', withEnergyBundle: true, deckName: 'Mazo X' }];
      localStorage.setItem('tcg.cart', JSON.stringify({ ids: [], accessories: [], deckPulls, updatedAt: Date.now() }));
    });
    await page.goto('/es/checkout');
    await expect(page.getByTestId('accessory-notices')).toContainText('El paquete de energías de Mazo X salió del carrito');
    await expect(page.getByText(t('es', 'checkout.empty'))).toBeVisible();
    await expect(page.getByText(t('es', 'common.errorTitle'))).toHaveCount(0);
  });
});

test.describe('dos pestañas de invitado · teléfono (360)', () => {
  test('la perdedora: aviso a la vista, PAGAR apagado y descrito por él, sin total ni MX$0.00, barra de 120 px como mucho', async ({ page: a }) => {
    await a.goto('/es/catalog');
    await a.getByRole('button', { name: t('es', 'catalog.addToCart') }).first().click();
    await a.goto('/es/checkout');
    const b = await a.context().newPage();
    await b.setViewportSize({ width: 360, height: 780 });
    await b.goto('/es/checkout');
    await fill(a);
    const bar = b.getByTestId('checkout-pay-bar');
    const barPay = bar.getByRole('button', { name: /^Pagar/ });
    await b.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true }).fill('invitado@dominio.com');
    await b.locator('#guest-recipientFirstName').fill('Juan');
    await b.locator('#guest-recipientLastName').fill('Pérez');
    await b.getByLabel(t('es', 'addresses.line1')).fill('Av. Vallarta 1234');
    await b.getByLabel(t('es', 'addresses.postalCode')).fill('44100');
    await chooseNeighborhood(b, 'Guadalajara Centro');
    await b.getByLabel(t('es', 'addresses.phone')).fill('3312345678');
    await b.getByRole('checkbox', { name: /Confirmo que/ }).check();
    await b.locator('#guest-terms').check();
    await b.locator('h1').click(); // fuera de un campo de texto: la barra se pinta
    await expect(barPay).toBeEnabled();

    await payButton(a).click();
    await expect(modal(a)).toBeVisible();
    await shareServer(a, b);
    await barPay.click();

    await expect(held(b)).toBeInViewport();
    await expect(held(b)).toBeFocused();
    // Arriba: antes del primer campo del formulario, no en la barra móvil.
    const email = b.getByLabel(t('es', 'checkout.guest.email.label'), { exact: true });
    expect((await held(b).boundingBox())!.y).toBeLessThan((await email.boundingBox())!.y);
    await expect(bar.getByTestId('twin-held')).toHaveCount(0);
    await expect(barPay).toBeDisabled();
    await expect(barPay).toHaveAttribute('aria-describedby', 'checkout-twin-held');
    await expect(b.getByTestId('checkout-pay-bar-total')).toHaveCount(0);
    await expect(b.locator('main')).not.toContainText('$0.00');
    await expect(b.locator('body')).not.toContainText('El envío cambió');
    expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(120);
    expect(await b.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await b.screenshot({ path: 'test-results/twin-360.png' });
  });
});
