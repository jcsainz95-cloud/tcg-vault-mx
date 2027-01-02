import { expect, test, type Page } from '@playwright/test';
import { SITE_NOTICE_STORAGE_KEY } from '../src/lib/site-notice';
import { IS_REAL } from './utils/auth';

/**
 * §REPORTES-TABLERO — las 7 pantallas a 390 y 1280 con el servidor falso (`lib/api/reports-dashboard-mock.ts`).
 * Escenarios: `localStorage['tcg.mock.dashboard']` = `young` · `empty` · `noga4`; operador con `tcg.role`.
 * Las fechas son relativas a HOY (sin reloj falso: el servidor de Next pinta con el suyo).
 */
test.skip(IS_REAL, 'usa los escenarios del servidor falso');

const SCREENS = [
  ['resumen', 'reportes'],
  ['finanzas', 'm7'],
  ['ventas', 'm9'],
  ['compras', 'reportes/compras'],
  ['inventario', 'reportes/inventario'],
  ['operacion', 'reportes/operacion'],
  ['marketing', 'marketing'],
] as const;

const todayMx = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
function monthBack(n: number): string {
  const [y, m] = todayMx().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7);
}
const lastDay = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);

async function seed(page: Page, values: Record<string, string>) {
  await page.addInitScript(
    ([entries, notice]) => {
      window.localStorage.setItem(notice as string, '1');
      for (const [k, v] of Object.entries(entries as Record<string, string>)) window.localStorage.setItem(k, v);
    },
    [values, SITE_NOTICE_STORAGE_KEY] as const,
  );
}

async function open(page: Page, path: string, search = '') {
  await page.goto(`/es/admin/${path}${search}`);
  await expect(page.getByTestId('kpis')).toBeVisible();
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const monthButton = (page: Page, ym: string) => page.getByTestId('strip').locator(`[data-month="${ym}"]`);

for (const width of [390, 1280]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: width < 600 ? 844 : 900 }, hasTouch: width < 600, isMobile: width < 600 });

    for (const [name, path] of SCREENS) {
      test(`${name}: carga, sin desborde, sin errores y con controles de 44 px`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await seed(page, {});
        await open(page, path);
        await expect(page.getByTestId('time-strip')).toBeVisible();
        await expect(page.getByTestId('export-button')).toBeVisible();
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        for (const id of ['preset-1', 'preset-12', 'preset-all', 'export-button']) {
          const box = (await page.getByTestId(id).boundingBox())!;
          expect(box.height, id).toBeGreaterThanOrEqual(44);
        }
        expect(errors).toEqual([]);
      });

      test(`${name}: tocar un mes cambia el periodo y viaja en la URL`, async ({ page }) => {
        await seed(page, {});
        await open(page, path);
        const ym = monthBack(2);
        await monthButton(page, ym).click();
        await expect(page).toHaveURL(new RegExp(`from=${ym}-01&to=${lastDay(ym)}`));
        await expect(monthButton(page, ym)).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('kpis')).toBeVisible();
        expect(await overflow(page)).toBeLessThanOrEqual(0);
      });
    }

    test('arrastrar sobre la tira elige un rango; las flechas lo recorren', async ({ page }) => {
      await seed(page, {});
      await open(page, 'm7');
      const a = (await monthButton(page, monthBack(4)).boundingBox())!;
      const b = (await monthButton(page, monthBack(2)).boundingBox())!;
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
      await page.mouse.up();
      await expect(page).toHaveURL(new RegExp(`from=${monthBack(4)}-01&to=${lastDay(monthBack(2))}`));
      await page.getByTestId('time-strip').locator('.dash-now button').first().click();
      await expect(page).toHaveURL(new RegExp(`from=${monthBack(7)}-01&to=${lastDay(monthBack(5))}`));
    });

    test('filtrar por línea redibuja, se ve la etiqueta y se quita', async ({ page }) => {
      await seed(page, {});
      await open(page, 'reportes');
      const before = await page.getByTestId('kpi-netSales').innerText();
      await page.getByTestId('multiple-sealed').click();
      await expect(page).toHaveURL(/line=sealed/);
      await expect(page.getByTestId('chips')).toBeVisible();
      await expect(page.getByTestId('kpi-netSales')).not.toHaveText(before, { useInnerText: true });
      await page.getByTestId('chips').getByRole('button').click();
      await expect(page).not.toHaveURL(/line=/);
    });

    test('exportar otro periodo baja el archivo y no mueve la pantalla', async ({ page }) => {
      await seed(page, {});
      await open(page, 'm7');
      const url = page.url();
      const label = await page.getByTestId('period-label').innerText();
      await page.getByTestId('export-button').click();
      await expect(page.getByTestId('export-sheet')).toBeVisible();
      await page.getByTestId('export-period').selectOption('lastMonth');
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-run').click()]);
      expect(download.suggestedFilename()).toContain(monthBack(1));
      expect(page.url()).toBe(url);
      await expect(page.getByTestId('period-label')).toHaveText(label);
    });

    test('tienda vacía: las 7 pantallas lo dicen sin cifras rotas', async ({ page }) => {
      await seed(page, { 'tcg.mock.dashboard': 'empty' });
      for (const [, path] of SCREENS) {
        await open(page, path);
        await expect(page.locator('main')).not.toContainText(/NaN|Infinity|undefined|admin\.dash/);
        expect(await overflow(page), path).toBeLessThanOrEqual(0);
      }
    });

    test('tienda joven: la tira solo ofrece los meses que hay', async ({ page }) => {
      await seed(page, { 'tcg.mock.dashboard': 'young' });
      for (const [, path] of SCREENS) {
        await open(page, path);
        expect(await page.getByTestId('strip').locator('[data-month]').count(), path).toBeLessThanOrEqual(4);
        await expect(page.locator('main')).not.toContainText(/NaN|Infinity|undefined|admin\.dash/);
        expect(await overflow(page), path).toBeLessThanOrEqual(0);
      }
    });

    test('operador: Resumen en colas, Inventario y Operación en unidades, ni un importe', async ({ page }) => {
      await seed(page, { 'tcg.role': 'vault_operator' });
      await page.goto('/es/admin/reportes');
      await expect(page.getByTestId('today-queues')).toBeVisible();
      await expect(page.getByTestId('kpis')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText(/\$\s?\d/);
      for (const path of ['reportes/inventario', 'reportes/operacion']) {
        await open(page, path);
        await expect(page.locator('main'), path).not.toContainText(/\$\s?\d/);
        expect(await overflow(page), path).toBeLessThanOrEqual(0);
      }
      await page.goto('/es/admin/m7');
      await expect(page.getByTestId('time-strip')).toHaveCount(0);
    });

    test('marketing sin datos de visitas: lo dice y no inventa ceros', async ({ page }) => {
      await seed(page, { 'tcg.mock.dashboard': 'noga4' });
      await open(page, 'marketing');
      await expect(page.getByTestId('lead')).toContainText('Sin datos de visitas');
      await expect(page.getByTestId('card-funnel')).toContainText(/visitas/i);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });

    test('en inglés no quedan textos en español ni claves sin traducir', async ({ page }) => {
      await seed(page, {});
      for (const [, path] of SCREENS) {
        await page.goto(`/en/admin/${path}`);
        await expect(page.getByTestId('kpis')).toBeVisible();
        await expect(page.locator('main'), path).not.toContainText(/admin\.dash|Vendiste|Ventas netas/);
        expect(await overflow(page), path).toBeLessThanOrEqual(0);
      }
    });
  });
}
