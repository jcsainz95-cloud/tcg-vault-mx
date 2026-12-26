import { test, expect, type Page } from '@playwright/test';
import { mockOnly } from './utils/auth';
import { t } from './utils/i18n';
import { fakeAlta } from './utils/alta-lote-server';
import { stubRemoteImages } from './utils/stub-images';

/**
 * §ALTA-LOTE (`API_CONTRACT_ALTA_LOTE.md` §10: criterios 13, 14, 16, 17 y 18, más el recorrido por rol a 1280 y 390).
 * La subida se intercepta en la RED (`utils/alta-lote-server.ts`), que cuenta las piezas creadas.
 */
test.beforeEach(async ({ context }) => {
  mockOnly('el servidor de §ALTA-LOTE es el falso de utils/alta-lote-server (cortes de red a propósito)');
  await stubRemoteImages(context);
});

const L = (key: string, vars?: Record<string, string | number>) => t('es', `admin.lot.${key}`, vars);
const LOT_KEY = 'tcg.altaLote.v1.anon';

const panel = (page: Page) => page.getByRole('complementary', { name: L('yourLot') });
const submit = (page: Page) => page.getByRole('button', { name: /^Subir \d+ piezas?$/ });
const done = (page: Page, n: number) => page.getByRole('heading', { name: n === 1 ? '1 pieza en tu inventario' : `${n} piezas en tu inventario` });

async function addCard(page: Page, name: string, times = 1) {
  const search = page.getByRole('searchbox', { name: L('search') });
  await search.fill(name);
  const tile = page.getByRole('button', { name: new RegExp(`${name}.*En tienda`) }).first();
  for (let i = 0; i < times; i++) await tile.click();
}

/** Deja un lote ya armado en el dispositivo (una sola vez: una recarga no lo pisa). */
async function seedLot(page: Page, lines: { cardId: string; qty: number }[]) {
  await page.context().addInitScript(
    ([key, raw]) => {
      if (!window.sessionStorage.getItem('seeded')) {
        window.localStorage.setItem(key, raw);
        window.sessionStorage.setItem('seeded', '1');
      }
    },
    [
      LOT_KEY,
      JSON.stringify({
        v: 1,
        step: 'revisar',
        lines: lines.map((l, i) => ({
          id: `line-${i}`,
          card: { id: l.cardId, name: `Carta ${i + 1}`, setName: 'Set X', setCode: 'SET', number: String(i + 1), imageSmallUrl: '', availableFinishes: ['holofoil'] },
          versionState: 'set',
          version: { finish: 'holofoil' },
          language: 'en',
          qty: l.qty,
          cost: '10',
          costTouched: true,
          gift: false,
          keepDuplicate: false,
        })),
      }),
    ] as const,
  );
}

test('recorrido del súper-admin a 1280: armar, revisar, subir y «Listo»', async ({ page }) => {
  const fake = await fakeAlta(page);
  await page.goto('/es/admin/m1');
  await page.getByRole('link', { name: t('es', 'admin.inventory.batchAddCta') }).click();
  await expect(page.getByRole('heading', { name: L('title') })).toBeVisible();

  await addCard(page, 'Charizard', 3);
  await addCard(page, 'Eevee');
  await expect(panel(page).getByRole('listitem')).toHaveCount(2);
  await expect(panel(page).getByTestId('line-qty').first()).toHaveText('3');
  const eevee = panel(page).getByRole('listitem', { name: 'Eevee' });
  await expect(eevee.getByRole('combobox', { name: L('version') })).toHaveValue('');
  await expect(panel(page)).toContainText('MX$351.00');

  await panel(page).getByRole('button', { name: 'Revisar 4 piezas' }).click();
  await expect(submit(page)).toBeDisabled();
  await expect(page.getByRole('region', { name: L('checkFirst') })).toContainText('Elige qué versión es: Eevee');
  expect(fake.posts).toHaveLength(0);
  await page.getByRole('region', { name: L('checkFirst') }).getByRole('combobox', { name: L('version') }).selectOption({ label: 'Master Ball' });
  await expect(page.getByTestId('lot-summary')).toContainText('MX$936.00');

  // Recargar conserva el lote; en el dispositivo no hay precio ni sugerido.
  await page.reload();
  await expect(page.getByRole('listitem', { name: 'Charizard' })).toBeVisible();
  const stored = await page.evaluate((key) => window.localStorage.getItem(key), LOT_KEY);
  expect(stored).not.toMatch(/23400|11700|PriceCents|buySuggested/);

  await submit(page).click();
  await expect(done(page, 4)).toBeVisible();
  await expect(page.getByText(L('onSale')).first()).toBeVisible();
  expect(fake.pieces()).toBe(4);
  await page.getByRole('button', { name: L('newLot') }).click();
  await expect(panel(page)).toContainText(L('emptyLot'));
});

test('criterio 16 y operador a 390: una columna, barra inferior, tarjetas en «Revisar», sin precios del servidor', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fake = await fakeAlta(page, { operator: true });
  await page.goto('/es/admin/m1/alta');
  await addCard(page, 'Charizard', 2);
  await expect(panel(page)).toBeHidden();
  const bar = page.getByTestId('lot-bar');
  await expect(bar).toBeInViewport();
  await expect(bar).toContainText('2 piezas');
  await bar.getByRole('button', { name: L('review') }).click();

  const line = page.getByRole('listitem', { name: 'Charizard' });
  await expect(line.getByText(L('costPerPiece'), { exact: true }).first()).toBeVisible();
  await expect(submit(page)).toBeDisabled();
  await line.getByRole('textbox', { name: L('costPerPiece') }).fill('45.50');
  await expect(page.getByTestId('lot-summary')).toContainText('MX$91.00');
  await expect(page.getByTestId('lot-summary')).not.toContainText(L('summarySell'));
  expect(await page.content()).not.toMatch(/MX\$234|MX\$117|MX\$468/);
  // Sin desborde horizontal.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await expect(page.getByTestId('lot-foot')).toBeInViewport();
  await submit(page).click();
  await expect(done(page, 2)).toBeVisible();
  expect(fake.posts[0].items[0]).toMatchObject({ acquisitionCostCents: 4550, qty: 2 });
});

test('criterio 13: respuesta perdida tras el commit + recarga ⇒ N piezas, no 2N', async ({ page }) => {
  const fake = await fakeAlta(page);
  await seedLot(page, [{ cardId: 'c-a', qty: 3 }, { cardId: 'c-b', qty: 2 }]);
  await page.goto('/es/admin/m1/alta');
  await expect(submit(page)).toBeEnabled();
  fake.faults.push('abort-after-commit');
  await submit(page).click();
  await expect(page.getByTestId('lot-foot')).toContainText(L('retrying'));
  await page.reload();
  await expect(done(page, 5)).toBeVisible();
  expect(fake.pieces()).toBe(5);
  expect(new Set(fake.posts.map((p) => p.batchKey)).size).toBe(1);
  expect(fake.gets).toContain(fake.posts[0].batchKey);
});

test('criterio 14: 200 líneas suben por tandas; la línea fallida queda con su motivo y las demás no se reenvían', async ({ page }) => {
  const fake = await fakeAlta(page);
  await seedLot(page, Array.from({ length: 200 }, (_, i) => ({ cardId: `c-${i}`, qty: i % 40 === 0 ? 3 : 1 })));
  await page.goto('/es/admin/m1/alta');
  await expect(submit(page)).toBeEnabled({ timeout: 30_000 });
  fake.faults.push({ failItem: (item) => item.cardId === 'c-7' });
  await submit(page).click();
  await expect(done(page, 209)).toBeVisible({ timeout: 30_000 });
  expect(fake.posts.length).toBeGreaterThanOrEqual(4);
  for (const p of fake.posts) {
    expect(p.items.length).toBeLessThanOrEqual(50);
    expect(p.items.reduce((n, i) => n + i.qty, 0)).toBeLessThanOrEqual(100);
  }
  expect(fake.posts.flatMap((p) => p.items).filter((i) => i.cardId === 'c-7')).toHaveLength(1);
  expect(fake.pieces()).toBe(209);
  await expect(page.getByRole('alert').filter({ hasText: 'Carta 8' })).toContainText('No subió:');
  await expect(page.getByRole('button', { name: L('newLot') })).toHaveCount(0);
});

test('criterio 17: línea de 250 copias con una tanda fallida; corregir y subir ⇒ 250 en total', async ({ page }) => {
  const fake = await fakeAlta(page);
  await seedLot(page, [{ cardId: 'c-a', qty: 250 }]);
  await page.goto('/es/admin/m1/alta');
  await expect(submit(page)).toBeEnabled();
  fake.faults.push(undefined, { failItem: () => true });
  await submit(page).click();
  await expect(done(page, 100)).toBeVisible();
  expect(fake.pieces()).toBe(100);
  await page.getByRole('button', { name: L('fixCard', { name: 'Carta 1' }) }).click();
  await expect(page.getByTestId('line-qty')).toHaveText('150');
  await submit(page).click();
  await expect(done(page, 250)).toBeVisible();
  expect(fake.pieces()).toBe(250);
  expect(fake.posts.map((p) => p.items[0].qty)).toEqual([100, 100, 100, 50]);
});

test('criterio 18: 502 sin sobre mientras el servidor confirma ⇒ N piezas, no 2N (misma llave)', async ({ page }) => {
  const fake = await fakeAlta(page);
  await seedLot(page, [{ cardId: 'c-a', qty: 4 }]);
  await page.goto('/es/admin/m1/alta');
  await expect(submit(page)).toBeEnabled();
  fake.faults.push('gateway-before-commit');
  await submit(page).click();
  await expect(done(page, 4)).toBeVisible();
  expect(fake.pieces()).toBe(4);
  expect(fake.posts).toHaveLength(2);
  expect(fake.posts[1]).toEqual(fake.posts[0]);
});

test('AL-28: dos pestañas comparten el lote y suben a la vez sin duplicar', async ({ page, context }) => {
  const fake = await fakeAlta(page);
  await seedLot(page, Array.from({ length: 120 }, (_, i) => ({ cardId: `c-${i}`, qty: 1 })));
  await page.goto('/es/admin/m1/alta');
  await expect(submit(page)).toBeEnabled({ timeout: 30_000 });
  const other = await context.newPage();
  await other.goto('/es/admin/m1/alta');
  await expect(submit(other)).toBeEnabled({ timeout: 30_000 });
  // La primera pulsación que gane deja a la otra pestaña sin botón (aviso entre pestañas): eso también vale.
  await Promise.all([page, other].map((p) => submit(p).click({ timeout: 3_000 }).catch(() => undefined)));
  await expect(done(page, 120)).toBeVisible({ timeout: 30_000 });
  await expect(done(other, 120)).toBeVisible({ timeout: 30_000 });
  expect(fake.pieces()).toBe(120);
});
