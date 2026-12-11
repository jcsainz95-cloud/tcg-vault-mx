import { test, expect, type Page } from '@playwright/test';
import { IS_REAL, loginAs } from './utils/auth';

/**
 * §REPORTES-A · RA-12 — las 7 áreas × 1280 y 390 px (N = 14): titular, 4-5 cifras con etiqueta en TEXTO, secciones-pregunta con UNA
 * gráfica (`role=img` + `aria-label`) y la tabla plegada en `<details>`, sin desborde horizontal. Mocks (servidor falso
 * `src/lib/mock/reports-a.ts`); contra el stack real lo mide QA (las cifras dependen del seed).
 * `REPORTES_A_SHOTS=<carpeta>` guarda además las capturas reales `reportes-a-real-<área>-<ancho>.png`.
 */
test.skip(IS_REAL, 'mocks: las cifras dependen del seed');
const AREAS = [
  { id: 'junta', path: '/es/admin/reportes', figures: '[data-testid="figure-grid"] > *', min: 4 },
  { id: 'finanzas', path: '/es/admin/m7', figures: '[data-testid="figure-grid"] > *', min: 4 },
  { id: 'ventas', path: '/es/admin/m9', figures: '[data-testid="figure-grid"] > *', min: 4 },
  { id: 'compras', path: '/es/admin/reportes/compras', figures: '[data-testid="figure-grid"] > *', min: 5 },
  { id: 'inventario', path: '/es/admin/reportes/inventario', figures: '[data-testid="figure-grid"] > *', min: 4 },
  { id: 'operacion', path: '/es/admin/reportes/operacion', figures: '[data-testid="figure-grid"] > *', min: 4 },
  { id: 'marketing', path: '/es/admin/marketing', figures: '[data-testid="mkt-figure"]', min: 4 },
] as const;
const SIZES = [
  { w: 1280, h: 900 },
  { w: 390, h: 844 },
] as const;
const shots = process.env.REPORTES_A_SHOTS;

/**
 * Reloj fijo = mediodía de México (18:00Z, sin horario de verano) del DÍA DE MÉXICO ACTUAL: el servidor de Next calcula «hoy»
 * con el reloj real y el navegador con el fijo; si caen en días distintos (p. ej. a las 00:35 de México) el periodo por
 * defecto sale «no válido». Relativo al huso de México ⇒ no depende de la hora ni del día en que corra.
 */
function noonMx(): string {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  return `${ymd}T18:00:00Z`;
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.animate-pulse:visible')).toHaveCount(0, { timeout: 15_000 });
}

for (const a of AREAS) {
  for (const s of SIZES) {
    test(`RA-12 · ${a.id} a ${s.w} px`, async ({ page }) => {
      await page.setViewportSize({ width: s.w, height: s.h });
      await page.clock.setFixedTime(noonMx());
      await loginAs(page, 'admin');
      await page.goto(a.path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByTestId('report-headline')).toBeVisible();
      await expect(page.getByTestId('headline-main')).not.toBeEmpty();
      await expect(page.locator(a.figures).first()).toBeVisible();
      expect(await page.locator(a.figures).count()).toBeGreaterThanOrEqual(a.min);
      // Nunca solo color: cada cifra con etiqueta lleva su TEXTO.
      for (const l of await page.getByTestId('figure-label').all()) await expect(l).not.toBeEmpty();
      if (a.id !== 'marketing') await expect(page.locator('section[data-testid^="q-"]').first()).toBeVisible();
      await settle(page);
      // Una gráfica por sección-pregunta, anunciada con aria-label; tablas plegadas.
      for (const sec of await page.locator('section[data-testid^="q-"]').all()) {
        expect(await sec.locator('[role="img"]').count()).toBeLessThanOrEqual(1);
      }
      for (const img of await page.locator('[role="img"]').all()) expect(((await img.getAttribute('aria-label')) ?? '').length).toBeGreaterThan(3);
      for (const d of await page.locator('section[data-testid^="q-"] details').all()) expect(await d.getAttribute('open')).toBeNull();
      // Celular: una columna sin desborde.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      if (shots) await page.screenshot({ path: `${shots}/reportes-a-real-${a.id}-${s.w}.png`, fullPage: true });
    });
  }
}

test('foco visible en «Ver tabla» (teclado) y las tablas se abren con su contenido', async ({ page }) => {
  await loginAs(page, 'admin');
  await page.goto('/es/admin/reportes');
  const fold = page.getByTestId('fold-trend');
  await expect(fold).toBeVisible();
  await fold.locator('summary').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const ring = await fold.locator('summary').evaluate((el) => getComputedStyle(el).boxShadow);
  expect(ring).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(fold).toHaveAttribute('open', '');
  await expect(fold.getByTestId('series-table')).toBeVisible();
});

test('ajustes: el súper-admin cambia el tamaño del ranking y la Junta lo respeta', async ({ page }) => {
  await loginAs(page, 'admin');
  await page.goto('/es/admin/reportes/ajustes');
  await page.getByLabel('Tamaño de los rankings').fill('3');
  await page.getByRole('button', { name: 'Guardar ajustes' }).click();
  await expect(page.getByText('Ajustes guardados.')).toBeVisible();
  await page.getByRole('link', { name: 'Junta de dirección' }).first().click(); // navegación del cliente: el servidor falso guarda en memoria
  await expect(page.getByTestId('q-topSets').getByTestId('chart-hbars').locator('li')).toHaveCount(3);
});
