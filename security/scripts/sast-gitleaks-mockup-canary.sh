#!/usr/bin/env bash
#
# sast-gitleaks-mockup-canary.sh — PR #204: la exencion de `meta-graph-access-token` para las fotos
# base64 de docs/mockups/*.html es ESTRECHA (ruta Y carga `data:image/...;base64,`). · devops
# =============================================================================
# Mismo binario y misma config que el job `gitleaks`. El token es FICCION con la forma real,
# generado al vuelo (aleatorio, nunca uno real); nunca se imprime.
#   VERDE · token dentro de una carga data:image/jpeg;base64 en docs/mockups/x.html (el falso positivo).
#   ROJO  · el mismo token en docs/mockups/x.html fuera de una carga de imagen;
#         · el mismo token dentro de una carga de imagen pero en OTRA ruta (docs/x.html);
#         · el mismo token en un .ts bajo docs/mockups/ (la exencion es solo de .html).
# Uso: ./security/scripts/sast-gitleaks-mockup-canary.sh   (GITLEAKS_BIN=/ruta/gitleaks)
# Sale 0 si todo sale como debe; 1 con el caso; 127 sin binario (NO es verde).
# =============================================================================
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG="${GITLEAKS_CONFIG:-$SCRIPT_DIR/../gitleaks.toml}"
GL="${GITLEAKS_BIN:-gitleaks}"
command -v "$GL" >/dev/null 2>&1 || { echo "✗ gitleaks no esta en PATH. El canario NO puede medir: eso no es verde."; exit 127; }
command -v python3 >/dev/null 2>&1 || { echo "✗ falta python3"; exit 127; }
BASE="$(mktemp -d -t gl-mockup-canario-XXXXXX)"; trap 'rm -rf "$BASE"' EXIT
# 3 + 100 base62 aleatorios; se repite hasta tener entropia >= 4.0 (la regla la exige).
TOK="$(python3 -I -c '
import secrets,string,math
a=string.ascii_letters+string.digits
while True:
    t="EAA"+"".join(secrets.choice(a) for _ in range(100))
    h=-sum(t.count(c)/len(t)*math.log2(t.count(c)/len(t)) for c in set(t))
    if h>=4.2: print(t); break')"
FALLOS=0
caso() { # ROJO|VERDE <nombre> <ruta relativa> <contenido>
  local esp="$1" nom="$2" ruta="$3" cont="$4" d rc
  d="$(mktemp -d "$BASE/t-XXXXXX")"; mkdir -p "$d/$(dirname "$ruta")"; printf '%s\n' "$cont" > "$d/$ruta"
  ( cd "$d" && "$GL" dir . --config "$CONFIG" --no-banner --redact --exit-code 1 >"$d/.log" 2>&1 ); rc=$?
  if { [ "$esp" = ROJO ] && [ "$rc" = 1 ]; } || { [ "$esp" = VERDE ] && [ "$rc" = 0 ]; }; then
    echo "  ✔ $esp  $nom"
  else
    echo "  ✗ esperaba $esp y salio rc=$rc: $nom"; FALLOS=$((FALLOS+1))
  fi
}
IMG="const IMGS={\"a\": {\"L\": \"data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/${TOK}/2wBDAAYEBAUEBAYF\"}}"
caso VERDE "token dentro de data:image en docs/mockups/*.html (el falso positivo)" docs/mockups/m/x.html "$IMG"
caso ROJO  "token en una maqueta fuera de una carga de imagen" docs/mockups/m/x.html "<script>const t='${TOK}';</script>"
caso ROJO  "token en una maqueta en una linea SIN carga, aunque otra linea la tenga" docs/mockups/m/x.html "$(printf '%s\n%s' "$IMG" "<p>${TOK}</p>")"
caso ROJO  "mismo contenido de imagen en otra ruta (docs/x.html)" docs/x.html "$IMG"
caso ROJO  "mismo contenido en un .ts bajo docs/mockups/" docs/mockups/m/x.ts "$IMG"
[ "$FALLOS" = 0 ] && echo "✓ canario de maquetas OK (5/5)" || { echo "✗ $FALLOS caso(s) mal"; exit 1; }
