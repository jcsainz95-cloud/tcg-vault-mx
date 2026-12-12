#!/usr/bin/env bash
#
# check-lectura-rewrite.sh — §LECTURA §4 opción A (LEC-16) + §LECTURA-MCP (LMCP-13)   · devops
# =============================================================================
# El asistente del dueño llega a la API de solo lectura por `https://tcghunt.mx/api/lectura/*` (Vercel hace de
# proxy). Este candado lee `frontend/next.config.mjs` POR CONDUCTA (lo importa y usa el matcher de Next) y exige:
#   1. EXACTAMENTE 4 rewrites en todo el sitio (B1/LEC-S1 + §LECTURA-MCP §2.2), uno por ruta y sin `:param`, `*`,
#      `(` ni `?`:  /api/lectura/ventas|finanzas|mas-vendido|mcp → <NEXT_PUBLIC_API_BASE_URL>/lectura/<la misma>.
#      El destino sale de la variable (nada de host escrito a mano) ⇒ con dos valores distintos, dos destinos.
#      ⛔ `:path*` en source o destino, ⛔ destino comodín o cruzado, ⛔ 5.ª ruta: todo ROJO.
#   2. Con el matcher de Next (mismas opciones que el servidor: strict, removeUnnamedParams, sensitive =
#      experimental.caseSensitiveRoutes) cada ruta válida empata SOLO su regla, y ninguna de las ≥ 25 variantes de
#      traversal/codificadas (`%2e%2e`, `%2E%2E`, `%2f`, `%5c`, `..`, `//`, `;`, sufijos), también desde
#      `/api/lectura/mcp/..`, empata ninguna regla.
#   3. `headers()` manda `Cache-Control: no-store` y `X-Robots-Tag: noindex` para las 4 rutas.
#   4. `production` con destino `http://` ⇒ el build FALLA (el token no viaja en claro); `preview` ⇒ sin rewrite.
#   5. El `matcher` del middleware excluye las 4 rutas (ni locale ni CSP con nonce las reescriben).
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
const RUTAS = ['ventas', 'finanzas', 'mas-vendido', 'mcp'];
// Variantes que NO deben empatar ninguna regla (⇒ 404 de Next, sin proxy). Las 3 de LEC-16 incluidas.
const TRAVESIAS = [
  '/api/lectura', '/api/lectura/', '/api/lectura/x', '/api/lectura/ventas/x', '/api/lectura/ventas/',
  '/api/lectura/%2e%2e/health', '/api/lectura/%2e%2e/%2e%2e/v1/health', '/api/lectura/%2E%2E/%2E%2E/v1/health',
  '/api/lectura/.%2e/admin', '/api/lectura/%2e./admin', '/api/lectura/../../v1/health', '/api/lectura/../ventas',
  '/api/lectura/%2e%2e%2f%2e%2e%2fv1%2fhealth', '/api/lectura/ventas/%2e%2e/%2e%2e/v1/auth/login',
  '/api/lectura/ventas/../../v1/auth/login', '/api/lectura/ventas%2f..%2f..%2fv1%2fhealth', '/api/lectura/ventas%2F..',
  '/api/lectura/ventas%5c..%5c..%5cv1', '/api/lectura//ventas', '/api/lectura/ventas;/../admin', '/api/lectura/ventas.json',
  '/api/lectura/ventasx', '/api/lectura/ventas%00', '/api/lectura/%252e%252e/v1/health', '/api/lectura/mas-vendido/../../admin/orders',
  '/api/v1/health', '/api/v1/auth/login', '/api/lecturax', '/api/admin/lectura/tokens', '/es/api/lectura/ventas', '/api/v1/lectura/ventas',
  // §LECTURA-MCP (LMCP-13): traversal y vecinas desde la 4.ª regla.
  '/api/lectura/mcp/', '/api/lectura/mcp/x', '/api/lectura/mcp/..', '/api/lectura/mcp/../ventas', '/api/lectura/mcp/../../v1/health',
  '/api/lectura/mcp/%2e%2e', '/api/lectura/mcp/%2e%2e/%2e%2e/v1/health', '/api/lectura/mcp/%2E%2E/%2E%2E/v1/auth/login',
  '/api/lectura/mcp/.%2e/admin', '/api/lectura/mcp/%252e%252e/v1/health', '/api/lectura/mcp%2f..%2f..%2fv1%2fhealth',
  '/api/lectura/mcp%2F..', '/api/lectura/mcp%5c..%5c..%5cv1', '/api/lectura/mcp;/../admin', '/api/lectura/mcp.json',
  '/api/lectura/mcpx', '/api/lectura/mcp%00', '/api/lectura//mcp', '/api/lectura/mcp/sse', '/api/lectura/mcp/messages',
  '/es/api/lectura/mcp', '/api/v1/lectura/mcp', '/api/mcp', '/mcp',
];
let mod;
try {
  mod = await import(pathToFileURL(`${FE}/next.config.mjs`).href + `?t=${Date.now()}`);
} catch (e) {
  console.log(`rc 2: next.config.mjs no se pudo importar: ${e.message}`);
  process.exit(2);
}
const cfg = mod.default;
const { lecturaRewrites } = mod;
const sensitive = cfg?.experimental?.caseSensitiveRoutes === true;
const matcher = (src) => getPathMatch(src, { strict: true, removeUnnamedParams: true, sensitive });
const sinComodin = (x) => !/[:*()?+]/.test(x);
const esperado = (base, r) => ({ source: `/api/lectura/${r}`, destination: `${base}/lectura/${r}` });
const revisarLista = (list, base, quien) => {
  if (list.length !== RUTAS.length) rojo(1, `${quien}: hay ${list.length} rewrites; se esperan exactamente ${RUTAS.length} (${RUTAS.join(', ')})`);
  const fuentes = list.map((x) => x.source).sort().join(' ');
  const quiero = RUTAS.map((r) => `/api/lectura/${r}`).sort().join(' ');
  if (fuentes !== quiero) rojo(1, `${quien}: sources = [${fuentes}], esperaba [${quiero}]`);
  for (const one of list) {
    const r = RUTAS.find((x) => one.source === `/api/lectura/${x}`);
    if (!sinComodin(one.source ?? '')) rojo(1, `${quien}: source con parámetro/comodín: ${one.source}`);
    let d;
    try { d = new URL(one.destination); } catch { rojo(1, `${quien}: destino no es URL: ${one.destination}`); continue; }
    if (!sinComodin(decodeURIComponent(d.pathname)) || d.search || d.hash) rojo(1, `${quien}: destino comodín/con query: ${one.destination}`);
    if (r && one.destination !== esperado(base, r).destination) rojo(1, `${quien}: ${one.source} → ${one.destination}, esperaba ${esperado(base, r).destination}`);
    if (one.has || one.missing || one.basePath === false || one.locale === false) rojo(1, `${quien}: ${one.source} lleva condiciones inesperadas`);
  }
};
if (typeof lecturaRewrites !== 'function') rojo(1, 'next.config.mjs no exporta lecturaRewrites');
if (typeof cfg.rewrites !== 'function') rojo(1, 'next.config no define rewrites()');
else {
  const r = await cfg.rewrites();
  const list = Array.isArray(r) ? r : [...(r.beforeFiles ?? []), ...(r.afterFiles ?? []), ...(r.fallback ?? [])];
  const base = (process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3001/api/v1').trim().replace(/\/+$/, '');
  revisarLista(list, base, 'rewrites()');
  const reglas = list.map((x) => ({ x, m: matcher(x.source ?? '/__nada__') }));
  for (const ruta of RUTAS) {
    const p = `/api/lectura/${ruta}`;
    const quien = reglas.filter(({ m }) => m(p));
    if (quien.length !== 1 || quien[0].x.source !== p) rojo(2, `${p} empata ${quien.length} reglas (${quien.map(({ x }) => x.source).join(', ')}), se espera solo la suya`);
  }
  for (const p of TRAVESIAS) {
    const quien = reglas.filter(({ m }) => m(p));
    if (quien.length) rojo(2, `${p} empata ${quien.map(({ x }) => `${x.source} → ${x.destination}`).join(', ')} y debe dar 404`);
  }
}
if (typeof lecturaRewrites === 'function') {
  for (const [v, base] of [['https://a.example/api/v1', 'https://a.example/api/v1'], ['https://b.example/api/v1/', 'https://b.example/api/v1']]) {
    let l;
    try { l = lecturaRewrites({ NEXT_PUBLIC_API_BASE_URL: v }); } catch (e) { rojo(1, `lecturaRewrites(${v}) lanzó: ${e.message}`); continue; }
    revisarLista(l, base, `con NEXT_PUBLIC_API_BASE_URL=${v}`);
  }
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
  const reglasH = await cfg.headers();
  for (const ruta of RUTAS) {
    const p = `/api/lectura/${ruta}`;
    const out = {};
    for (const rule of reglasH)
      if (matcher(rule.source)(p))
        for (const h of rule.headers) out[h.key.toLowerCase()] = h.value;
    if (out['cache-control'] !== 'no-store') rojo(3, `${p} sale con Cache-Control=${out['cache-control']}`);
    if (!/noindex/.test(out['x-robots-tag'] ?? '')) rojo(3, `${p} sale con X-Robots-Tag=${out['x-robots-tag']}`);
  }
}
const mw = readFileSync(`${FE}/src/middleware.ts`, 'utf8');
const mm = mw.match(/matcher:\s*\[\s*'([^']+)'\s*\]/);
if (!mm) rojo(5, 'no encuentro un matcher simple en src/middleware.ts (revisar a mano)');
else {
  const re = new RegExp(`^${mm[1].replace(/\\\\/g, '\\')}$`);
  for (const ruta of RUTAS)
    if (re.test(`/api/lectura/${ruta}`)) rojo(5, `el middleware SÍ entra en /api/lectura/${ruta} (matcher ${mm[1]})`);
  if (!re.test('/es/catalogo')) rojo(5, `matcher leído mal: no empata /es/catalogo (${mm[1]})`);
}
if (bad.length) { console.log(bad.join('\n')); process.exit(1); }
console.log(`VERDE: ${RUTAS.length} rewrites exactos /api/lectura/{${RUTAS.join(',')}} → NEXT_PUBLIC_API_BASE_URL/lectura/<misma>; ${TRAVESIAS.length} variantes de traversal/otras rutas sin regla; no-store + noindex; prod http ⇒ build rojo; middleware fuera.`);
NODE
