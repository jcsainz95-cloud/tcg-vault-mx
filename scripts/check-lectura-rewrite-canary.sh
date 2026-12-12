#!/usr/bin/env bash
#
# check-lectura-rewrite-canary.sh — ¿check-lectura-rewrite.sh sabe ponerse rojo?   · devops
# =============================================================================
# Copia `frontend/next.config.mjs` y `src/middleware.ts` a un árbol de juguete (el resto de `src/` y `node_modules`
# por enlace, solo lectura), aplica UNA mutación por caso y exige el rc del candado:
#   ROJO (1) · m1 4.º rewrite `/api/:path*` · m2 vuelve el B1: `/api/lectura/:path*` → `…/lectura/:path*`
#            · m3 host escrito a mano · m4 sin la regla `no-store` · m5 production con http:// ya no hace fallar
#            · m6 middleware entra en /api · m7 sin rewrites() · m8 destino comodín `…/:path*` con source exacto
#            · m9 un `:param` por segmento (`/api/lectura/:ruta` → `…/lectura/:ruta`) · m10 regex `:ruta(ventas|…)`
#            · m11 5.ª ruta (`admin`) en la lista · m12 falta una ruta · m13 destino cruzado (ventas → finanzas)
#            · m14 sin `X-Robots-Tag: noindex`
#            §LECTURA-MCP (LMCP-13): · m15 `mcp` con `:path*` (`/api/lectura/mcp/:path*` → `…/lectura/mcp/:path*`)
#            · m16 destino cruzado mcp → ventas · m17 falta `mcp` · m18 5.ª ruta `mcp/sse`
#            · m19 `headers()` deja `mcp` sin no-store/noindex (regla solo para las 3 REST)
#   VERDE (0) · c1 copia sin tocar
# Una mutación que no se aplica (el texto cambió) es fallo del canario, no un verde.
# Uso: ./scripts/check-lectura-rewrite-canary.sh [N]
# =============================================================================
set -uo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECK="$ROOT_DIR/scripts/check-lectura-rewrite.sh"; FE="$ROOT_DIR/frontend"; N="${1:-1}"
[ -d "$FE/node_modules/next" ] || { echo "rc 2: falta frontend/node_modules (npm ci en frontend)"; exit 2; }
BASE="$(mktemp -d -t lectura-rewrite-canario-XXXXXX)"; trap 'rm -rf "$BASE"' EXIT
FALLOS=0; PASADAS=0
ok()  { PASADAS=$((PASADAS+1)); printf '\033[1;32m  ✔ %s\033[0m\n' "$*"; }
bad() { FALLOS=$((FALLOS+1));  printf '\033[1;31m  ✗ %s\033[0m\n' "$*"; }

arbol() { # <dir>
  local d="$1"; mkdir -p "$d/src"
  cp "$FE/next.config.mjs" "$FE/package.json" "$d/"
  ln -s "$FE/node_modules" "$d/node_modules"
  for e in "$FE"/src/*; do [ "$(basename "$e")" = middleware.ts ] || ln -s "$e" "$d/src/$(basename "$e")"; done
  cp "$FE/src/middleware.ts" "$d/src/middleware.ts"
}
mutar() { # <fichero> <buscar> <poner>  (literal; falla si no está)
  F="$1" A="$2" B="$3" node -e '
    const fs=require("fs"); const s=fs.readFileSync(process.env.F,"utf8");
    if(!s.includes(process.env.A)){process.exit(9)}
    fs.writeFileSync(process.env.F, s.replace(process.env.A, process.env.B));'
}
caso() { # <rc esperado> <nombre> <función de mutación|->
  local d; d="$(mktemp -d "$BASE/c-XXXXXX")"; arbol "$d"
  if [ "$3" != - ] && ! "$3" "$d"; then bad "$2 — la mutación no se aplicó (¿cambió el texto?)"; return; fi
  local rc; "$CHECK" "$d" >/dev/null 2>&1; rc=$?
  [ "$rc" -eq "$1" ] && ok "$2 — rc=$rc" || bad "$2 — rc=$rc, esperaba $1"
}
RW="return LECTURA_RUTAS.map((ruta) => ({ source: \`/api/lectura/\${ruta}\`, destination: \`\${raw}/lectura/\${ruta}\` }));"
LISTA="Object.freeze(['ventas', 'finanzas', 'mas-vendido', 'mcp'])"
m1() { mutar "$1/next.config.mjs" "$RW" "return [...LECTURA_RUTAS.map((ruta) => ({ source: \`/api/lectura/\${ruta}\`, destination: \`\${raw}/lectura/\${ruta}\` })), { source: '/api/:path*', destination: \`\${raw}/:path*\` }];"; }
m2() { mutar "$1/next.config.mjs" "$RW" "return [{ source: '/api/lectura/:path*', destination: \`\${raw}/lectura/:path*\` }];"; }
m3() { mutar "$1/next.config.mjs" "$RW" "return LECTURA_RUTAS.map((ruta) => ({ source: \`/api/lectura/\${ruta}\`, destination: \`https://api.tcghunt.mx/api/v1/lectura/\${ruta}\` }));"; }
m4() { mutar "$1/next.config.mjs" "{ key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }," "{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },"; }
m5() { mutar "$1/next.config.mjs" "if (env.VERCEL_ENV === 'preview') return [];" "return [];"; }
m6() { mutar "$1/src/middleware.ts" "(?!api|_next" "(?!_next"; }
m7() { mutar "$1/next.config.mjs" "async rewrites() {" "async __sinRewrites() {"; }
m8() { mutar "$1/next.config.mjs" "$RW" "return LECTURA_RUTAS.map((ruta) => ({ source: \`/api/lectura/\${ruta}\`, destination: \`\${raw}/:path*\` }));"; }
m9() { mutar "$1/next.config.mjs" "$RW" "return LECTURA_RUTAS.slice(0, 1).map(() => ({ source: '/api/lectura/:ruta', destination: \`\${raw}/lectura/:ruta\` })).concat(LECTURA_RUTAS.slice(1).map((ruta) => ({ source: \`/api/lectura/\${ruta}\`, destination: \`\${raw}/lectura/\${ruta}\` })));"; }
m10() { mutar "$1/next.config.mjs" "$RW" "return LECTURA_RUTAS.map((ruta) => ({ source: \`/api/lectura/:r(\${ruta})\`, destination: \`\${raw}/lectura/:r\` }));"; }
m11() { mutar "$1/next.config.mjs" "$LISTA" "Object.freeze(['ventas', 'finanzas', 'mas-vendido', 'mcp', 'admin'])"; }
m12() { mutar "$1/next.config.mjs" "$LISTA" "Object.freeze(['ventas', 'finanzas', 'mcp'])"; }
m13() { mutar "$1/next.config.mjs" "$RW" "return LECTURA_RUTAS.map((ruta) => ({ source: \`/api/lectura/\${ruta}\`, destination: \`\${raw}/lectura/\${ruta === 'ventas' ? 'finanzas' : ruta}\` }));"; }
m14() { mutar "$1/next.config.mjs" "{ key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }," "{ key: 'Cache-Control', value: 'no-store' },"; }
m15() { mutar "$1/next.config.mjs" "$RW" "return LECTURA_RUTAS.map((ruta) => (ruta === 'mcp' ? { source: '/api/lectura/mcp/:path*', destination: \`\${raw}/lectura/mcp/:path*\` } : { source: \`/api/lectura/\${ruta}\`, destination: \`\${raw}/lectura/\${ruta}\` }));"; }
m16() { mutar "$1/next.config.mjs" "$RW" "return LECTURA_RUTAS.map((ruta) => ({ source: \`/api/lectura/\${ruta}\`, destination: \`\${raw}/lectura/\${ruta === 'mcp' ? 'ventas' : ruta}\` }));"; }
m17() { mutar "$1/next.config.mjs" "$LISTA" "Object.freeze(['ventas', 'finanzas', 'mas-vendido'])"; }
m18() { mutar "$1/next.config.mjs" "$RW" "return [...LECTURA_RUTAS, 'mcp/sse'].map((ruta) => ({ source: \`/api/lectura/\${ruta}\`, destination: \`\${raw}/lectura/\${ruta}\` }));"; }
m19() { mutar "$1/next.config.mjs" "source: '/api/lectura/:path*'," "source: '/api/lectura/:r(ventas|finanzas|mas-vendido)',"; }

for ((r=1;r<=N;r++)); do
  printf '\n\033[1m== lectura-rewrite canario, ronda %s/%s ==\033[0m\n' "$r" "$N"
  caso 0 "c1 (control) copia sin tocar" -
  caso 1 "m1 4.º rewrite /api/:path*" m1
  caso 1 "m2 vuelve B1: /api/lectura/:path* → …/lectura/:path*" m2
  caso 1 "m3 host escrito a mano" m3
  caso 1 "m4 sin Cache-Control: no-store" m4
  caso 1 "m5 production con http:// no falla" m5
  caso 1 "m6 middleware entra en /api" m6
  caso 1 "m7 sin rewrites()" m7
  caso 1 "m8 destino comodín …/:path* con source exacto" m8
  caso 1 "m9 :param por segmento /api/lectura/:ruta" m9
  caso 1 "m10 regex :r(ventas) con destino :r" m10
  caso 1 "m11 5.ª ruta admin en LECTURA_RUTAS" m11
  caso 1 "m12 falta una de las 4 rutas (mas-vendido)" m12
  caso 1 "m13 destino cruzado ventas → finanzas" m13
  caso 1 "m14 sin X-Robots-Tag noindex" m14
  caso 1 "m15 mcp con :path* → …/lectura/mcp/:path*" m15
  caso 1 "m16 destino cruzado mcp → ventas" m16
  caso 1 "m17 falta mcp (vuelven 3 reglas)" m17
  caso 1 "m18 5.ª ruta mcp/sse" m18
  caso 1 "m19 headers() sin no-store/noindex para mcp" m19
done
printf '\n'
if [ "$FALLOS" -gt 0 ]; then printf '\033[1;31mROJO: %s/%s casos fallaron.\033[0m\n' "$FALLOS" "$((FALLOS+PASADAS))"; exit 1; fi
printf '\033[1;32mVERDE: %s/%s casos (N=%s): el candado de /api/lectura muerde en 19 mutaciones y deja pasar la copia limpia.\033[0m\n' "$PASADAS" "$PASADAS" "$N"
