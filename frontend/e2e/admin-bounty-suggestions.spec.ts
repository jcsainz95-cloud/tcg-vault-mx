import { test, expect, type Page } from '@playwright/test';
import { t, LOCALES, type Locale } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * # M2 › Bounties › «Sugerencias» en un navegador (§BOUNTY-SUGERENCIAS §6, criterios 6, 7, 8 y 13)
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

/** Fuerza una relectura de la lista (otra `queryKey`): así un `PUT` indebido se vería. */
async function rereadList(page: Page, locale: Locale, sort: 'price_desc' | 'updated_desc') {
  await page.getByLabel(t(locale, 'admin.m2.bounties.sort.label')).selectOption(sort);
  await expect(page.locator('tbody tr').first()).toBeVisible();
  // La simulación tarda ~120-200 ms en contestar.
  await page.waitForTimeout(600);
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

      test(`[${locale} ${width}] criterio 13 · 20 a la vista y «Ver más (5)» sin volver a pedir`, async ({ page }) => {
        mockOnly(REASON);
        await open(page, locale);
        await expect(page.getByTestId('bounty-suggestion')).toHaveCount(20);
        await noOverflow(page);
        // Si «Ver más» volviera a pedir, ahora llegaría una lista vacía.
        await switches(page, { scenario: 'empty' });
        await page.getByRole('button', { name: S(locale, 'showMore', { count: 5 }) }).click();
        await page.waitForTimeout(600);
        await expect(page.getByTestId('bounty-suggestion')).toHaveCount(25);
        await noOverflow(page);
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
