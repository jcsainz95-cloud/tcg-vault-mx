import { test, expect, type Page } from '@playwright/test';
import { t, LOCALES, type Locale } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * # M2 › Bounties › «Sugerencias» en un navegador (§BOUNTY-SUGERENCIAS §6, criterios 6, 7, 8, 13, 18, 19 y 20)
 *
 * Contra la tienda simulada (datos inventados). En mocks no hay peticiones HTTP que interceptar, así
 * que «se escribió» se mide donde el dueño lo vería: la LISTA de bounties releída (una búsqueda nueva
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
 * Fuerza una relectura de la lista con una búsqueda NUEVA (cada llamada usa un texto que no se haya usado:
 * otra `queryKey`, sin nada en caché).
 */
async function searchList(page: Page, locale: Locale, q: string) {
  await page.getByLabel(t(locale, 'admin.m2.bounties.filters.searchLabel')).fill(q);
}

/**
 * Prueba POSITIVA de que no hay bounty de esa carta: el chip «ACTIVOS 0» de la búsqueda solo se pinta cuando
 * la lectura de ESA búsqueda ya contestó sin ninguno. No depende de que la tabla anterior desaparezca: antes
 * de buscar se vuelve a la lista entera (con activos), así que aunque un día la pantalla conserve los datos
 * previos mientras recarga, lo conservado NO cumple y esto sigue esperando la respuesta nueva.
 */
async function expectNotListed(page: Page, locale: Locale, q: string) {
  const none = page.getByRole('button', { name: t(locale, 'admin.m2.bounties.counts.activa', { count: '0' }) });
  await searchList(page, locale, '');
  await expect(none).toHaveCount(0);
  await searchList(page, locale, q);
  await expect(none).toBeVisible();
  await expect(listRow(page, 'Eevee')).toHaveCount(0);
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
  for (const { width, height } of [
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ]) {
    test.describe(`admin · Bounties · ir a la lista · ${locale} · ${width}×${height}`, () => {
      test.use({ viewport: { width, height } });

      test(`[${locale} ${width}] criterio 20 · «Ir a tus bounties» se ve sin desplazar y lleva a la lista`, async ({
        page,
      }) => {
        mockOnly(REASON);
        await open(page, locale);
        await expect(page.getByTestId('bounty-suggestion')).toHaveCount(5);
        const link = page.getByRole('link', { name: S(locale, 'goToList') });
        const table = page.getByRole('table', { name: t(locale, 'admin.m2.bounties.table.caption') });
        await expect(link).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        await expect(table).not.toBeInViewport();

        // Con teclado: el foco tiene que verse llegar.
        await link.focus();
        await link.press('Enter');
        const filters = page.getByRole('group', { name: t(locale, 'admin.m2.bounties.filters.regionLabel') });
        await expect(filters).toBeFocused();
        await expect(page.getByLabel(t(locale, 'admin.m2.bounties.filters.searchLabel'))).toBeInViewport({ ratio: 1 });
        await expect(table).toBeInViewport();
        // La barra fija del admin no los tapa.
        const bar = await page.getByRole('banner').boundingBox();
        const box = await filters.boundingBox();
        expect(box!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
        await noOverflow(page);
      });
    });
  }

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
        await expectNotListed(page, locale, 'Eev');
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
        await expectNotListed(page, locale, 'Eev');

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
        const notices = form.getByTestId('suggestion-notice');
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

        // Rechazo del servidor sin cifras nuevas: sale SOLO el rechazo; la cantidad no lo quita, el precio sí.
        await form.getByRole('button', { name: t(locale, 'common.cancel') }).click();
        await switches(page, { patch: { 'c-eevee|normal': { curveQuoteCents: 5_000, suggestedPriceCents: 15_800 } } });
        await create.click();
        await price.fill('90');
        await confirm.click();
        await expect(notices).toHaveText([t(locale, 'error.BOUNTY_BELOW_RULE', { suggested: 'MX$94.60' })]);
        await page.getByLabel(S(locale, 'qty')).fill('3');
        await expect(notices).toHaveCount(1);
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
        await expectNotListed(page, locale, 'Eev');

        await switches(page, { patch: { 'c-eevee|normal': { onHandQty: 1 } } });
        const confirm = page.getByRole('button', { name: S(locale, 'confirm') });
        await confirm.click();
        // Cambió el inventario, no el sugerido.
        await expect(page.getByText(S(locale, 'changedSame'))).toBeVisible();
        await noOverflow(page);
        await expectNotListed(page, locale, 'Eeve');

        // Segundo toque sobre lo nuevo: ahora sí.
        await confirm.click();
        await expect(page.getByText(t(locale, 'admin.m2.bounties.saved'))).toBeVisible();
        await searchList(page, locale, 'Eevee');
        await expect(listRow(page, 'Eevee')).toHaveCount(1);
        await expect(create).toHaveCount(0);
      });

      for (const put of ['lost', 'http500'] as const) {
        test(`[${locale} ${width}] criterio 19 · guardado ${put}: aviso fuera de la fila y la lista con el bounty`, async ({
          page,
        }) => {
          mockOnly(REASON);
          await open(page, locale);
          const create = page.getByRole('button', { name: createName(locale, 'Eevee', '51', 'normal') });
          await create.click();
          await expect(page.getByRole('form')).toBeVisible();
          await expect(listRow(page, 'Eevee')).toHaveCount(0);
          await switches(page, { put });
          await page.getByRole('button', { name: S(locale, 'confirm') }).click();
          const notice = page.getByRole('group', { name: S(locale, 'saveUnknown') });
          await expect(notice).toBeFocused();
          await expect(notice).toBeInViewport();
          await expect(page.getByRole('form')).toHaveCount(0);
          // Sin tocar nada más: la lista se recargó sola y ya trae el bounty.
          await expect(listRow(page, 'Eevee')).toHaveCount(1);
          await expect(create).toHaveCount(0);
          await expect(page.getByText(S(locale, 'gone'))).toHaveCount(0);
          // El bloque queda usable: las demás sugerencias vuelven a poder abrirse.
          await expect(page.getByRole('button', { name: createName(locale, 'Blastoise', '2', 'holofoil') })).toBeEnabled();
          await noOverflow(page);
        });
      }

      test(`[${locale} ${width}] criterio 19 · la fila ya no viene: aviso \`gone\``, async ({ page }) => {
        mockOnly(REASON);
        await open(page, locale);
        const create = page.getByRole('button', { name: createName(locale, 'Eevee', '51', 'normal') });
        await create.click();
        await expect(page.getByRole('form')).toBeVisible();
        await switches(page, { gone: ['c-eevee|normal'] });
        await page.getByRole('button', { name: S(locale, 'confirm') }).click();
        await expect(page.getByRole('group', { name: S(locale, 'gone') })).toBeFocused();
        await expect(create).toHaveCount(0);
        await noOverflow(page);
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
