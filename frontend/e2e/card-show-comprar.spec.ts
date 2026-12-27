import { expect, test, type Page, type Route } from '@playwright/test';
import { mockOnly } from './utils/auth';

/**
 * §CARDSHOW-BOLETOS E2 en un navegador: comprar, pagar (simulado) y «mis boletos» (CSB-13 a 400 px, CSB-14). La API del
 * Card Show se sirve desde el propio recorrido (datos inventados) y el pago es el simulado de la tienda en modo mocks.
 */
const SHOTS = process.env.CS3_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const DAYS = [
  { dayId: 'd1111111-1111-4111-8111-111111111111', date: '2027-04-17', unitCents: 6000, buyable: true, left: 'available' },
  { dayId: 'd2222222-2222-4222-8222-222222222222', date: '2027-04-18', unitCents: 6000, buyable: true, left: 7 },
];
const OFFER = {
  eventId: 'e1111111-1111-4111-8111-111111111111',
  selling: true,
  tier: 'early',
  earlyLastDay: null,
  maxPerOrder: 10,
  days: DAYS,
  pass: { year: 2027, selling: true, unitCents: 15000, shareCents: 5000, left: 'available', entries: 3, onCancel: 'share', eventId: 'e1111111-1111-4111-8111-111111111111' },
};
const TICKETS = [
  { label: 'Ana Prueba', date: '2027-04-17', code: 'zUWwgLxDBYpKmWcG29L4uQ', status: 'valid' },
  { label: 'Beto Prueba', date: '2027-04-18', code: 'AAWwgLxDBYpKmWcG29L4_-', status: 'valid' },
];
const TOKEN = 'llave-de-prueba';

interface Api {
  posts: Record<string, unknown>[];
  intents: Set<string>;
  status: string;
}

async function api(page: Page, opts: { offerAfter?: unknown; post?: (route: Route, n: number) => Promise<void> | void; status?: string } = {}): Promise<Api> {
  const state: Api = { posts: [], intents: new Set(), status: opts.status ?? 'pending' };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/v1/card-show/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/card-show/, '');
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    // Tras el primer envío la oferta puede traer otro precio (`offerAfter`).
    if (path === '/offer') return json(route, state.posts.length > 0 && opts.offerAfter ? opts.offerAfter : OFFER);
    if (path === '/form-token') return json(route, { formToken: 'token-de-prueba' });
    if (path === '/orders') {
      const body = route.request().postDataJSON() as { clientKey: string; expectedTotalCents: number };
      state.posts.push(body);
      if (opts.post) return opts.post(route, state.posts.length);
      const first = !state.intents.has(body.clientKey);
      state.intents.add(body.clientKey);
      return json(route, { orderId: 'o-1', number: 'CS-000123', accessToken: TOKEN, totalCents: body.expectedTotalCents, reservedUntil: null, clientSecret: 'pi_simulado_secret' }, first ? 201 : 200);
    }
    const paid = state.status === 'paid';
    return json(route, {
      number: 'CS-000123',
      status: state.status,
      kind: 'day',
      totalCents: 24000,
      buyerEmailMasked: 'a***@e***.test',
      tickets: TICKETS.map((t) => ({ ...t, code: paid ? t.code : null, status: paid ? 'valid' : 'reserved' })),
    });
  });
  return state;
}

const person = (page: Page, i: number) => page.getByTestId('cs-person').nth(i);
async function fill(page: Page) {
  await person(page, 0).getByLabel('Nombre').fill('Ana');
  await person(page, 0).getByLabel('Apellido').fill('Prueba');
  await person(page, 0).getByRole('checkbox', { name: /17 de abril/ }).check();
  await person(page, 0).getByRole('checkbox', { name: /18 de abril/ }).check();
  await page.getByRole('button', { name: 'Agregar otra persona' }).click();
  await person(page, 1).getByLabel('Nombre').fill('Beto');
  await person(page, 1).getByLabel('Apellido').fill('Prueba');
  await contact(page);
}
async function contact(page: Page) {
  await page.getByLabel('Celular (10 dígitos)').fill('55 1234 5678');
  await page.getByLabel('Correo', { exact: true }).fill('ana@ejemplo.test');
  await page.getByRole('checkbox', { name: /Acepto el/ }).check();
}

test.describe('Card Show · comprar boletos (400 px)', () => {
  test.use({ viewport: { width: 400, height: 860 } });

  test('CSB-13: 2 personas en 2 días, total antes de pagar, menores sin campos y un QR por boleto', async ({ page }) => {
    mockOnly('API del Card Show servida por el recorrido y pago simulado');
    const state = await api(page);
    await page.goto('/card-show/comprar');
    await expect(page.getByText('A los niños menores de 12 años no se les cobra')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/gratis|\bIVA\b|confirma tu correo/i);
    await page.setViewportSize({ width: 390, height: 860 });
    await fill(page);
    await expect(page.getByTestId('cs-total')).toHaveText('MX$240.00');
    expect(await overflow(page), 'sin desplazamiento horizontal').toBeLessThanOrEqual(0);
    await shot(page, 'elegir-2-personas-2-dias-390');
    await page.getByRole('button', { name: /Continuar al pago/ }).click();
    await expect(page.getByTestId('cs-pay-total')).toHaveText('MX$240.00');
    await shot(page, 'pago-390');
    state.status = 'pending';
    await page.getByRole('dialog').getByRole('button', { name: /Pagar MX\$240\.00/ }).click();
    await page.waitForURL(/\/card-show\/boletos\?o=o-1#t=/);
    await expect(page.getByText(/Pago pendiente/)).toBeVisible();
    await shot(page, 'pago-pendiente-390');
    state.status = 'paid';
    await page.getByRole('button', { name: 'Volver a consultar' }).click();
    await expect(page.getByRole('img', { name: /Código QR/ })).toHaveCount(2);
    await expect(page.getByText('Si tu QR no se lee en la puerta, di tu nombre o tu número de compra.')).toHaveCount(2);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await shot(page, 'mis-boletos-2-qr-390');
  });

  test('CSB-13: 2 pases con su texto de devolución', async ({ page }) => {
    mockOnly('API del Card Show servida por el recorrido');
    const state = await api(page);
    await page.goto('/card-show/comprar?pase');
    await expect(page.getByRole('radio', { name: /Pase anual 2027/ })).toBeChecked();
    await person(page, 0).getByLabel('Nombre').fill('Ana');
    await person(page, 0).getByLabel('Apellido').fill('Prueba');
    await page.getByRole('button', { name: 'Agregar otra persona' }).click();
    await person(page, 1).getByLabel('Nombre').fill('Beto');
    await person(page, 1).getByLabel('Apellido').fill('Prueba');
    await contact(page);
    await expect(page.getByTestId('cs-terms')).toContainText('te devolvemos MX$50.00 por esa entrada.');
    await expect(page.getByTestId('cs-total')).toHaveText('MX$300.00');
    await shot(page, 'pase-texto-devolucion-390');
    await page.getByRole('button', { name: /Continuar al pago/ }).click();
    await expect(page.getByTestId('cs-pay-total')).toHaveText('MX$300.00');
    expect(state.posts[0]).toMatchObject({ kind: 'pass', expectedOnCancel: 'share' });
  });

  test('CSB-14: doble clic y recarga ⇒ una sola compra', async ({ page }) => {
    mockOnly('API del Card Show servida por el recorrido y pago simulado');
    const state = await api(page);
    await page.goto('/card-show/comprar');
    await fill(page);
    await page.getByRole('button', { name: /Continuar al pago/ }).dblclick();
    await expect(page.getByTestId('cs-pay-total')).toBeVisible();
    expect(state.posts).toHaveLength(1);
    await page.reload();
    await expect(person(page, 1).getByLabel('Nombre')).toHaveValue('Beto');
    await page.getByRole('button', { name: /Continuar al pago/ }).click();
    await expect(page.getByTestId('cs-pay-total')).toBeVisible();
    expect(state.posts).toHaveLength(2);
    expect(state.intents.size, 'mismo clientKey: la misma compra').toBe(1);
  });

  test('precio cambiado y agotado: cada uno con su salida y sin perder lo escrito', async ({ page }) => {
    mockOnly('respuestas de error servidas por el recorrido');
    const cors = { 'access-control-allow-origin': '*' };
    await api(page, {
      offerAfter: { ...OFFER, tier: 'day', days: DAYS.map((d) => ({ ...d, unitCents: 10000 })) },
      post: (route, n) =>
        route.fulfill({
          status: 409,
          headers: cors,
          contentType: 'application/json',
          body: JSON.stringify({ error: n === 1 ? { code: 'CS_TOTAL_CHANGED', details: { totalCents: 40000 } } : { code: 'CS_SOLD_OUT', details: { dayId: DAYS[1].dayId, left: 1 } } }),
        }),
    });
    await page.goto('/card-show/comprar');
    await fill(page);
    await page.getByRole('button', { name: /Continuar al pago/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'El precio cambió' })).toContainText('MX$400.00');
    await shot(page, 'precio-cambiado-390');
    await page.getByRole('button', { name: 'Confirmar y pagar MX$400.00' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'No alcanzan los lugares' })).toContainText('queda 1');
    await expect(person(page, 1).getByLabel('Nombre')).toHaveValue('Beto');
    await shot(page, 'agotado-390');
  });
});

test.describe('Card Show · comprar boletos (1280 px)', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('el formulario a lo ancho', async ({ page }) => {
    mockOnly('API del Card Show servida por el recorrido');
    await api(page);
    await page.goto('/card-show/comprar');
    await fill(page);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await shot(page, 'formulario-1280');
  });
});
