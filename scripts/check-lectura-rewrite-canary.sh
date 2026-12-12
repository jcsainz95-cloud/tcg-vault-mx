#!/usr/bin/env bash
#
# check-lectura-rewrite-canary.sh — ¿check-lectura-rewrite.sh sabe ponerse rojo?   · devops
# =============================================================================
# Copia `frontend/next.config.mjs` y `src/middleware.ts` a un árbol de juguete (el resto de `src/` y `node_modules`
# por enlace, solo lectura), aplica UNA mutación por caso y exige el rc del candado:
#   ROJO (1) · m1 segundo rewrite `/api/:path*` · m2 source ensanchado a `/api/:path*` · m3 host escrito a mano
#            · m4 sin la regla `no-store` · m5 production con http:// ya no hace fallar · m6 middleware entra en /api
#            · m7 sin rewrites()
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
RW="return [{ source: '/api/lectura/:path*', destination: \`\${raw}/lectura/:path*\` }];"
m1() { mutar "$1/next.config.mjs" "$RW" "return [{ source: '/api/lectura/:path*', destination: \`\${raw}/lectura/:path*\` }, { source: '/api/:path*', destination: \`\${raw}/:path*\` }];"; }
m2() { mutar "$1/next.config.mjs" "$RW" "return [{ source: '/api/:path*', destination: \`\${raw}/lectura/:path*\` }];"; }
m3() { mutar "$1/next.config.mjs" "$RW" "return [{ source: '/api/lectura/:path*', destination: 'https://api.tcghunt.mx/api/v1/lectura/:path*' }];"; }
m4() { mutar "$1/next.config.mjs" "{ key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }," "{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },"; }
m5() { mutar "$1/next.config.mjs" "if (env.VERCEL_ENV === 'preview') return [];" "return [];"; }
m6() { mutar "$1/src/middleware.ts" "(?!api|_next" "(?!_next"; }
m7() { mutar "$1/next.config.mjs" "async rewrites() {" "async __sinRewrites() {"; }

for ((r=1;r<=N;r++)); do
  printf '\n\033[1m== lectura-rewrite canario, ronda %s/%s ==\033[0m\n' "$r" "$N"
  caso 0 "c1 (control) copia sin tocar" -
  caso 1 "m1 segundo rewrite /api/:path*" m1
  caso 1 "m2 source ensanchado a /api/:path*" m2
  caso 1 "m3 host escrito a mano" m3
  caso 1 "m4 sin Cache-Control: no-store" m4
  caso 1 "m5 production con http:// no falla" m5
  caso 1 "m6 middleware entra en /api" m6
  caso 1 "m7 sin rewrites()" m7
done
printf '\n'
if [ "$FALLOS" -gt 0 ]; then printf '\033[1;31mROJO: %s/%s casos fallaron.\033[0m\n' "$FALLOS" "$((FALLOS+PASADAS))"; exit 1; fi
printf '\033[1;32mVERDE: %s/%s casos (N=%s): el candado de /api/lectura muerde en 7 mutaciones y deja pasar la copia limpia.\033[0m\n' "$PASADAS" "$PASADAS" "$N"
