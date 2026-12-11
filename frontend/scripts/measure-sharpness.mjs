#!/usr/bin/env node
// FT-A9: mide la nitidez (umbral y remuestreo de src/lib/photo/sharpness.ts) sobre un directorio de JPG + verdad.csv.
// Uso: node --experimental-strip-types scripts/measure-sharpness.mjs <dirJpg> <verdad.csv>
// verdad.csv: columnas `archivo` (sin extensión) y `calidad` (buena|borrosa|...). Rutas por argumento, nunca fijas.
// Aproximación de Node: sharp con kernel 'nearest' (el más cercano al canvas de Chromium: 0/28 buenas, 2/12 borrosas; con lanczos3 2/28 buenas con aviso, con linear 11/28). El canvas de Chromium es la medida de referencia (sharpness.ts:6).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { SHARPNESS_THRESHOLD, SHARPNESS_WIDTH, isBlurry, laplacianVariance, toGray } from '../src/lib/photo/sharpness.ts';

const [dir, csv] = process.argv.slice(2);
if (!dir || !csv) {
  console.error('Uso: measure-sharpness.mjs <dirJpg> <verdad.csv>');
  process.exit(2);
}
const rows = readFileSync(csv, 'utf8').trim().split(/\r?\n/);
const head = rows.shift().split(',');
const iFile = head.indexOf('archivo');
const iQ = head.indexOf('calidad');
const stat = {};
for (const line of rows) {
  const c = line.split(',');
  const name = c[iFile];
  const path = [join(dir, `${name}.jpg`), join(dir, name)].find(existsSync);
  if (!path) continue;
  const { data, info } = await sharp(path).rotate().resize({ width: SHARPNESS_WIDTH, kernel: 'nearest' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const v = laplacianVariance(toGray(data, info.width, info.height), info.width, info.height);
  const q = c[iQ];
  (stat[q] ??= { n: 0, warned: 0, min: Infinity, max: 0 });
  const s = stat[q];
  s.n += 1;
  s.warned += isBlurry(v) ? 1 : 0;
  s.min = Math.min(s.min, Math.round(v));
  s.max = Math.max(s.max, Math.round(v));
}
console.log(`umbral ${SHARPNESS_THRESHOLD}, ancho ${SHARPNESS_WIDTH}`);
for (const [q, s] of Object.entries(stat)) console.log(`${q}: ${s.warned}/${s.n} con aviso (rango ${s.min}-${s.max})`);
const good = stat.buena ?? { n: 0, warned: 0 };
console.log(`FT-A9 vinculante buenas con aviso: ${good.warned}/${good.n} ${good.warned === 0 ? 'OK' : 'FALLA'}`);
process.exit(good.warned === 0 ? 0 : 1);
