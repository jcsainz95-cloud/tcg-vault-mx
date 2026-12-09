import { expect, test } from '@playwright/test';

/**
 * §13 (ruta/accesibilidad/CSP) del Card Show, contra el ARTEFACTO CONSTRUIDO (API_CONTRACT
 * §CARDSHOW.2/.14, ARCHITECTURE §4.CARDSHOW.a). Complementa a los unitarios de componente
 * (`src/app/card-show/**`).
 *
 * Se corre en modo mocks (sin backend): la página pinta su estado neutro sin `GET /card-show/page`; el formulario
 * «Avísame del próximo» y las 4 etapas se prueban en los unitarios con la API mockeada.
 */

const UTM = 'utm_source=instagram&utm_medium=bio&utm_campaign=cardshow-dic26';

test.describe('Card Show · ruta fuera del i18n', () => {
  test('GET /card-show?utm… ⇒ 200 directo, sin 307 ni Set-Cookie NEXT_LOCALE, query intacta', async ({ request }) => {
    const res = await request.get(`/card-show?${UTM}`, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.url()).toContain(`/card-show?${UTM}`); // sin redirect, query intacta
    const setCookie = res.headers()['set-cookie'] ?? '';
    expect(setCookie).not.toMatch(/NEXT_LOCALE/);
    const body = await res.text();
    expect(body).toContain('<link rel="canonical" href="https://tcghunt.mx/card-show"/>');
    expect(body).toMatch(/<html[^>]*lang="es-MX"/);
  });

  test('ningún redirect de locale: /es/card-show NO es el canónico', async ({ page }) => {
    await page.goto(`/card-show?${UTM}`);
    expect(new URL(page.url()).pathname).toBe('/card-show');
  });
});

test.describe('Card Show · CSP sin Turnstile (§CARDSHOW.14)', () => {
  test('la CSP de la landing no trae challenges.cloudflare.com ni origen nuevo', async ({ request }) => {
    const res = await request.get('/card-show', { maxRedirects: 0 });
    const csp = (res.headers()['content-security-policy-report-only'] ?? res.headers()['content-security-policy'] ?? '');
    expect(csp).not.toContain('challenges.cloudflare.com');
    expect(csp).not.toContain('turnstile');
  });
});

test.describe('Card Show · página sin JS y sin evento (§CARDSHOW-EVENTOS E2)', () => {
  test.use({ javaScriptEnabled: false });

  test('con JS deshabilitado el hero se pinta; sin evento sigue indexable, sin JSON-LD de evento ni enlace wa.me', async ({ page }) => {
    // Modo mocks = sin backend ⇒ `GET /card-show/page` no responde ⇒ página neutra «Muy pronto» (nunca un error).
    await page.goto('/card-show');
    await expect(page.getByRole('heading', { level: 1, name: 'Card Show' })).toBeVisible();
    const html = await page.content();
    expect(html).not.toMatch(/"@type":"Event"/);
    expect(html).not.toContain('wa.me');
    expect(html).not.toMatch(/<meta name="robots" content="[^"]*noindex/);
  });
});

test.describe('Card Show · prefers-reduced-motion', () => {
  // `reducedMotion` es opción del CONTEXTO del navegador (no opción de test directa en Playwright
  // 1.56): se pasa vía `contextOptions` (BrowserContextOptions).
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('con reduced-motion las animaciones quedan neutralizadas (globals.css)', async ({ page }) => {
    await page.goto('/card-show');
    // La regla global pone animation/transition-duration ~0 bajo reduced-motion: se comprueba en un
    // elemento de prueba con animación para no depender de que la landing tenga una.
    const duration = await page.evaluate(() => {
      const el = document.createElement('div');
      el.className = 'animate-spin';
      document.body.appendChild(el);
      const d = getComputedStyle(el).animationDuration;
      el.remove();
      return d;
    });
    expect(['0s', '0.001ms', '1e-06s']).toContain(duration);
  });
});
