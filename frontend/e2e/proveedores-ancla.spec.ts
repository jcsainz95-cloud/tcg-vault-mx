import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §PROVEEDORES-ANCLA en el navegador (contrato `docs/API_CONTRACT_PROVEEDORES_ANCLA.md`, §4 y criterio 13).
 * Mock-only: usa el simulado `tcg.mock.supply` (`src/lib/api/supply-mock.ts`), con datos inventados.
 * Capturas opcionales: `PROV_SHOTS_DIR=<carpeta>`.
 */
type Scenario = 'market' | 'checked' | 'unchecked';
type Locale = 'es' | 'en';

const L = {
  es: {
    tabs: { offers: 'Ofertas', purchases: 'Acuerdos', suggestions: 'Sugeridas' },
    newRequest: 'Nueva solicitud', search: 'Buscar carta', priceMode: 'Cómo fijar el precio', perPiece: 'Precio por pieza en pesos',
    publishRequest: 'Publicar solicitud', accept: 'Aceptar', publish: 'Publicar', status: 'Estado',
    market: /mercado/i,
    pctChecked: '70 % del precio comprobado', checkedLabel: 'precio comprobado MX$148.32',
    aboveChecked: 'Este precio rebasa el precio comprobado (MX$148.32). Las tiendas ya no la ven ni se aceptan ofertas hasta que lo bajes.',
    createChecked: 'Precio comprobado MX$148.32 · tope MX$148.32',
    modePctChecked: 'Porcentaje del precio comprobado (normal 70 %)',
    createAboveChecked: 'No puede pasar del precio comprobado (MX$148.32). Es un tope que nadie puede saltar.',
    createUnchecked: 'Esta carta no tiene precio comprobado: solo se puede publicar con un precio fijo en pesos. Tope: mercado sin comprobar MX$741.60.',
    createAboveMarket: 'No puede pasar del mercado de hoy (MX$741.60). Es un tope que nadie puede saltar.',
    unchecked: 'sin precio comprobado',
    aboveMarket: 'El mercado bajó: este precio rebasa el mercado de hoy (MX$741.60).',
    marketRow: '70 % del mercado · mercado MX$741.60', createMarket: 'Mercado hoy MX$741.60 · tope MX$741.60',
    offerAboveChecked: 'Rebasa el precio comprobado (MX$148.32): no se puede aceptar. La oferta vence sola y la tienda puede volver a ofertar.',
    offerPct: '349.92 % del precio comprobado',
    requestAbove: 'Tu solicitud está en MX$519.00, arriba del tope (MX$148.32). Bájala en «Solicitudes» para aceptar.',
    offerPaused: 'En pausa: la solicitud va por porcentaje y la carta no tiene precio comprobado.',
    capNow: 'Hoy el tope de esta carta sería MX$148.32 por pieza. Se paga lo acordado.',
    sugChecked: 'precio comprobado MX$148.32', atPublish: 'referencia al publicar MX$741.60',
    skipUnverified: 'Sin precio comprobado; se revisa solo mañana',
    all: '',
  },
  en: {
    tabs: { offers: 'Offers', purchases: 'Deals', suggestions: 'Suggestions' },
    newRequest: 'New request', search: 'Search card', priceMode: 'How to set the price', perPiece: 'Price per piece in pesos',
    publishRequest: 'Publish request', accept: 'Accept', publish: 'Publish', status: 'Status',
    market: /market/i,
    pctChecked: '70% of verified price', checkedLabel: 'verified price MX$148.32',
    aboveChecked: 'This price is above the verified price (MX$148.32). Stores no longer see it and offers cannot be accepted until you lower it.',
    createChecked: 'Verified price MX$148.32 · cap MX$148.32',
    modePctChecked: 'Percent of verified price (default 70%)',
    createAboveChecked: 'It cannot exceed the verified price (MX$148.32). This cap cannot be overridden.',
    createUnchecked: 'This card has no verified price: it can only be published with a fixed peso price. Cap: unverified market MX$741.60.',
    createAboveMarket: 'It cannot exceed today market (MX$741.60). This cap cannot be overridden.',
    unchecked: 'no verified price',
    aboveMarket: 'The market dropped: this price is above today market (MX$741.60).',
    marketRow: '70% of market · market MX$741.60', createMarket: 'Market today MX$741.60 · cap MX$741.60',
    offerAboveChecked: 'Above the verified price (MX$148.32): it cannot be accepted. The offer expires on its own and the store can offer again.',
    offerPct: '349.92% of verified price',
    requestAbove: 'Your request is at MX$519.00, above the cap (MX$148.32). Lower it in Requests to accept.',
    offerPaused: 'On hold: the request is percent-based and the card has no verified price.',
    capNow: "Today's cap for this card would be MX$148.32 per piece. The agreed amount is paid.",
    sugChecked: 'verified price MX$148.32', atPublish: 'reference when published MX$741.60',
    skipUnverified: 'No verified price; reviewed again tomorrow',
    all: '',
  },
} as const;

async function open(page: Page, locale: Locale, scenario: Scenario) {
  await loginAs(page, 'admin');
  await page.addInitScript((s) => window.localStorage.setItem('tcg.mock.supply', s), scenario);
  await page.goto(`/${locale}/admin/proveedores`);
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('Carta de muestra A').first()).toBeVisible();
  return panel;
}

async function shot(page: Page, name: string) {
  const dir = process.env.PROV_SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

async function noOverflow(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, 'la pantalla desborda a lo ancho').toBeLessThanOrEqual(0);
}

async function openForm(page: Page, locale: Locale, scenario: Scenario) {
  const panel = await open(page, locale, scenario);
  const t = L[locale];
  await panel.getByRole('button', { name: t.newRequest }).click();
  await panel.getByLabel(t.search).fill('muestra');
  await panel.locator('form').getByRole('button', { name: /Carta de muestra A/ }).click();
  const form = panel.locator('form');
  await expect(form.getByLabel(t.perPiece).or(form.getByLabel(t.priceMode))).toBeVisible();
  return form;
}

for (const locale of ['es', 'en'] as const) {
  for (const width of [390, 1280]) {
    const t = L[locale];
    const tag = `${locale}-${width}`;

    test.describe(`§PROVEEDORES-ANCLA ${tag}`, () => {
      test.use({ viewport: { width, height: 900 } });
      test.beforeEach(() => mockOnly('los precios y las pausas salen del simulado tcg.mock.supply'));

      test('checked: solicitudes y alta dicen «precio comprobado», nunca «mercado»', async ({ page }) => {
        const panel = await open(page, locale, 'checked');
        const rows = panel.getByRole('list').first();
        await expect(rows).toContainText(t.pctChecked);
        await expect(rows).toContainText(t.checkedLabel);
        await expect(rows).toContainText(t.aboveChecked);
        await expect(rows).not.toContainText(t.market);
        await noOverflow(page);
        await shot(page, `${tag}-checked-solicitudes`);

        await panel.getByRole('button', { name: t.newRequest }).click();
        await panel.getByLabel(t.search).fill('muestra');
        await panel.locator('form').getByRole('button', { name: /Carta de muestra A/ }).click();
        const form = panel.locator('form');
        await expect(form).toContainText(t.createChecked);
        await expect(form).toContainText(t.modePctChecked);
        await form.getByLabel(t.priceMode).selectOption('fixed');
        await form.getByLabel(t.perPiece).fill('148.33');
        await expect(form).toContainText(t.createAboveChecked);
        await expect(form.getByRole('button', { name: t.publishRequest })).toBeDisabled();
        await expect(form).not.toContainText(t.market);
        await noOverflow(page);
        await shot(page, `${tag}-checked-alta`);
      });

      test('unchecked: solo precio fijo y la fila dice «sin precio comprobado»', async ({ page }) => {
        const form = await openForm(page, locale, 'unchecked');
        await expect(form).toContainText(t.createUnchecked);
        await expect(form.getByLabel(t.priceMode)).toHaveCount(0);
        await form.getByLabel(t.perPiece).fill('741.61');
        await expect(form).toContainText(t.createAboveMarket);
        await expect(form.getByRole('button', { name: t.publishRequest })).toBeDisabled();
        const rows = page.getByRole('tabpanel').getByRole('list').last();
        await expect(rows).toContainText(t.unchecked);
        await expect(rows).toContainText(t.aboveMarket);
        await expect(rows).not.toContainText('MX$0.00');
        await noOverflow(page);
        await shot(page, `${tag}-unchecked-solicitudes-alta`);
      });

      test('market: se lee como antes', async ({ page }) => {
        const form = await openForm(page, locale, 'market');
        await expect(form).toContainText(t.createMarket);
        const rows = page.getByRole('tabpanel').getByRole('list').last();
        await expect(rows).toContainText(t.marketRow);
        await expect(page.getByRole('tabpanel')).not.toContainText(t.unchecked);
        await noOverflow(page);
        await shot(page, `${tag}-market-solicitudes-alta`);
      });

      test('ofertas y acuerdos: «Aceptar» apagado sobre el tope, sobre la oferta o la solicitud, y el tope de hoy', async ({ page }) => {
        const panel = await open(page, locale, 'checked');
        await page.getByRole('tab', { name: t.tabs.offers }).click();
        const high = panel.getByRole('listitem').filter({ hasText: 'Carta de muestra A' });
        await expect(high).toContainText(t.offerPct);
        await expect(high).toContainText(t.offerAboveChecked);
        await expect(high.getByRole('button', { name: t.accept })).toBeDisabled();
        await expect(panel.getByRole('list').first()).not.toContainText(t.market);
        const low = panel.getByRole('listitem').filter({ hasText: 'Carta de muestra B' });
        await expect(low).toContainText(t.requestAbove);
        await expect(low.getByRole('button', { name: t.accept })).toBeDisabled();
        await noOverflow(page);
        await shot(page, `${tag}-checked-ofertas`);

        await page.getByRole('tab', { name: t.tabs.purchases }).click();
        await expect(panel).toContainText(t.capNow);
        await noOverflow(page);
        await shot(page, `${tag}-checked-acuerdos`);
      });

      test('unchecked: la oferta de una solicitud por % está en pausa y «Aceptar» apagado', async ({ page }) => {
        const panel = await open(page, locale, 'unchecked');
        await page.getByRole('tab', { name: t.tabs.offers }).click();
        const low = panel.getByRole('listitem').filter({ hasText: 'Carta de muestra B' });
        await expect(low).toContainText(t.offerPaused);
        await expect(low.getByRole('button', { name: t.accept })).toBeDisabled();
        await noOverflow(page);
        await shot(page, `${tag}-unchecked-ofertas`);
      });

      test('sugeridas: comprobado, sin precio comprobado y referencia al publicar', async ({ page }) => {
        const panel = await open(page, locale, 'checked');
        await page.getByRole('tab', { name: t.tabs.suggestions }).click();
        await panel.getByLabel(t.status).selectOption('');
        const draft = panel.getByRole('listitem').filter({ hasText: 'Carta de muestra A' });
        await expect(draft).toContainText(t.sugChecked);
        await expect(draft).not.toContainText(t.market);
        const published = panel.getByRole('listitem').filter({ hasText: 'Carta de muestra C' });
        await expect(published).toContainText(t.atPublish);
        const unverified = panel.getByRole('listitem').filter({ hasText: 'Carta de muestra B' });
        await expect(unverified).toContainText(t.skipUnverified);
        await expect(unverified.getByRole('button', { name: t.publish, exact: true })).toHaveCount(0);
        await noOverflow(page);
        await shot(page, `${tag}-checked-sugeridas`);
      });
    });
  }
}
