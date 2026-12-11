import type { Page } from '@playwright/test';

/** §REPORTES-A: las tablas de siempre van plegadas en `<details>` («Ver tabla»). Las pruebas que miden su contenido las abren primero. */
export async function openFolds(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle'); // los pliegues de datos nacen cuando llega la respuesta
  await page.locator('details').evaluateAll((els) => els.forEach((e) => ((e as HTMLDetailsElement).open = true)));
}
