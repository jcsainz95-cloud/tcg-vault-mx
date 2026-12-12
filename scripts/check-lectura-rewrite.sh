#!/usr/bin/env bash
#
# check-lectura-rewrite.sh — §LECTURA §4 opción A (API_CONTRACT_LECTURA, LEC-16)   · devops
# =============================================================================
# El asistente del dueño llega a la API de solo lectura por `https://tcghunt.mx/api/lectura/*` (Vercel hace de
# proxy). Este candado lee `frontend/next.config.mjs` POR CONDUCTA (lo importa y usa el matcher de Next) y exige:
#   1. UN solo rewrite en todo el sitio: `/api/lectura/:path*` → `<NEXT_PUBLIC_API_BASE_URL>/lectura/:path*`.
#      El destino sale de la variable (nada de host escrito a mano) ⇒ con dos valores distintos, dos destinos.
#   2. Empatan `/api/lectura/ventas|finanzas|mas-vendido`; NO empatan `/api/v1/health`, `/api/lecturax`,
#      `/api/admin/lectura/tokens`, `/es/api/lectura/ventas` (el resto de `/api/*` sigue en 404).
#   3. `headers()` manda `Cache-Control: no-store` para `/api/lectura/ventas`.
#   4. `production` con destino `http://` ⇒ el build FALLA (el token no viaja en claro); `preview` ⇒ sin rewrite.
#   5. El `matcher` del middleware excluye `/api/lectura/ventas` (ni locale ni CSP con nonce lo reescriben).
#   6. Ni `tcghunt.mx` ni `railway.app` aparecen escritos en `next.config.mjs`.
# rc 0 verde · rc 1 rojo (dice cuál) · rc 2 no se pudo medir (sin node_modules, etc.).
# Uso: ./scripts/check-lectura-rewrite.sh [<dir-frontend>]   (el canario pasa una copia mutada)
# =============================================================================
set -uo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FE="${1:-$ROOT_DIR/frontend}"
[ -f "$FE/next.config.mjs" ] || { echo "rc 2: no existe $FE/next.config.mjs"; exit 2; }
[ -d "$FE/node_modules/next" ] || { echo "rc 2: falta $FE/node_modules (npm ci en frontend)"; exit 2; }
[ -f "$FE/src/middleware.ts" ] || { echo "rc 2: no existe $FE/src/middleware.ts"; exit 2; }

# Solo código: se descartan las líneas de comentario (`//`, `/*`, ` *`), que pueden citar el host para explicar.
if grep -nE 'tcghunt\.mx|railway\.app' "$FE/next.config.mjs" | grep -vE '^[0-9]+:[[:space:]]*(//|/\*|\*)'; then
  echo "ROJO 6: host escrito a mano en next.config.mjs (el destino sale de NEXT_PUBLIC_API_BASE_URL)"; exit 1
fi

FE="$FE" node --input-type=module - <<'NODE'
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const FE = process.env.FE;
const require = createRequire(`${FE}/package.json`);
const { getPathMatch } = require('next/dist/shared/lib/router/utils/path-match');
const bad = [];
const rojo = (n, m) => bad.push(`ROJO ${n}: ${m}`);
let mod;
try {
  mod = await import(pathToFileURL(`${FE}/next.config.mjs`).href + `?t=${Date.now()}`);
} catch (e) {
  console.log(`rc 2: next.config.mjs no se pudo importar: ${e.message}`);
  process.exit(2);
}
const cfg = mod.default;
const { lecturaRewrites } = mod;
if (typeof lecturaRewrites !== 'function') rojo(1, 'next.config.mjs no exporta lecturaRewrites');
if (typeof cfg.rewrites !== 'function') rojo(1, 'next.config no define rewrites()');
else {
  const r = await cfg.rewrites();
  const list = Array.isArray(r) ? r : [...(r.beforeFiles ?? []), ...(r.afterFiles ?? []), ...(r.fallback ?? [])];
  if (list.length !== 1) rojo(1, `hay ${list.length} rewrites; se espera exactamente 1 (/api/lectura/:path*)`);
  const base = (process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3001/api/v1').trim().replace(/\/+$/, '');
  const one = list[0] ?? {};
  if (one.source !== '/api/lectura/:path*') rojo(1, `source=${one.source}`);
  if (one.destination !== `${base}/lectura/:path*`) rojo(1, `destination=${one.destination}, esperaba ${base}/lectura/:path*`);
  if (one.has || one.missing || one.basePath === false || one.locale === false) rojo(1, 'el rewrite lleva condiciones inesperadas');
  const m = getPathMatch(one.source ?? '/__nada__');
  for (const p of ['/api/lectura/ventas', '/api/lectura/finanzas', '/api/lectura/mas-vendido'])
    if (!m(p)) rojo(2, `${p} no empata`);
  for (const p of ['/api/v1/health', '/api/lecturax', '/api/admin/lectura/tokens', '/es/api/lectura/ventas', '/api/v1/lectura/ventas'])
    if (m(p)) rojo(2, `${p} empata y no debe`);
}
if (typeof lecturaRewrites === 'function') {
  const A = lecturaRewrites({ NEXT_PUBLIC_API_BASE_URL: 'https://a.example/api/v1' })[0]?.destination;
  const B = lecturaRewrites({ NEXT_PUBLIC_API_BASE_URL: 'https://b.example/api/v1/' })[0]?.destination;
  if (A !== 'https://a.example/api/v1/lectura/:path*' || B !== 'https://b.example/api/v1/lectura/:path*')
    rojo(1, `el destino no sigue a la variable (A=${A}, B=${B})`);
  let threw = false;
  try { lecturaRewrites({ VERCEL_ENV: 'production', NEXT_PUBLIC_API_BASE_URL: 'http://a.example/api/v1' }); } catch { threw = true; }
  if (!threw) rojo(4, 'production con http:// no hace fallar el build');
  threw = false;
  try { lecturaRewrites({ VERCEL_ENV: 'production' }); } catch { threw = true; }
  if (!threw) rojo(4, 'production SIN variable (cae a localhost http) no hace fallar el build');
  let prev;
  try { prev = lecturaRewrites({ VERCEL_ENV: 'preview', NEXT_PUBLIC_API_BASE_URL: 'http://a.example/api/v1' }); } catch { prev = 'throw'; }
  if (!Array.isArray(prev) || prev.length !== 0) rojo(4, `preview con http:// debería quedar sin rewrite (dio ${JSON.stringify(prev)})`);
}
if (typeof cfg.headers !== 'function') rojo(3, 'next.config no define headers()');
else {
  const out = {};
  for (const rule of await cfg.headers())
    if (getPathMatch(rule.source)('/api/lectura/ventas'))
      for (const h of rule.headers) out[h.key.toLowerCase()] = h.value;
  if (out['cache-control'] !== 'no-store') rojo(3, `/api/lectura/ventas sale con Cache-Control=${out['cache-control']}`);
}
const mw = readFileSync(`${FE}/src/middleware.ts`, 'utf8');
const mm = mw.match(/matcher:\s*\[\s*'([^']+)'\s*\]/);
if (!mm) rojo(5, 'no encuentro un matcher simple en src/middleware.ts (revisar a mano)');
else {
  const re = new RegExp(`^${mm[1].replace(/\\\\/g, '\\')}$`);
  if (re.test('/api/lectura/ventas')) rojo(5, `el middleware SÍ entra en /api/lectura/ventas (matcher ${mm[1]})`);
  if (!re.test('/es/catalogo')) rojo(5, `matcher leído mal: no empata /es/catalogo (${mm[1]})`);
}
if (bad.length) { console.log(bad.join('\n')); process.exit(1); }
console.log('VERDE: 1 rewrite /api/lectura/:path* → NEXT_PUBLIC_API_BASE_URL/lectura/:path*; resto de /api/* fuera; no-store; prod http ⇒ build rojo; middleware fuera.');
NODE
