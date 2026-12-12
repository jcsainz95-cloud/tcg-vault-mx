#!/usr/bin/env bash
#
# lectura-probe.sh — LEC-16 (API_CONTRACT_LECTURA §4/§6): ¿el asistente llega a la API de lectura por Vercel?   · devops
# =============================================================================
# Se corre A MANO después de publicar (backend con §LECTURA + frontend con el rewrite). Solo `GET`, nada se escribe.
#   1. GET <BASE>/api/lectura/ventas SIN token ⇒ 401, JSON, `Cache-Control` con `no-store`, sin `x-vercel-cache: HIT`.
#      404 = el rewrite no está desplegado o el backend aún no tiene /lectura; 502/504 = Vercel no alcanza el backend.
#   2. GET <BASE>/api/v1/health ⇒ 404 (el resto de `/api/*` NO se expone por tcghunt.mx).
#   3. SOLO si existe la variable `LECTURA_TOKEN` en el entorno: el mismo GET con `Authorization: Bearer …` ⇒ 200,
#      JSON y `no-store`. ⛔ El token no va en la línea de comando (se pasa a curl por un descriptor), no se imprime
#      y no se escribe en ningún fichero. ⛔ Nunca en la query string. Sin la variable, el paso 3 sale «NO MEDIDO».
# rc 0 verde · rc 1 rojo (dice cuál) · rc 2 no concluyente (sin red / proxy de salida).
# Uso:  ./scripts/lectura-probe.sh [BASE]          (BASE por defecto https://tcghunt.mx)
#       Para el paso 3: exporta la variable LECTURA_TOKEN en tu shell (la pone el dueño, nunca por chat),
#       luego ejecuta ./scripts/lectura-probe.sh y al terminar haz «unset LECTURA_TOKEN».
# =============================================================================
set -uo pipefail
BASE="${1:-https://tcghunt.mx}"; BASE="${BASE%/}"
TMP="$(mktemp -d -t lectura-probe-XXXXXX)"; trap 'rm -rf "$TMP"' EXIT
ROJOS=0
rojo() { ROJOS=$((ROJOS+1)); printf 'ROJO  %s\n' "$*"; }
okl()  { printf 'OK    %s\n' "$*"; }

pedir() { # <nombre> <url> [con-token]  ⇒ deja $TMP/<nombre>.h y .b; imprime el código
  local args=(-sS -o "$TMP/$1.b" -D "$TMP/$1.h" -w '%{http_code}' --max-time 20 -H 'Accept: application/json')
  if [ "${3:-}" = con-token ]; then
    curl "${args[@]}" -H @<(printf 'Authorization: Bearer %s\n' "$LECTURA_TOKEN") "$2" 2>"$TMP/$1.err"
  else
    curl "${args[@]}" "$2" 2>"$TMP/$1.err"
  fi
}
cab() { grep -i "^$2:" "$TMP/$1.h" | tail -1 | cut -d: -f2- | tr -d '\r' | sed 's/^ *//'; }

c="$(pedir sin "$BASE/api/lectura/ventas")"
if [ "$c" = 000 ]; then echo "rc 2: sin respuesta de $BASE ($(head -c 200 "$TMP/sin.err"))"; exit 2; fi
cc="$(cab sin cache-control)"; ct="$(cab sin content-type)"; vc="$(cab sin x-vercel-cache)"
[ "$c" = 401 ] && okl "sin token ⇒ 401" || rojo "sin token ⇒ $c (esperaba 401; 404 = sin rewrite o sin /lectura en el backend, 502/504 = Vercel no llega)"
case "$ct" in *application/json*) okl "Content-Type JSON" ;; *) rojo "Content-Type '$ct' (esperaba JSON)";; esac
case "$cc" in *no-store*) okl "Cache-Control '$cc'" ;; *) rojo "Cache-Control '$cc' (esperaba no-store)";; esac
[ "$vc" = HIT ] && rojo "x-vercel-cache: HIT (Vercel la cacheó)" || okl "x-vercel-cache '${vc:-ausente}'"
grep -q '"code"' "$TMP/sin.b" && okl "cuerpo {code,…}: $(head -c 160 "$TMP/sin.b")" || rojo "cuerpo sin {code}: $(head -c 160 "$TMP/sin.b")"

c="$(pedir health "$BASE/api/v1/health")"
[ "$c" = 404 ] && okl "/api/v1/health ⇒ 404 (el resto de /api/* no se expone)" || rojo "/api/v1/health ⇒ $c (esperaba 404)"

if [ -n "${LECTURA_TOKEN:-}" ]; then
  c="$(pedir con "$BASE/api/lectura/ventas" con-token)"
  cc="$(cab con cache-control)"
  [ "$c" = 200 ] && okl "con token ⇒ 200" || rojo "con token ⇒ $c (esperaba 200; 401 = token inválido o la cabecera no llegó al backend)"
  case "$cc" in *no-store*) okl "con token: Cache-Control '$cc'" ;; *) rojo "con token: Cache-Control '$cc'";; esac
else
  echo "NO MEDIDO  con token ⇒ 200 (falta LECTURA_TOKEN en el entorno; no se pide por chat)"
fi
[ "$ROJOS" -eq 0 ] && { echo "VERDE LEC-16 contra $BASE"; exit 0; }
echo "ROJO LEC-16 contra $BASE: $ROJOS fallos"; exit 1
