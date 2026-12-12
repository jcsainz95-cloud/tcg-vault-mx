#!/usr/bin/env bash
#
# lectura-probe.sh — LEC-16 + LMCP-13 (API_CONTRACT_LECTURA §4/§6, _MCP §6): ¿se llega a la API de lectura por Vercel?   · devops
# =============================================================================
# Se corre A MANO después de publicar (backend con §LECTURA + frontend con el rewrite). Solo lectura: `GET` y el `POST`
# JSON-RPC de MCP (`initialize`, `tools/list`), que no escriben nada (salvo `lastUsedAt` con token).
#   1. GET <BASE>/api/lectura/ventas SIN token ⇒ 401, JSON, `Cache-Control` con `no-store`, sin `x-vercel-cache: HIT`.
#      404 = el rewrite no está desplegado o el backend aún no tiene /lectura; 502/504 = Vercel no alcanza el backend.
#   2. GET <BASE>/api/v1/health ⇒ 404 (el resto de `/api/*` NO se expone por tcghunt.mx).
#   2b. B1/LEC-S1: 3 variantes de traversal ⇒ 404 (curl `--path-as-is`, sin normalizar): `%2e%2e`, `%2E%2E` y `..`
#       literal desde `/api/lectura/ventas/`. Un 200/401/403 aquí = el proxy deja salir de las 3 rutas exactas.
#   M. §LECTURA-MCP (LMCP-13): POST <BASE>/api/lectura/mcp `initialize` SIN token ⇒ 401 JSON `no-store` con
#      `WWW-Authenticate: Bearer` (404 = sin la 4.ª regla o sin la ruta en el backend; 502/504 = Vercel no llega;
#      413 = límite de cuerpo en el borde); GET ⇒ 405 o 401 (el guard puede ir antes); vecinas y traversal desde
#      `/api/lectura/mcp/` (`/x`, `%2e%2e`, `..` literal, `%2f`, `/api/lectura/%2e%2e/health`) ⇒ 404; `/api/lectura/mcp/`
#      ⇒ 404 o 308 con `Location: /api/lectura/mcp` (redirección de barra final de Next, sin proxy).
#   3. SOLO si existe la variable `LECTURA_TOKEN` en el entorno: el mismo GET con `Authorization: Bearer …` ⇒ 200,
#      JSON y `no-store`. ⛔ El token no va en la línea de comando (se pasa a curl por un descriptor), no se imprime
#      y no se escribe en ningún fichero. ⛔ Nunca en la query string. Sin la variable, el paso 3 sale «NO MEDIDO».
#      Con token también: MCP `initialize` ⇒ 200 JSON (no `text/event-stream`) con `result.protocolVersion`, y
#      `tools/list` ⇒ exactamente 3 herramientas (`ventas`, `finanzas`, `mas_vendido`).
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

pedir() { # <nombre> <url> [con-token|-] [<json para POST>]  ⇒ deja $TMP/<nombre>.h y .b; imprime el código
  local args=(-sS --path-as-is -o "$TMP/$1.b" -D "$TMP/$1.h" -w '%{http_code}' --max-time 20)
  if [ -n "${4:-}" ]; then # POST JSON-RPC (MCP): las mismas cabeceras que manda el conector de Claude
    args+=(-X POST -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' --data-binary "$4")
  else
    args+=(-H 'Accept: application/json')
  fi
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

i=0
for t in '/api/lectura/%2e%2e/%2e%2e/v1/health' '/api/lectura/%2E%2E/%2E%2E/v1/auth/login' '/api/lectura/ventas/../../../v1/health'; do
  i=$((i+1)); c="$(pedir trav$i "$BASE$t")"
  [ "$c" = 404 ] && okl "traversal $t ⇒ 404" || rojo "traversal $t ⇒ $c (esperaba 404: el proxy sale de las 3 rutas exactas, B1/LEC-S1)"
done

# --- §LECTURA-MCP (LMCP-13) ---------------------------------------------------------------------------------------
INIT='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"lectura-probe","version":"1"}}}'
LIST='{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
c="$(pedir mcp "$BASE/api/lectura/mcp" - "$INIT")"
cc="$(cab mcp cache-control)"; ct="$(cab mcp content-type)"; wa="$(cab mcp www-authenticate)"; vc="$(cab mcp x-vercel-cache)"
[ "$c" = 401 ] && okl "MCP POST initialize sin token ⇒ 401" || rojo "MCP POST initialize sin token ⇒ $c (esperaba 401; 404 = sin 4.ª regla o sin /lectura/mcp en el backend, 405 = el POST no llegó como POST, 413 = límite de cuerpo, 502/504 = Vercel no llega)"
case "$ct" in *application/json*) okl "MCP Content-Type JSON" ;; *) rojo "MCP Content-Type '$ct' (esperaba JSON)";; esac
case "$cc" in *no-store*) okl "MCP Cache-Control '$cc'" ;; *) rojo "MCP Cache-Control '$cc' (esperaba no-store)";; esac
case "$wa" in Bearer*) okl "MCP WWW-Authenticate '$wa'" ;; *) rojo "MCP WWW-Authenticate '$wa' (esperaba Bearer)";; esac
[ "$vc" = HIT ] && rojo "MCP x-vercel-cache: HIT (Vercel cacheó un POST)" || okl "MCP x-vercel-cache '${vc:-ausente}'"
grep -q '"code"' "$TMP/mcp.b" && okl "MCP cuerpo {code,…}: $(head -c 160 "$TMP/mcp.b")" || rojo "MCP cuerpo sin {code}: $(head -c 160 "$TMP/mcp.b")"
c="$(pedir mcpget "$BASE/api/lectura/mcp")"
case "$c" in 405|401) okl "MCP GET ⇒ $c (405 con Allow: '$(cab mcpget allow)', o 401 si el guard va antes)" ;; *) rojo "MCP GET ⇒ $c (esperaba 405 o 401)";; esac
i=0
for t in '/api/lectura/mcp/x' '/api/lectura/mcp/' '/api/lectura/%2e%2e/health' '/api/lectura/mcp/%2e%2e/%2e%2e/v1/health' '/api/lectura/mcp/../../v1/health' '/api/lectura/mcp%2f..%2f..%2fv1%2fhealth'; do
  i=$((i+1)); c="$(pedir mtrav$i "$BASE$t" - "$INIT")"; lo="$(cab mtrav$i location)"
  if [ "$c" = 404 ]; then okl "MCP POST $t ⇒ 404"
  # Barra final: Next responde 308 a la MISMA regla exacta (trailingSlash por defecto; medido en next start 2026-12-12).
  # No sale del proxy ni llega al backend; cualquier otro Location es rojo.
  elif [ "$c" = 308 ] && { [ "$lo" = /api/lectura/mcp ] || [ "$lo" = "$BASE/api/lectura/mcp" ]; }; then okl "MCP POST $t ⇒ 308 a /api/lectura/mcp (barra final de Next; sin proxy)"
  else rojo "MCP POST $t ⇒ $c ${lo:+(Location $lo) }(esperaba 404: el proxy sale de la regla exacta /api/lectura/mcp)"; fi
done

if [ -n "${LECTURA_TOKEN:-}" ]; then
  c="$(pedir con "$BASE/api/lectura/ventas" con-token)"
  cc="$(cab con cache-control)"
  [ "$c" = 200 ] && okl "con token ⇒ 200" || rojo "con token ⇒ $c (esperaba 200; 401 = token inválido o la cabecera no llegó al backend)"
  case "$cc" in *no-store*) okl "con token: Cache-Control '$cc'" ;; *) rojo "con token: Cache-Control '$cc'";; esac
  c="$(pedir mcpcon "$BASE/api/lectura/mcp" con-token "$INIT")"
  ct="$(cab mcpcon content-type)"; cc="$(cab mcpcon cache-control)"
  [ "$c" = 200 ] && okl "MCP initialize con token ⇒ 200" || rojo "MCP initialize con token ⇒ $c (esperaba 200)"
  case "$ct" in *application/json*) okl "MCP initialize JSON ('$ct')" ;; *) rojo "MCP initialize Content-Type '$ct' (esperaba application/json, nunca text/event-stream)";; esac
  case "$cc" in *no-store*) okl "MCP con token: Cache-Control '$cc'" ;; *) rojo "MCP con token: Cache-Control '$cc'";; esac
  grep -q '"protocolVersion"' "$TMP/mcpcon.b" && okl "MCP initialize trae protocolVersion" || rojo "MCP initialize sin protocolVersion: $(head -c 160 "$TMP/mcpcon.b")"
  c="$(pedir mcplist "$BASE/api/lectura/mcp" con-token "$LIST")"
  n="$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const t=(r.result&&r.result.tools||[]).map(x=>x.name).sort().join(",");process.stdout.write(t)' "$TMP/mcplist.b" 2>/dev/null)"
  [ "$c" = 200 ] && [ "$n" = "finanzas,mas_vendido,ventas" ] && okl "MCP tools/list ⇒ 200 con 3 herramientas ($n)" || rojo "MCP tools/list ⇒ $c, herramientas '$n' (esperaba finanzas,mas_vendido,ventas)"
else
  echo "NO MEDIDO  con token ⇒ 200 en REST y MCP initialize/tools/list (falta LECTURA_TOKEN en el entorno; no se pide por chat)"
fi
[ "$ROJOS" -eq 0 ] && { echo "VERDE LEC-16 + LMCP-13 contra $BASE"; exit 0; }
echo "ROJO LEC-16 + LMCP-13 contra $BASE: $ROJOS fallos"; exit 1
