#!/usr/bin/env bash
#
# sast-gitleaks-boletos-canary.sh — la exencion de `generic-api-key` para el token ficticio de
# frontend/src/app/card-show/comprar/BuyClient.preview.test.tsx es ESTRECHA (ruta Y valor). · devops
# =============================================================================
# Mismo binario y misma config que el job `gitleaks`. Los valores se arman por concatenacion o al
# vuelo: este fichero no lleva nada con forma de llave. Nunca se imprimen.
#   VERDE · el valor exento en SU ruta (dir y git).
#   ROJO  · ese valor en otra ruta; otro valor en la misma ruta; el valor con un sufijo (ancla).
# Los rojos demuestran ademas que redefinir la regla no sustituyo a la de fabrica.
# Uso: ./security/scripts/sast-gitleaks-boletos-canary.sh   (GITLEAKS_BIN=/ruta/gitleaks)
# Sale 0 si todo sale como debe; 1 con el caso; 127 sin binario (NO es verde).
# =============================================================================
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG="${GITLEAKS_CONFIG:-$SCRIPT_DIR/../gitleaks.toml}"
GL="${GITLEAKS_BIN:-gitleaks}"
command -v "$GL" >/dev/null 2>&1 || { echo "✗ gitleaks no esta en PATH. El canario NO puede medir: eso no es verde."; exit 127; }
BASE="$(mktemp -d -t gl-boletos-canario-XXXXXX)"; trap 'rm -rf "$BASE"' EXIT
RUTA="frontend/src/app/card-show/comprar/BuyClient.preview.test.tsx"
VAL="tok.prueba-""SECRETO_1"
OTRO="tok.prueba-""$(head -c 512 /dev/urandom | LC_ALL=C tr -dc 'A-Za-z0-9' | head -c 24)""_7"
FALLOS=0; TOTAL=0
caso() { # ROJO|VERDE dir|git <nombre> <ruta relativa> <valor>
  local esp="$1" modo="$2" nom="$3" ruta="$4" val="$5" d rc
  TOTAL=$((TOTAL+1))
  d="$(mktemp -d "$BASE/t-XXXXXX")"; mkdir -p "$d/$(dirname "$ruta")"
  printf "const TOKEN = '%s';\n" "$val" > "$d/$ruta"
  if [ "$modo" = git ]; then
    git -C "$d" init -q && git -C "$d" add -- "$ruta" &&
      git -C "$d" -c user.name=canario -c user.email=canario@example.invalid -c commit.gpgsign=false commit -qm canario ||
      { echo "  ✗ no pude crear el repo temporal: $nom"; FALLOS=$((FALLOS+1)); return; }
  fi
  ( cd "$d" && "$GL" "$modo" . --config "$CONFIG" --no-banner --redact --exit-code 3 >"$BASE/log" 2>&1 ); rc=$?
  if { [ "$esp" = ROJO ] && [ "$rc" = 3 ]; } || { [ "$esp" = VERDE ] && [ "$rc" = 0 ]; }; then
    echo "  ✔ $esp  [$modo] $nom"
  else
    echo "  ✗ esperaba $esp y salio rc=$rc: [$modo] $nom"; FALLOS=$((FALLOS+1))
  fi
}
for m in dir git; do
  caso VERDE "$m" "el valor exento en su ruta" "$RUTA" "$VAL"
  caso ROJO  "$m" "el mismo valor en otra ruta" "frontend/src/app/card-show/comprar/Otro.test.tsx" "$VAL"
  caso ROJO  "$m" "otro valor en la misma ruta" "$RUTA" "$OTRO"
  caso ROJO  "$m" "el valor con un sufijo, en la misma ruta" "$RUTA" "${VAL}Zq9"
done
[ "$FALLOS" = 0 ] && echo "✓ canario de boletos OK ($TOTAL/$TOTAL)" || { echo "✗ $FALLOS caso(s) mal de $TOTAL"; exit 1; }
