// Genera las imágenes de compartir del Card Show (1200×630) en public/card-show/ a partir de la lista única de fechas.
// Uso, desde frontend/:  node --experimental-strip-types scripts/card-show-og.mjs
// `og.png` (neutra, sin fechas) no se regenera aquí.
// `--experimental-strip-types` (Node 22) deja importar el .ts; su aviso MODULE_TYPELESS_PACKAGE_JSON es esperado.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { CARD_SHOW_EDITIONS, cardShowShare } from '../src/content/card-show-page.ts';

const font = (family, weight, file) => {
  const data = readFileSync(new URL(`../src/app/fonts/${file}`, import.meta.url)).toString('base64');
  return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${data}) format('woff2')}`;
};
const fonts = [
  font('Montserrat', 700, 'montserrat/montserrat-700-latin.woff2'),
  font('Zen Old Mincho', 500, 'zen-old-mincho/zen-old-mincho-latin-500.woff2'),
  font('JetBrains Mono', 500, 'jetbrains-mono/jetbrains-mono-latin.woff2'),
].join('');
// El lockup es el de la plantilla de marca (public/branding/og-tcg-hunt.svg), sin su fondo ni su pie.
const lockup = readFileSync(new URL('../public/branding/og-tcg-hunt.svg', import.meta.url), 'utf8')
  .match(/<g transform[^>]*>([\s\S]*)<\/g>/)[1];

const page = (title, dates) => `<!doctype html><meta charset="utf-8"><style>${fonts}
*{margin:0;padding:0;box-sizing:border-box}
body{width:1200px;height:630px;background:#F4F1EA;color:#1A1A18;position:relative;text-align:center}
.frame{position:absolute;left:40px;top:40px;width:1120px;height:550px;border:3px solid #1A1A18;border-top:14px solid #B31217;display:flex;flex-direction:column;justify-content:center;align-items:center}
svg{display:block;width:288px;height:198px}
h1{font:500 66px/1.2 'Zen Old Mincho';margin-top:6px;white-space:nowrap}
p{font:500 36px/1.5 'JetBrains Mono';white-space:nowrap}
.dates{margin-top:12px}
</style><div class="frame"><svg viewBox="0 0 480 330" fill="none">${lockup}</svg><h1>${title}</h1>
<div class="dates">${dates.map((d) => `<p>${d}</p>`).join('')}</div></div>`;

// CHROMIUM_PATH: para una máquina cuyo Chromium instalado no es el que pide este Playwright.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const edition of CARD_SHOW_EDITIONS) {
  const [title, ...dates] = cardShowShare('TCG HUNT', new Date(`${edition.days[0]}T12:00:00-06:00`)).imageLines;
  await tab.setContent(page(title, dates));
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: new URL(`../public/card-show/${edition.image}`, import.meta.url).pathname });
}
await browser.close();
