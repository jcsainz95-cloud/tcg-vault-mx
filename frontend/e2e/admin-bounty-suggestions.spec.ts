import { test, expect, type Page } from '@playwright/test';
import { t, LOCALES, type Locale } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * # M2 › Bounties › «Sugerencias» en un navegador (§BOUNTY-SUGERENCIAS §6, criterios 6, 7, 8, 13 y 18)
 *
 * Contra la tienda simulada (datos inventados). En mocks no hay peticiones HTTP que interceptar, así
 * que «se escribió» se mide donde el dueño lo vería: la LISTA de bounties releída (cambiar el orden
 * fuerza otra lectura). Las cifras se mueven con `tcg.mock.bountySuggestions` (`lib/mock/bounty-suggestions.ts`).
 */

const REASON = 'las sugerencias de la semilla y el interruptor tcg.mock.bountySuggestions solo existen en mocks';
const WIDTHS = [390, 1280];

async function open(page: Page, locale: Locale) {
  await loginAs(page, 'admin');
  await page.goto(`/${locale}/admin/m2/bounties`);
  await expect(page.getByRole('table', { name: t(locale, 'admin.m2.bounties.table.caption') })).toBeVisible();
  await expect(page.getByTestId('bounty-suggestion').first()).toBeVisible();
}

const S = (locale: Locale, key: string, vars?: Record<string, string | number>) =>
  t(locale, `admin.m2.bounties.suggestions.${key}`, vars);

const createName = (locale: Locale, card: string, number: string, finish: string) =>
  `${S(locale, 'create')} · ${card} #${number} · ${t(locale, `finish.${finish}`)}`;

async function switches(page: Page, value: unknown) {
  await page.evaluate((v) => window.localStorage.setItem('tcg.mock.bountySuggestions', JSON.stringify(v)), value);
}

/**
 * Fuerza una relectura de la lista (otra `queryKey`): así un `PUT` indebido se vería. Sin datos en
 * caché para ese orden, la tabla solo vuelve cuando la simulación ya contestó.
 */
async function rereadList(page: Page, locale: Locale, sort: 'price_desc' | 'updated_desc') {
  await page.getByLabel(t(locale, 'admin.m2.bounties.sort.label')).selectOption(sort);
  await expect(page.getByRole('table', { name: t(locale, 'admin.m2.bounties.table.caption') })).toBeVisible();
}

const listRow = (page: Page, card: string) => page.locator('tbody tr', { hasText: card });

async function noOverflow(page: Page) {
  const o = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }));
  expect(o.scrollW, 'desborda en horizontal').toBeLessThanOrEqual(o.clientW);
}

for (const locale of LOCALES) {
  for (const width of WIDTHS) {
    test.describe(`admin · Bounties · Sugerencias · ${locale} · ${width}px`, () => {
      test.use({ viewport: { width, height: 900 } });

      test(`[${locale} ${width}] criterio 13 · 5 a la vista y «Ver más (20)» sin volver a pedir`, async ({ page }) => {
        mockOnly(REASON);
        await open(page, locale);
        await expect(page.getByTestId('bounty-suggestion')).toHaveCount(5);
        await noOverflow(page);
        // Si «Ver más» volviera a pedir, llegaría una lista vacía.
        await switches(page, { scenario: 'empty' });
        await page.getByRole('button', { name: S(locale, 'showMore', { count: 20 }) }).click();
        await expect(page.getByTestId('bounty-suggestion')).toHaveCount(25);
        // La relectura de la lista se pide después y tarda lo mismo: cuando llega, una petición de
        // sugerencias lanzada por el clic ya habría contestado.
        await rereadList(page, locale, 'price_desc');
        await expect(page.getByTestId('bounty-suggestion')).toHaveCount(25);
        await noOverflow(page);
      });

      test(`[${locale} ${width}] criterio 18 · el precio escrito se conserva y el toque siguiente lo manda`, async ({
        page,
      }) => {
        mockOnly(REASON);
        await open(page, locale);
        await page.getByRole('button', { name: createName(locale, 'Eevee', '51', 'normal') }).click();
        const price = page.getByRole('form').getByRole('textbox', { name: t(locale, 'admin.m2.bounties.edit.price') });
        await price.fill('999');
        await switches(page, {
          patch: { 'c-eevee|normal': { onHandQty: 1, marketCents: 150_000, suggestedPriceCents: 80_000 } },
        });
        const confirm = page.getByRole('button', { name: S(locale, 'confirm') });
        await confirm.click();
        await expect(
          page.getByText(S(locale, 'changedKept', { price: 'MX$999.00', suggested: 'MX$800.00' })),
        ).toBeVisible();
        await expect(price).toHaveValue('999');
        await noOverflow(page);
        await rereadList(page, locale, 'price_desc');
        await expect(listRow(page, 'Eevee')).toHaveCount(0);

        await confirm.click();
        await expect(page.getByText(t(locale, 'admin.m2.bounties.saved'))).toBeVisible();
        await expect(listRow(page, 'Eevee').getByText('MX$999.00').first()).toBeVisible();
      });

      test(`[${locale} ${width}] criterio 18 · precio que no supera la tarifa; escribirlo quita los avisos`, async ({
        page,
      }) => {
        mockOnly(REASON);
        await open(page, locale);
        const create = page.getByRole('button', { name: createName(locale, 'Eevee', '51', 'normal') });
        const form = page.getByRole('form');
        const price = form.getByRole('textbox', { name: t(locale, 'admin.m2.bounties.edit.price') });
        const notices = form.getByRole('alert');
        const confirm = page.getByRole('button', { name: S(locale, 'confirm') });

        // La tarifa sube por encima del precio escrito: aviso propio y botón apagado.
        await create.click();
        await price.fill('100');
        await switches(page, {
          patch: { 'c-eevee|normal': { curveQuoteCents: 12_000, marketCents: 150_000, suggestedPriceCents: 80_000 } },
        });
        await confirm.click();
        const low = S(locale, 'changedKeptLow', { price: 'MX$100.00', rate: 'MX$120.00', suggested: 'MX$800.00' });
        await expect(notices).toHaveText([low]);
        await expect(price).toHaveValue('100');
        await expect(confirm).toBeDisabled();
        await noOverflow(page);
        await price.fill('300');
        await expect(notices).toHaveCount(0);
        await expect(confirm).toBeEnabled();

        // Rechazo del servidor: su aviso y el de cambio; la cantidad no los quita, el precio sí.
        await form.getByRole('button', { name: t(locale, 'common.cancel') }).click();
        await switches(page, { patch: { 'c-eevee|normal': { curveQuoteCents: 5_000, suggestedPriceCents: 15_800 } } });
        await create.click();
        await price.fill('90');
        await confirm.click();
        await expect(notices).toHaveText([
          t(locale, 'error.BOUNTY_BELOW_RULE', { suggested: 'MX$94.60' }),
          S(locale, 'changedKept', { price: 'MX$90.00', suggested: 'MX$158.00' }),
        ]);
        await page.getByLabel(S(locale, 'qty')).fill('3');
        await expect(notices).toHaveCount(2);
        await price.fill('200');
        await expect(notices).toHaveCount(0);
        await expect(price).toBeFocused();
      });

      test(`[${locale} ${width}] criterios 8 y 7 · el primer toque no guarda; si cambió algo, tampoco`, async ({
        page,
      }) => {
        mockOnly(REASON);
        await open(page, locale);
        const create = page.getByRole('button', { name: createName(locale, 'Eevee', '51', 'normal') });
        await create.focus();
        await create.press('Enter');
        const price = page.getByRole('form').getByRole('textbox', { name: t(locale, 'admin.m2.bounties.edit.price') });
        await expect(price).toBeFocused();
        await expect(price).not.toHaveValue('');
        await expect(page.getByLabel(S(locale, 'qty'))).toHaveValue('2');
        await noOverflow(page);
        await rereadList(page, locale, 'price_desc');
        await expect(listRow(page, 'Eevee')).toHaveCount(0);

        await switches(page, { patch: { 'c-eevee|normal': { onHandQty: 1 } } });
        const confirm = page.getByRole('button', { name: S(locale, 'confirm') });
        await confirm.click();
        await expect(page.getByText(S(locale, 'changed'))).toBeVisible();
        await noOverflow(page);
        await rereadList(page, locale, 'updated_desc');
        await expect(listRow(page, 'Eevee')).toHaveCount(0);

        // Segundo toque sobre lo nuevo: ahora sí.
        await confirm.click();
        await expect(page.getByText(t(locale, 'admin.m2.bounties.saved'))).toBeVisible();
        await expect(listRow(page, 'Eevee')).toHaveCount(1);
        await expect(create).toHaveCount(0);
      });

      test(`[${locale} ${width}] criterio 6 · con historial de 2 y cantidad 3, el objetivo queda en 5`, async ({
        page,
      }) => {
        mockOnly(REASON);
        await open(page, locale);
        await page.getByRole('button', { name: createName(locale, 'Blastoise', '2', 'holofoil') }).click();
        await expect(page.getByText(S(locale, 'history', { count: 2 }))).toBeVisible();
        await page.getByLabel(S(locale, 'qty')).fill('3');
        await page.getByRole('button', { name: S(locale, 'confirm') }).click();
        await expect(page.getByText(t(locale, 'admin.m2.bounties.saved'))).toBeVisible();
        await expect(
          listRow(page, 'Blastoise').getByText(
            t(locale, 'admin.m2.bounties.progress.value', { acquired: 2, target: 5 }),
          ),
        ).toBeVisible();
        await noOverflow(page);
      });
    });
  }
}
