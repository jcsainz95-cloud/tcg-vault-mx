import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { loginAs, mockOnly } from './utils/auth';
import { t, LOCALES, type Locale } from './utils/i18n';
import { stubRemoteImages } from './utils/stub-images';

/**
 * §CONSOLAS-ANCLA (`docs/API_CONTRACT_CONSOLAS_ANCLA.md`): criterios 6, 14 y 16 en el navegador, es/en a 390 y 1280,
 * usando solo lo que dice la pantalla. «Sin precio comprobado» lo enciende el simulador con `tcg.mock.noAnchor`.
 * Capturas solo con `CONSOLAS_SHOTS_DIR` (no afectan a la suite).
 */
test.beforeEach(async ({ context }) => {
  mockOnly('las señales de «sin precio comprobado» las enciende una perilla del simulador (`tcg.mock.noAnchor`)');
  await stubRemoteImages(context);
  await context.addInitScript(() => window.localStorage.setItem('tcg.mock.noAnchor', '*'));
});

async function snap(page: Page, name: string, locale: Locale, width: number) {
  const dir = process.env.CONSOLAS_SHOTS_DIR;
  if (dir) await page.screenshot({ path: path.join(dir, `${name}-${locale}-${width}.png`), fullPage: false });
}

async function openBinder(page: Page, locale: Locale) {
  await loginAs(page, 'admin');
  await page.goto(`/${locale}/admin/m1`);
  await page.getByLabel(t(locale, 'masterSet.searchSet')).fill('Surging Sparks');
  await page.getByRole('button', { name: /Surging Sparks/ }).first().click();
  const grid = page.getByRole('list', { name: t(locale, 'masterSet.binderGridLabel') });
  await expect(grid).toBeVisible();
  return grid;
}

async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext('2d')!;
    let n = 0;
    const draw = () => {
      n += 1;
      ctx.fillStyle = '#e8e4d8';
      ctx.fillRect(0, 0, 640, 480);
      ctx.fillStyle = '#111';
      for (let y = 0; y < 480; y += 8) for (let x = 0; x < 640; x += 8) if ((x * 7 + y * 13 + (x ^ y)) % 5 < 2) ctx.fillRect(x, y, 4, 4);
      ctx.fillStyle = '#b31217';
      ctx.fillRect(n % 600, 10, 4, 4);
      requestAnimationFrame(draw);
    };
    draw();
    const stream = canvas.captureStream(15);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => stream.clone() } });
  });
}

const LOT_KEY = 'tcg.altaLote.v1.anon';
async function seedLot(page: Page) {
  const line = {
    id: 'line-0',
    card: { id: 'c-pikachu-ir', name: 'Pikachu ex', setName: 'Surging Sparks', setCode: 'SSP', number: '238', imageSmallUrl: '', availableFinishes: ['holofoil'] },
    versionState: 'set',
    version: { finish: 'holofoil' },
    language: 'en',
    qty: 1,
    cost: '',
    costTouched: false,
    gift: false,
    keepDuplicate: false,
  };
  await page.context().addInitScript(
    ([key, raw]) => {
      if (!window.sessionStorage.getItem('seeded')) {
        window.localStorage.setItem(key, raw);
        window.sessionStorage.setItem('seeded', '1');
      }
    },
    [LOT_KEY, JSON.stringify({ v: 1, step: 'revisar', lines: [line] })] as const,
  );
}

for (const locale of LOCALES) {
  for (const width of [390, 1280]) {
    test.describe(`§CONSOLAS-ANCLA · ${locale} · ${width}`, () => {
      test.use({ viewport: { width, height: 900 } });

      test('binder y «Comprar» (criterio 6): en pausa, vacío con su frase, no guarda sin monto; 550 ⇒ 55000', async ({ page }) => {
        const grid = await openBinder(page, locale);
        const tile = grid.getByRole('button', { name: /Pikachu ex/ }).first();
        await expect(tile.getByText(t(locale, 'admin.bounty.paused'), { exact: true })).toBeVisible();
        await tile.scrollIntoViewIfNeeded();
        await snap(page, 'binder-bounty-en-pausa', locale, width);
        await tile.click();
        const drawer = page.getByRole('dialog', { name: /Pikachu ex/ });
        await expect(drawer).toBeVisible();
        const add = drawer.getByRole('button', { name: t(locale, 'admin.drawer.addQuick') });
        await expect(add).toBeVisible();
        await expect(drawer.getByText(t(locale, 'admin.drawer.noPieces')).or(drawer.getByTestId('piece-version').first())).toBeVisible();
        if ((await add.getAttribute('aria-expanded')) !== 'true') await add.click();
        const panel = drawer.getByRole('region', { name: t(locale, 'admin.quickAdd.title') });
        await expect(panel.getByTestId('ids-price')).toBeVisible();
        const price = panel.locator('input[inputmode="decimal"]');
        await expect(price).toHaveValue('');
        await expect(panel.getByText(t(locale, 'admin.lot.noVerifiedPrice'))).toBeVisible();
        const cta = panel.getByRole('button', { name: t(locale, 'admin.quickAdd.cta') });
        await expect(cta).toBeDisabled();
        await price.scrollIntoViewIfNeeded();
        await snap(page, 'comprar-vacio', locale, width);
        await price.fill('550');
        await expect(cta).toBeEnabled();
        await cta.click();
        await expect
          .poll(() => page.evaluate(() => (globalThis as { __thMockLastBatchRequest?: { items: { acquisitionCostCents?: number }[] } }).__thMockLastBatchRequest?.items[0]?.acquisitionCostCents))
          .toBe(55000);
      });

      test('«Alta por lote», súper-admin (criterio 14): vacío, «falta», nota y «Subir» apagado; 400 ⇒ 40000', async ({ page }) => {
        await seedLot(page);
        await page.goto(`/${locale}/admin/m1/alta`);
        const cost = page.getByRole('textbox', { name: t(locale, 'admin.lot.costPerPiece') });
        const note = page.getByText(t(locale, 'admin.lot.noVerifiedPrice'));
        const submit = page.getByRole('button', { name: /^(Subir|Upload) \d+ (pieza|piece)s?$/ });
        await expect(note).toBeVisible();
        await expect(cost).toHaveValue('');
        await expect(page.getByText(t(locale, 'admin.lot.missing'), { exact: true })).toBeVisible();
        await expect(submit).toBeDisabled();
        await note.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await snap(page, 'alta-por-lote-superadmin', locale, width);
        await cost.fill('400');
        await cost.blur();
        await expect(submit).toBeEnabled();
        await submit.click();
        await expect
          .poll(() => page.evaluate(() => (globalThis as { __thMockLastAltaBatch?: { items: { acquisitionCostCents?: number }[] } }).__thMockLastAltaBatch?.items[0]?.acquisitionCostCents))
          .toBe(40000);
      });

      test('«Alta por lote», operador (criterio 14): igual que hoy y sin nota', async ({ page }) => {
        await page.context().addInitScript(() => window.localStorage.setItem('tcg.role', 'vault_operator'));
        await seedLot(page);
        await page.goto(`/${locale}/admin/m1/alta`);
        const cost = page.getByRole('textbox', { name: t(locale, 'admin.lot.costPerPiece') });
        await expect(page.getByText(t(locale, 'admin.lot.missing'), { exact: true })).toBeVisible();
        await expect(cost).toHaveValue('');
        await expect(page.getByText(t(locale, 'admin.lot.noVerifiedPrice'))).toHaveCount(0);
        await cost.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await snap(page, 'alta-por-lote-operador', locale, width);
      });

      test('foto, súper-admin (criterio 16): con mercado y sin precio comprobado no confirma sin teclear el costo', async ({ page }) => {
        await fakeCamera(page);
        await loginAs(page, 'admin');
        await page.goto(`/${locale}/admin/foto`);
        const shoot = page.getByRole('button', { name: t(locale, 'admin.photo.camera.shoot') });
        await expect(shoot).toBeEnabled({ timeout: 15_000 });
        await shoot.click();
        const card = page.getByTestId('shot-card').first();
        await expect(card).toHaveAttribute('data-status', 'ready', { timeout: 10_000 });
        await expect(card.getByTestId('market')).toBeVisible();
        await expect(card.getByText(t(locale, 'admin.photo.card.noVerifiedOwner'))).toBeVisible();
        const cost = card.getByLabel(t(locale, 'admin.photo.fields.cost'));
        await expect(cost).toHaveValue('');
        await expect(card.getByTestId('confirm')).toBeDisabled();
        await card.getByTestId('no-verified').scrollIntoViewIfNeeded();
        await snap(page, 'foto-superadmin-sin-precio', locale, width);
        await cost.fill('400');
        await card.getByTestId('confirm').click();
        await expect(card.getByRole('status')).toContainText('INV-');
      });
    });
  }
}

test.describe('§CONSOLAS-ANCLA · Bounties', () => {
  for (const locale of LOCALES) {
    for (const width of [390, 1280]) {
      test(`grupo de atención con «EN PAUSA» · ${locale} · ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await loginAs(page, 'admin');
        await page.goto(`/${locale}/admin/m2/bounties`);
        const state = page.getByText(t(locale, 'admin.m2.bounties.state.en_pausa'), { exact: true }).first();
        await expect(state).toBeVisible();
        await expect(state).toHaveAttribute('aria-label', t(locale, 'admin.m2.bounties.state.en_pausaAria'));
        await expect(page.getByRole('button', { name: new RegExp(`^${t(locale, 'admin.m2.bounties.counts.en_pausa', { count: '\\d+' })}$`) })).toBeVisible();
        // «Tras construir», criterios 17 a 19: cabecera sin punto medio, frase del grupo y «el bounty no paga» por fila.
        const header = page.getByRole('rowheader', { name: new RegExp(t(locale, 'admin.m2.bounties.group.attention')) });
        await expect(header).toContainText(new RegExp(`· ${t(locale, 'admin.m2.bounties.group.en_pausa', { count: '\\d+' })}`));
        await expect(header).toContainText(t(locale, 'admin.m2.bounties.group.attentionHintPaused'));
        const rows = page.getByRole('row');
        const pausedRows = rows.filter({ has: page.getByText(t(locale, 'admin.m2.bounties.state.en_pausa'), { exact: true }) });
        const notPaying = page.getByText(t(locale, 'admin.m2.bounties.row.payoutPaused'), { exact: true });
        await expect(notPaying).toHaveCount(await pausedRows.count());
        for (const row of await pausedRows.all()) {
          await expect(row.getByText(t(locale, 'admin.m2.bounties.row.payoutPaused'), { exact: true })).toBeVisible();
          const price = row.getByText(/MX\$[\d,]+\.\d{2}/).first();
          await expect(price).toBeVisible();
          // «Debajo», no al lado: la línea empieza donde el precio ya terminó, también en la tarjeta de 390.
          const priceBox = (await price.boundingBox())!;
          const lineBox = (await row.getByText(t(locale, 'admin.m2.bounties.row.payoutPaused'), { exact: true }).boundingBox())!;
          expect(lineBox.y).toBeGreaterThanOrEqual(priceBox.y + priceBox.height - 1);
        }
        await header.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await snap(page, 'bounties-en-pausa', locale, width);
      });
    }
  }
});
