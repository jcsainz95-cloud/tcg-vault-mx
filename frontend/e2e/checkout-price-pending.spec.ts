import { test, expect, type Page } from '@playwright/test';
import { mockOnly } from './utils/auth';
import { stubRemoteImages } from './utils/stub-images';

/**
 * PPT-28 (Lote 1c) · carrito con una pieza en «precio pendiente», contra el bundle de MOCKS (el simulador del quote
 * responde `422 PRICE_PENDING` + `details.items` para las piezas de `localStorage['tcg.mock.pricePending']`).
 * Recorrido: carrito de 2 → cotiza bien (se guardan los nombres) → una pasa a pendiente → el aviso dice su NOMBRE →
 * «Quitar» la saca → se recotiza y el checkout de la otra queda listo. Mock-only: el stack real no permite dejar una
 * pieza reservable en pendiente a voluntad; el 422 y `details.items` los cubre el backend y la pantalla, vitest.
 */
const A = 'inv-1002';
const B = 'inv-1005';

async function expectNoHorizontalOverflow(page: Page) {
  const r = await page.evaluate(() => ({ vw: window.innerWidth, sw: document.documentElement.scrollWidth }));
  expect(r.sw).toBeLessThanOrEqual(r.vw);
}

for (const vp of [
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
]) {
  test(`PPT-28 · ${vp.width}: pieza pendiente ⇒ aviso con su nombre ⇒ «Quitar» ⇒ recotiza y deja pagar la otra`, async ({ page, context }) => {
    mockOnly('el simulador del quote finge el 422 PRICE_PENDING con details.items; el stack real no lo provoca a voluntad');
    await stubRemoteImages(context);
    await page.setViewportSize(vp);
    await page.goto('/es');
    await page.evaluate(
      (ids) => window.localStorage.setItem('tcg.cart', JSON.stringify({ ids, accessories: [], deckPulls: [], updatedAt: Date.now() })),
      [A, B],
    );
    await page.goto('/es/checkout');
    await expect(page.getByLabel('Correo electrónico', { exact: false }).first()).toBeVisible();
    const names = await page.evaluate(() => JSON.parse(window.localStorage.getItem('tcg.cartNames') ?? '{}') as Record<string, string>);
    const nameA = names[A];
    expect(nameA, 'la cotización buena guardó el nombre').toBeTruthy();

    await page.evaluate((id) => window.localStorage.setItem('tcg.mock.pricePending', JSON.stringify([id])), A);
    await page.reload();
    const notice = page.getByTestId('price-pending-notice');
    await expect(notice).toBeVisible();
    await expect(notice.getByTestId('price-pending-text')).toHaveText(`${nameA} ya no tiene precio disponible.`);
    await expect(page.getByText('Esta carta tiene precio pendiente y aún no se puede comprar.')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `/tmp/claude-0/s/336600705582/scratchpad/fe-ppt28/aviso-${vp.width}-es.png`, fullPage: true });

    await notice.getByRole('button', { name: `Quitar ${nameA} del carrito` }).focus();
    await page.keyboard.press('Enter');
    await expect(notice).toHaveCount(0);
    const cart = await page.evaluate(() => JSON.parse(window.localStorage.getItem('tcg.cart') ?? '{}') as { ids: string[] });
    expect(cart.ids).toEqual([B]);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByLabel('Correo electrónico', { exact: false }).first()).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `/tmp/claude-0/s/336600705582/scratchpad/fe-ppt28/carrito-tras-quitar-${vp.width}-es.png`, fullPage: true });
  });
}
