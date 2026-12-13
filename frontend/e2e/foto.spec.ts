import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §FOTO (`docs/API_CONTRACT_FOTO.md`): alta y cotizador desde el celular, a 390 px, con CÁMARA SIMULADA
 * (`getUserMedia` devuelve el `captureStream` de un canvas con un patrón nítido; `window.__blur = true` lo vuelve
 * borroso). El servidor es el falso del build de mocks (`photo-mock.ts`): matched → choose → retake → not_found.
 */
const P = (k: string, v?: Record<string, string | number>) => t('es', `admin.photo.${k}`, v);

async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __blur?: boolean };
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext('2d')!;
    let n = 0;
    const scene = document.createElement('canvas');
    scene.width = 640;
    scene.height = 480;
    const sc = scene.getContext('2d')!;
    sc.fillStyle = '#e8e4d8';
    sc.fillRect(0, 0, 640, 480);
    sc.fillStyle = '#111';
    for (let y = 0; y < 480; y += 8) for (let x = 0; x < 640; x += 8) if (((x * 7 + y * 13 + (x ^ y)) % 5) < 2) sc.fillRect(x, y, 4, 4);
    const draw = () => {
      n += 1;
      ctx.filter = w.__blur ? 'blur(14px)' : 'none';
      ctx.drawImage(scene, 0, 0);
      ctx.filter = 'none';
      ctx.fillStyle = '#b31217';
      ctx.fillRect(n % 600, 10, 4, 4);
      requestAnimationFrame(draw);
    };
    draw();
    const stream = canvas.captureStream(15);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: async () => stream.clone() }, // un stream NUEVO por llamada, como un dispositivo real
    });
  });
}

async function open(page: Page, role: 'admin' | 'operator' = 'admin') {
  await fakeCamera(page);
  await loginAs(page, role);
  await page.goto('/es/admin/foto');
  await expect(page.getByTestId('photo-title')).toHaveText(P('altaTitle'));
  await expect(page.getByRole('button', { name: P('camera.shoot') })).toBeEnabled({ timeout: 15_000 });
}

/** Capturas para `docs/mockups/foto-real-*.png` (solo con `FOTO_SHOTS=1`; no afecta a la suite). */
async function snap(page: Page, name: string) {
  if (!process.env.FOTO_SHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `../docs/mockups/foto-real-${name}-390.png`, fullPage: true });
}

const shoot = (page: Page) => page.getByRole('button', { name: P('camera.shoot') }).click();

test.describe('§FOTO · alta y cotizador (móvil 390, cámara simulada)', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.beforeEach(() => mockOnly('el servidor falso responde por orden de llegada (matched → choose → retake → not_found)'));

  test('alta: ráfaga, +1 copia, elegir 1 de 3 con un toque y confirmar una sola vez; sin desborde', async ({ page }) => {
    await open(page);
    await shoot(page);
    await shoot(page);
    await expect(page.getByTestId('shot-card')).toHaveCount(2);
    await expect(page.getByTestId('photo-count')).toContainText('2');

    const first = page.getByTestId('shot-card').first();
    await expect(first).toHaveAttribute('data-status', 'ready', { timeout: 10_000 });
    await expect(first.getByTestId('quantity')).toHaveText('1');
    await first.getByRole('button', { name: P('fields.plusCopy') }).click();
    await expect(first.getByTestId('quantity')).toHaveText('2');
    await expect(first.getByTestId('market')).toBeVisible(); // súper-admin ve el mercado
    // FT-3: al cambiar la versión se lee `versions[]` (sin multiplicar en el cliente).
    await expect(first.getByTestId('market')).toContainText('1,000');
    await first.getByLabel(P('fields.language')).selectOption('es');
    await expect(first.getByTestId('market')).toContainText('600');
    // ES + Liga: idioma y liga son controles distintos (750 / 525, no 1 000 / 700 de inglés).
    await first.getByLabel(P('fields.leagueLabel')).selectOption('league');
    await expect(first.getByLabel(P('fields.language'))).toHaveValue('es');
    await expect(first.getByTestId('market')).toContainText('750');
    await expect(first.getByLabel(P('fields.cost'))).toHaveValue('525.00');
    await first.getByLabel(P('fields.leagueLabel')).selectOption('none');
    await first.getByLabel(P('fields.language')).selectOption('en');
    await expect(first.getByTestId('market')).toContainText('1,000');

    const second = page.getByTestId('shot-card').nth(1);
    await expect(second).toHaveAttribute('data-status', 'choose', { timeout: 10_000 });
    await expect(second.getByTestId('candidate')).toHaveCount(3);
    await snap(page, 'elegir');
    await second.getByTestId('candidate').nth(1).click();
    await expect(second).toHaveAttribute('data-status', 'ready');

    // Doble toque en «Confirmar» ⇒ una sola pieza.
    const confirm = first.getByTestId('confirm');
    await confirm.dblclick();
    await expect(first).toHaveAttribute('data-status', 'confirmed', { timeout: 10_000 });
    await expect(first.getByText(/INV-\d{6}/)).toHaveCount(1);

    await snap(page, 'alta');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('foto movida: el cliente solo avisa (Repetir / Usar así) y la foto se sube igual', async ({ page }) => {
    await open(page);
    await page.evaluate(() => ((window as unknown as { __blur: boolean }).__blur = true));
    await page.waitForTimeout(400);
    await shoot(page);
    await expect(page.getByRole('alert').filter({ hasText: P('camera.blurry') })).toBeVisible();
    await expect(page.getByTestId('shot-card')).toHaveCount(1);
    await page.getByRole('button', { name: P('camera.blurryRetry') }).click();
    await expect(page.getByTestId('shot-card')).toHaveCount(0);
  });

  test('retake y not_found ofrecen repetir y el buscador a mano', async ({ page }) => {
    await open(page);
    for (let i = 0; i < 4; i += 1) await shoot(page);
    const cards = page.getByTestId('shot-card');
    await expect(cards.nth(2)).toHaveAttribute('data-status', 'retake', { timeout: 15_000 });
    await expect(cards.nth(3)).toHaveAttribute('data-status', 'not_found', { timeout: 15_000 });
    await expect(cards.nth(2).getByRole('button', { name: P('card.retake') })).toBeVisible();
    await expect(cards.nth(3).getByRole('search')).toBeVisible();
  });

  test('sin señal: la foto queda guardada sin precio ni nombre y se procesa sola al volver la red (FT-A8)', async ({ page, context }) => {
    await open(page);
    await context.setOffline(true);
    await shoot(page);
    const card = page.getByTestId('shot-card').first();
    await expect(card).toHaveAttribute('data-status', 'queued', { timeout: 10_000 });
    await expect(card).toContainText(P('status.queued'));
    await expect(card).not.toContainText(/MX\$|Umbreon/);
    await expect(page.getByText(P('offlineBanner'))).toBeVisible();
    await snap(page, 'sin-senal');
    await context.setOffline(false);
    await expect(card).toHaveAttribute('data-status', 'ready', { timeout: 20_000 });
  });

  test('cotizador: solo calculadora, oferta del servidor (59 500 en español), sin compra/vendedor/lote (FT-A11)', async ({ page }) => {
    await open(page);
    await page.getByRole('tab', { name: P('modeQuote') }).click();
    await expect(page.getByTestId('photo-title')).toHaveText(P('quoteTitle'));
    await expect(page.getByTestId('quote-banner')).toHaveText(P('quoteBanner'));
    await shoot(page);
    const card = page.getByTestId('shot-card').first();
    await expect(card).toHaveAttribute('data-status', 'ready', { timeout: 10_000 });
    await expect(page.getByTestId('offer')).toContainText('700'); // inglés: 70 % de 1 000 (lo dice el servidor falso)
    await card.getByLabel(P('fields.language')).selectOption('es');
    await expect(page.getByTestId('offer')).toContainText('595');
    await expect(page.getByTestId('trace')).toBeVisible(); // súper-admin: desglose
    // Ausencia (FT-A11): nada de comprar, vendedor ni lote.
    const body = (await page.locator('main').innerText()).toLowerCase();
    expect(body).not.toMatch(/comprar|vendedor|lote|confirmar/);
    await expect(page.getByTestId('confirm')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /compr|buy/i })).toHaveCount(0);
    await snap(page, 'cotizador');
  });

  test('operador: el cotizador muestra solo la oferta final y el alta no muestra dinero', async ({ page }) => {
    await open(page, 'operator');
    await shoot(page);
    const card = page.getByTestId('shot-card').first();
    await expect(card).toHaveAttribute('data-status', 'ready', { timeout: 10_000 });
    await expect(card.getByTestId('market')).toHaveCount(0);
    await expect(card).toContainText(P('card.costAutomatic'));
    await page.getByRole('tab', { name: P('modeQuote') }).click();
    await shoot(page);
    const q = page.getByTestId('shot-card').first();
    await expect(q).toHaveAttribute('data-status', 'choose', { timeout: 10_000 });
    await q.getByTestId('candidate').first().click();
    await expect(page.getByTestId('offer')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('trace')).toHaveCount(0);
  });

  test('uso y costo: súper-admin lo ve; el operador llega al candado', async ({ page }) => {
    await loginAs(page, 'admin');
    await page.goto('/es/admin/foto/uso');
    await expect(page.getByTestId('usage-total')).toBeVisible();
    await loginAs(page, 'operator');
    await page.goto('/es/admin/foto/uso');
    await expect(page.getByTestId('usage-total')).toHaveCount(0);
  });

  // ── §FOTO-STOCK (`docs/API_CONTRACT_FOTO_STOCK.md`): «En tienda N de 10», aviso del cotizador y diálogo del alta ──
  // Fixture de `photo-mock.ts`: Umbreon con 8 en tienda (5 ES + 3 EN). `tcg.mock.stock` = `'full'` (10) | `'null'` (conteo caído).
  // `FOTO_STOCK_SHOT=1` escribe `docs/mockups/foto-stock-390.png`.
  const stockMode = (page: Page, mode: string) => page.addInitScript((m) => window.localStorage.setItem('tcg.mock.stock', m), mode);
  const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  async function altaOverCap(page: Page, shotPath?: string) {
    await open(page, 'operator');
    await shoot(page);
    const line = page.getByTestId('stock-line');
    await expect(line).toContainText('En tienda 8 de 10');
    await line.click();
    await expect(page.getByTestId('stock-breakdown')).toContainText('ES');
    const plus = page.getByRole('button', { name: P('fields.plusCopy') });
    await plus.click();
    await plus.click();
    await expect(page.getByTestId('stock-warning')).toHaveText('Ya tienes 8; con estas 3 pasarías de 10');
    await expect(page.getByTestId('stock').first()).not.toContainText('MX$');
    await noOverflow(page);
    await page.getByTestId('confirm').click();
    await expect(page.getByTestId('over-cap-text')).toHaveText('Ya tienes 8; con estas 3 pasarías de 10');
    await noOverflow(page);
    if (shotPath && process.env.FOTO_STOCK_SHOT) await page.screenshot({ path: shotPath });
    await page.getByTestId('over-cap-no').click();
    await expect(page.getByTestId('over-cap-dialog')).toHaveCount(0);
    await page.getByTestId('confirm').click();
    await page.getByTestId('over-cap-yes').click();
    await expect(page.getByText(/INV-\d+/).first()).toBeVisible();
  }

  test('stock · alta (operador, 390): línea 8 de 10, desglose, diálogo al pasar el tope, sin dinero ni desborde', async ({ page }) => {
    await altaOverCap(page, '../docs/mockups/foto-stock-390.png');
  });

  test('stock · cotizador: con el tope lleno avisa y la oferta sigue ahí, sin botón de compra', async ({ page }) => {
    await stockMode(page, 'full');
    await open(page, 'operator');
    await page.getByRole('tab', { name: P('modeQuote') }).click();
    await shoot(page);
    await expect(page.getByTestId('offer')).toBeVisible();
    await expect(page.getByTestId('stock-warning')).toHaveText('Ya tienes 10; con esta pasarías de 10');
    await expect(page.getByTestId('confirm')).toHaveCount(0);
    await noOverflow(page);
  });

  test('stock · conteo caído: «No se pudo contar» y el alta pide la misma confirmación', async ({ page }) => {
    await stockMode(page, 'null');
    await open(page, 'operator');
    await shoot(page);
    await expect(page.getByTestId('stock-unknown')).toContainText('No se pudo contar');
    await page.getByTestId('confirm').click();
    await expect(page.getByTestId('over-cap-dialog')).toBeVisible();
    await noOverflow(page);
  });

  test('stock · ajuste del tope: el súper-admin lo edita entre 1 y 1000', async ({ page }) => {
    await loginAs(page, 'admin');
    await page.goto('/es/admin/foto/settings');
    const input = page.getByLabel(t('es', 'admin.photo.stock.maxLabel'));
    await expect(input).toHaveValue('10');
    await input.fill('0');
    await expect(page.getByTestId('settings-save')).toBeDisabled();
    await input.fill('12');
    await page.getByTestId('settings-save').click();
    await expect(page.getByTestId('settings-saved')).toBeVisible();
    await noOverflow(page);
  });

  test.describe('stock · FS-11 a 375 px', () => {
    test.use({ viewport: { width: 375, height: 812 } });
    test('alta con diálogo sin desbordes', async ({ page }) => {
      await altaOverCap(page);
    });
  });
});
