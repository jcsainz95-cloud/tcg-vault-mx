import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §BALL (`docs/API_CONTRACT_BALL.md`; BALL-9, 12, 14, 15): versiones con patrón (Poké Ball, Master Ball…) a 390 px, con
 * los fixtures del build de mocks (`c-ball-noctowl-078`, `photo-mock.ts` con `tcg.mock.pattern=1`, `pattern-review-mock.ts`).
 * Capturas de `docs/mockups/ball-*-390.png` con `BALL_SHOTS=1` (no afectan a la suite).
 */
const MOCK_REASON = 'fixtures de patrón (c-ball-noctowl-078, photo-mock y pattern-review-mock) solo existen en el build de mocks';
const P = (k: string, v?: Record<string, string | number>) => t('es', `admin.photo.${k}`, v);

async function snap(page: Page, name: string) {
  if (!process.env.BALL_SHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `../docs/mockups/ball-${name}-390.png`, fullPage: true });
}

async function fakeCamera(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('tcg.mock.pattern', '1');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext('2d')!;
    const draw = () => {
      ctx.fillStyle = '#e8e4d8';
      ctx.fillRect(0, 0, 640, 480);
      ctx.fillStyle = '#111';
      for (let y = 0; y < 480; y += 8) for (let x = 0; x < 640; x += 8) if (((x * 7 + y * 13 + (x ^ y)) % 5) < 2) ctx.fillRect(x, y, 4, 4);
      requestAnimationFrame(draw);
    };
    draw();
    const stream = canvas.captureStream(15);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => stream.clone() } });
  });
}

test.describe('§BALL · versiones con patrón (móvil 390)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const locale of ['es', 'en'] as const) {
    test(`ficha pública (${locale}): selector con rótulos y precio propio de cada versión, y la Ball se compra`, async ({ page }) => {
      mockOnly(MOCK_REASON);
      await page.goto(`/${locale}/catalog/c-ball-noctowl-078`);
      await expect(page.getByTestId('version-pills')).toBeVisible();
      const labels = await page.getByTestId('version-row-label').allTextContents();
      expect(labels.some((l) => l.startsWith('Poké Ball'))).toBe(true);
      expect(labels.some((l) => l.startsWith('Master Ball'))).toBe(true);
      const poke = page.locator('[data-testid="version-pill"][data-option-key^="en.poke_ball"]');
      const master = page.locator('[data-testid="version-pill"][data-option-key^="en.master_ball"]');
      // Cada versión trae SU precio del servidor (no el del reverse normal): el de la Master Ball es mayor que el de la Poké Ball.
      const cents = async (l: typeof poke) => Number(((await l.getAttribute('aria-label')) ?? '').match(/MX\$([\d,]+\.\d{2})/)?.[1].replace(/,/g, '') ?? 0);
      const [pb, mb, base] = [await cents(poke), await cents(master), await cents(page.locator('[data-testid="version-pill"][data-option-key="en"]'))];
      expect(base).toBeGreaterThan(0);
      expect(pb).toBeGreaterThan(base);
      expect(mb).toBeGreaterThan(pb);
      await master.click();
      await expect(master).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('pattern-badge')).toHaveText('Master Ball');
      await poke.click();
      await expect(page.getByTestId('pattern-badge')).toHaveText('Poké Ball');
      if (locale === 'es') await snap(page, 'ficha');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      // BALL-25: «Ejemplares disponibles» nombra el patrón con el precio de ESA versión y la Ball se compra desde la ficha.
      const row = page.getByTestId('instance-cta').first().locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
      await expect(row).toContainText(/Poké Ball/i);
      const pillPrice = ((await poke.getAttribute('aria-label')) ?? '').match(/MX\$[\d,]+\.\d{2}/)?.[0];
      expect(pillPrice).toBeTruthy();
      await expect(row).toContainText(pillPrice!);
      await page.getByTestId('instance-cta').first().click();
      await expect(page.getByRole('status').filter({ hasText: /\S/ }).first()).toBeVisible();
      const ids = await page.evaluate(() => Object.values(window.localStorage).join('|'));
      expect(ids).toContain('inv-ball-n-pb-en');
      expect(ids).not.toContain('inv-ball-n-en');
    });
  }

  test('alta por foto: carta con patrones exige elegir la versión antes de confirmar; «Reverse normal» también es una elección', async ({ page }) => {
    mockOnly(MOCK_REASON);
    await fakeCamera(page);
    await loginAs(page, 'admin');
    await page.goto('/es/admin/foto');
    await expect(page.getByRole('button', { name: P('camera.shoot') })).toBeEnabled({ timeout: 15_000 });
    await page.getByRole('button', { name: P('camera.shoot') }).click();
    const card = page.getByTestId('shot-card').first();
    await expect(card).toHaveAttribute('data-status', 'ready', { timeout: 10_000 });
    await expect(card.getByTestId('confirm')).toBeDisabled();
    const sel = card.getByLabel(t('es', 'pattern.field'));
    await expect(sel).toHaveValue('');
    await snap(page, 'alta-foto');
    await sel.selectOption('poke_ball');
    await expect(card.getByTestId('market')).toContainText('82.20');
    await expect(card.getByTestId('confirm')).toBeEnabled();
    await card.getByTestId('confirm').click();
    await expect(card).toHaveAttribute('data-status', 'confirmed', { timeout: 10_000 });
    await expect(card.getByText(/INV-\d{6}/)).toHaveCount(1);
  });

  test('revisión de versiones: el dueño reclasifica con confirmación y ve el precio nuevo; el operador no entra', async ({ page }) => {
    mockOnly(MOCK_REASON);
    await loginAs(page, 'admin');
    await page.goto('/es/admin/pattern-review');
    await expect(page.getByTestId('review-row')).toHaveCount(4);
    await expect(page.getByTestId('review-total')).toContainText('4');
    await snap(page, 'revision');
    await page.getByTestId('review-row').first().getByTestId('review-option').first().click();
    await expect(page.getByTestId('review-confirm-body')).toContainText('Poké Ball');
    await page.getByTestId('review-confirm').click();
    await expect(page.getByTestId('review-result')).toContainText('89.00');
    await expect(page.getByTestId('review-row')).toHaveCount(3);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    const op = await page.context().newPage();
    await loginAs(op, 'operator');
    await op.goto('/es/admin/pattern-review');
    await expect(op.getByTestId('review-list')).toHaveCount(0);
    await expect(op.getByText(t('es', 'admin.superAdminGateTitle'))).toBeVisible();
  });
});
