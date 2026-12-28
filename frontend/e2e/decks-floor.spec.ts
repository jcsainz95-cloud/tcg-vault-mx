import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { IS_REAL, loginAs } from './utils/auth';
import { apiAs, apiAsOk } from './utils/env';

/**
 * §PISO-DECKS (`docs/API_CONTRACT_PISO_DECKS.md` §5 · PD-10, PD-11): el bloque «Piso para cartas de decks» del editor
 * de la curva. Corre en mock y contra el backend real: en real las cifras esperadas se leen del servidor
 * (`GET /admin/pricing/decks-floor`); en mock solo se mira la estructura. A 390 y 1366 px, es y en.
 *
 * El dial es global: los casos van en serie y al terminar queda en 23 (el valor de fábrica) también en real.
 */
const PATH = '/admin/pricing/decks-floor';
interface Dto {
  floorCents: number;
  generalFloorShownCents: number;
  cardCount: number;
  deckCount: number;
  lastGoodAt: string | null;
}
type Locale = 'es' | 'en';

const L = (loc: Locale, key: string, v?: Record<string, string | number>) => t(loc, `admin.m2.curve.${key}`, v);
const mxn = (cents: number) => `MX$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
const plain = (s: string | null) => (s ?? '').replace(/\s+/g, ' ');

async function open(page: Page, loc: Locale) {
  await page.goto(`/${loc}/admin/m2`);
  const block = page.getByTestId('decks-floor-section');
  await expect(block.getByRole('textbox')).toBeVisible({ timeout: 30_000 });
  return block;
}

async function save(page: Page, pesos: string, confirmText: string | RegExp) {
  const block = page.getByTestId('decks-floor-section');
  await block.getByRole('textbox').fill(pesos);
  await page.getByTestId('decks-floor-save').click();
  await expect(page.getByTestId('decks-floor-confirm-body')).toHaveText(confirmText);
  await page.getByTestId('decks-floor-confirm').click();
  await expect(page.getByTestId('decks-floor-confirm-body')).toHaveCount(0);
  await expect(block.getByRole('status')).toBeVisible();
}

/**
 * El bloque no desborda ni ensancha la página: el desborde del documento es el mismo con él y sin él. (No se exige 0: a
 * 390 px el editor de la curva ya desborda 19 px sin este bloque.)
 */
async function blockAddsNoOverflow(page: Page) {
  const r = await page.getByTestId('decks-floor-section').evaluate((el: HTMLElement) => {
    const over = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const inner = el.scrollWidth - el.clientWidth;
    const withBlock = over();
    el.style.display = 'none';
    const without = over();
    el.style.display = '';
    return { inner, added: withBlock - without };
  });
  expect(r).toEqual({ inner: 0, added: 0 });
}

test.describe('@real piso para cartas de decks', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    if (IS_REAL) await apiAsOk('admin', 'PUT', PATH, { floorCents: 2300 });
  });
  test.afterAll(async () => {
    if (IS_REAL) await apiAsOk('admin', 'PUT', PATH, { floorCents: 2300 });
  });

  for (const loc of ['es', 'en'] as const) {
    for (const width of [390, 1366]) {
      test(`${loc} ${width}px: cifras, apagar con 0, guardar 23 y valor inválido`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await loginAs(page, 'admin');
        const block = await open(page, loc);
        const applies = page.getByTestId('decks-floor-applies');
        const floorHint = page.locator('#curve-floor-hint');

        await expect(block.getByRole('heading', { name: L(loc, 'decksFloor.title') })).toBeVisible();
        await expect(block.getByRole('textbox')).toHaveValue('23.00');
        await expect(applies).toBeVisible();
        if (IS_REAL) {
          const dto = await apiAsOk<Dto>('admin', 'GET', PATH);
          expect(dto.lastGoodAt, 'el seed trae un deck publicado y el job ya corrió').not.toBeNull();
          expect(dto.cardCount).toBeGreaterThan(0);
          await expect(applies).toHaveText(L(loc, 'decksFloor.applies', { cards: dto.cardCount, decks: dto.deckCount }));
          await expect
            .poll(async () => plain(await floorHint.textContent()))
            .toContain(L(loc, 'constants.floorShownInStore', { amount: mxn(dto.generalFloorShownCents) }));
        } else {
          await expect
            .poll(async () => plain(await floorHint.textContent()))
            .toContain(L(loc, 'constants.floorShownInStore', { amount: '' }).replace(/\.$/, '').trim());
        }
        await blockAddsNoOverflow(page);

        // PD-11: apagado no muestra «Aplica a…» ni «Aún no se ha calculado…».
        await save(page, '0', L(loc, 'decksFloor.confirmOff'));
        await expect(block.getByRole('textbox')).toHaveValue('0.00');
        await expect(applies).toHaveCount(0);
        await expect(block.getByText(L(loc, 'decksFloor.neverComputed'))).toHaveCount(0);
        if (IS_REAL) {
          expect((await apiAsOk<Dto>('admin', 'GET', PATH)).floorCents).toBe(0);
          await page.reload();
          await expect(block.getByRole('textbox')).toHaveValue('0.00');
          await expect(applies).toHaveCount(0);
        }

        const amountText = L(loc, 'decksFloor.confirm', { amount: 'MX$23.00' });
        await save(page, '23', amountText);
        await expect(block.getByRole('textbox')).toHaveValue('23.00');
        await expect(applies).toBeVisible();
        if (IS_REAL) expect((await apiAsOk<Dto>('admin', 'GET', PATH)).floorCents).toBe(2300);

        await block.getByRole('textbox').fill('23.50');
        await expect(block.getByRole('alert')).toHaveText(L(loc, 'decksFloor.invalid'));
        await expect(page.getByTestId('decks-floor-save')).toBeDisabled();
        await blockAddsNoOverflow(page);
        if (process.env.DECKS_FLOOR_SHOTS) {
          await page
            .locator('section[aria-labelledby="curve-constants"]')
            .screenshot({ path: `${process.env.DECKS_FLOOR_SHOTS}/piso-${loc}-${width}.png` });
        }
      });

      test(`${loc} ${width}px: el operador no ve el bloque`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await loginAs(page, 'operator');
        await page.goto(`/${loc}/admin/m2`);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('main')).toBeVisible();
        await expect(page.getByTestId('decks-floor-section')).toHaveCount(0);
        if (IS_REAL) {
          expect((await apiAs('operator', 'GET', PATH)).status).toBe(403);
          expect((await apiAs('operator', 'PUT', PATH, { floorCents: 0 })).status).toBe(403);
        }
      });
    }
  }

  test('el 422 del servidor real trae el campo floorCents', async () => {
    if (!IS_REAL) return;
    const res = await apiAs<{ error: { code: string; details?: { field?: string } } }>('admin', 'PUT', PATH, {
      floorCents: 2350,
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details?.field).toBe('floorCents');
  });
});
