#!/usr/bin/env bash
#
# sast-gitleaks-marketing-canary.sh — PR #245: la exencion de `generic-api-key` para el identificador
# que compara con `r.key` marketing-analytics.service.ts es ESTRECHA (ruta Y valor). · devops
# =============================================================================
# Mismo binario y misma config que el job `gitleaks`. Los valores se arman por concatenacion o al
# vuelo: este fichero no lleva nada con forma de llave. Nunca se imprimen.
#   VERDE · el identificador exento en SU ruta (dir y git).
#   ROJO  · ese valor en otra ruta; el valor con un sufijo (ancla); una llave ficticia aleatoria en
#           la misma ruta, sola y conviviendo con la linea exenta.
# Uso: ./security/scripts/sast-gitleaks-marketing-canary.sh   (GITLEAKS_BIN=/ruta/gitleaks)
# Sale 0 si todo sale como debe; 1 con el caso; 127 sin binario (NO es verde).
# =============================================================================
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG="${GITLEAKS_CONFIG:-$SCRIPT_DIR/../gitleaks.toml}"
GL="${GITLEAKS_BIN:-gitleaks}"
command -v "$GL" >/dev/null 2>&1 || { echo "✗ gitleaks no esta en PATH. El canario NO puede medir: eso no es verde."; exit 127; }
BASE="$(mktemp -d -t gl-marketing-canario-XXXXXX)"; trap 'rm -rf "$BASE"' EXIT
RUTA="backend/src/modules/marketing/marketing-analytics.service.ts"
VAL="B2_DOORS"".paid"
OTRO="k9Q""$(head -c 512 /dev/urandom | LC_ALL=C tr -dc 'A-Za-z0-9' | head -c 24)""_7"
exenta="$(printf "if (t === 'b2') return r.key === %s;" "$VAL")"
FALLOS=0; TOTAL=0
caso() { # ROJO|VERDE dir|git <nombre> <ruta relativa> <contenido>
  local esp="$1" modo="$2" nom="$3" ruta="$4" cont="$5" d rc
  TOTAL=$((TOTAL+1))
  d="$(mktemp -d "$BASE/t-XXXXXX")"; mkdir -p "$d/$(dirname "$ruta")"
  printf '%s\n' "$cont" > "$d/$ruta"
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
  caso VERDE "$m" "el identificador exento en su ruta" "$RUTA" "$exenta"
  caso ROJO  "$m" "la misma linea en otra ruta" "backend/src/modules/marketing/otro.service.ts" "$exenta"
  caso ROJO  "$m" "el valor con un sufijo, en la misma ruta" "$RUTA" "${exenta%;}Zq9;"
  caso ROJO  "$m" "una llave ficticia en la misma ruta" "$RUTA" "const apiKey = '$OTRO';"
  caso ROJO  "$m" "una llave ficticia junto a la linea exenta" "$RUTA" "$(printf '%s\nconst apiKey = %s;' "$exenta" "'$OTRO'")"
done
[ "$FALLOS" = 0 ] && echo "✓ canario de marketing OK ($TOTAL/$TOTAL)" || { echo "✗ $FALLOS caso(s) mal de $TOTAL"; exit 1; }
