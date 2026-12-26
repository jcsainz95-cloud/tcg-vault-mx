import { test, expect, type Page } from '@playwright/test';
import { t } from './utils/i18n';
import { loginAs, mockOnly } from './utils/auth';

/**
 * §EVIDENCIA-L5 criterio 9: el aviso de «no puede comprobar los precios» y la llegada desde Inicio a la sección,
 * con lo de arriba retrasado (los ajustes tardan ≥ 1 s), es y en, en móvil y escritorio. Solo mocks.
 */
const SETTINGS_DELAY_MS = 1500;
const plain = (s: string) => s.replace(/<\/?strong>/g, '');

async function breakEvidence(page: Page) {
  await page.addInitScript((delay) => {
    // Solo la primera carga: navegar dentro de la app no vuelve a sembrar.
    window.localStorage.setItem('tcg.mock.evidenceHealth', JSON.stringify({ now: true, recordedAt: null }));
    window.localStorage.setItem('tcg.mock.evidenceMode', 'on');
    window.localStorage.setItem('tcg.mock.evidenceStatusError', '1');
    window.localStorage.setItem('tcg.mock.settingsDelayMs', String(delay));
  }, SETTINGS_DELAY_MS);
}

/** La página dejó de crecer: su alto no cambia durante 1.5 s. */
async function settled(page: Page) {
  await page.waitForFunction(
    () => {
      const w = window as unknown as { __h?: number; __since?: number };
      const h = document.documentElement.scrollHeight;
      if (w.__h !== h) {
        w.__h = h;
        w.__since = performance.now();
      }
      return performance.now() - (w.__since ?? 0) > 1500;
    },
    undefined,
    { polling: 100, timeout: 20_000 },
  );
}

/** Entero dentro de la ventana y sin nada encima en sus esquinas de arriba (encabezado fijo). */
async function fullyInView(page: Page, testid: string, tag: string) {
  return page.evaluate(
    ([id, sel]) => {
      const el = document.querySelector(`[data-testid="${id}"] ${sel}`.trim()) as HTMLElement | null;
      if (!el) return 'no existe';
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight || r.left < 0 || r.right > window.innerWidth) {
        return `fuera: top=${Math.round(r.top)} bottom=${Math.round(r.bottom)} right=${Math.round(r.right)}`;
      }
      const hit = document.elementFromPoint(r.left + 2, r.top + 2);
      return hit && el.contains(hit) ? 'entero' : 'tapado';
    },
    [testid, tag],
  );
}

for (const locale of ['es', 'en'] as const) {
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ]) {
    test(`aviso y llegada desde Inicio · ${locale} ${width}px`, async ({ page }) => {
      mockOnly('la falla y el retraso se provocan con interruptores del mock');
      await page.setViewportSize({ width, height });
      await loginAs(page, 'admin');
      await breakEvidence(page);
      await page.goto(`/${locale}/admin`);

      const notice = page.getByTestId('price-evidence-failure');
      const text = plain(t(locale, 'admin.m10.priceEvidence.failure.now'));
      await expect(notice).toHaveText(text);
      await page.getByRole('link', { name: t(locale, 'admin.m10.priceEvidence.failure.link') }).click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/admin/m10#precios-evidencia$`));

      const save = page.getByTestId('price-evidence-mode-save');
      await expect(save).toBeAttached({ timeout: 30_000 });
      await settled(page);

      const section = page.getByTestId('price-evidence-section');
      await expect(section.getByRole('heading', { name: t(locale, 'admin.m10.priceEvidence.title') })).toBeVisible();
      expect(await fullyInView(page, 'price-evidence-section', 'h2')).toBe('entero');
      await expect(notice).toHaveText(text);
      expect(await fullyInView(page, 'price-evidence-section', '[data-testid="price-evidence-failure"]')).toBe('entero');
      // Ni la página ni el texto del aviso se salen a lo ancho.
      expect(
        await page.evaluate(() => {
          const els = [document.documentElement, ...document.querySelectorAll('[data-testid="price-evidence-failure"] *')];
          return els.filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1).map((e) => e.tagName);
        }),
      ).toEqual([]);

      // Tras un gesto del usuario, que lo de arriba crezca ya no reposiciona.
      await page.mouse.move(width / 2, height / 2);
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(400);
      const top = () => section.evaluate((el) => el.getBoundingClientRect().top);
      const before = await top();
      await page.evaluate(() => {
        // Sin el anclaje del navegador, que compensaría el crecimiento por su cuenta.
        document.documentElement.style.overflowAnchor = 'none';
        document.body.style.overflowAnchor = 'none';
        const filler = document.createElement('div');
        filler.style.height = '600px';
        const section = document.getElementById('precios-evidencia')!;
        section.parentElement!.insertBefore(filler, section);
      });
      await page.waitForTimeout(400);
      expect(Math.round((await top()) - before)).toBeGreaterThanOrEqual(600);

      await page.getByTestId('price-evidence-mode-off').check();
      // Con teclado, y con la relectura de ajustes aún sin llegar: la marca queda en lo enviado y con el foco.
      await save.press('Enter');
      await expect(page.getByTestId('price-evidence-confirm')).toBeEnabled();
      await page.getByTestId('price-evidence-confirm').press('Enter');
      await expect(page.getByText(t(locale, 'admin.m10.priceEvidence.saved'))).toBeVisible();
      expect(await page.getByTestId('price-evidence-mode-off').isChecked()).toBe(true);
      await expect(page.getByTestId('price-evidence-mode-off')).toBeFocused();
      await expect(notice).toHaveCount(0);
    });
  }
}
