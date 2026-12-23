#!/usr/bin/env bash
#
# mkt-server-diag-canary.sh — ¿la instrumentación de E2E-MED-LOAD sigue produciendo evidencia,
# sin filtrar el entorno?                                                                 · devops
# =============================================================================
# Sin red externa ni Next: un `next` de mentira (mismo argv que `next start`) atiende en un puerto
# local, lanzado por un `npx` de mentira desde measurement-e2e-run.sh DE VERDAD. Se exige:
#   · registro: arranque, petición, cabeceras, fin y latido; la query NUNCA sale;
#   · petición colgada ⇒ foto con ss, /proc e informe de Node; `kill -STOP` ⇒ foto «latido parado»;
#   · ni el centinela del entorno ni el bloque de entorno aparecen en la carpeta;
#   · verde ⇒ no queda carpeta; rojo ⇒ queda, con el rc de la corrida;
#   · otro proceso node con el mismo NODE_OPTIONS no registra nada;
#   · la puerta de publicación muerde (secreto, entorno, fichero ajeno);
#   · e2e.yml sigue pasando la carpeta y subiéndola al fallar.
# Uso: ./scripts/mkt-server-diag-canary.sh
# =============================================================================
set -uo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN="$ROOT_DIR/scripts/measurement-e2e-run.sh"
GATE="$ROOT_DIR/scripts/check-mkt-diag-artifact.sh"
WF="$ROOT_DIR/.github/workflows/e2e.yml"
BASE="$(mktemp -d -t mkt-diag-canario-XXXXXX)"; trap 'rm -rf "$BASE"' EXIT
FALLOS=0; PASADAS=0
ok()  { PASADAS=$((PASADAS+1)); printf '\033[1;32m  ✔ %s\033[0m\n' "$*"; }
bad() { FALLOS=$((FALLOS+1));  printf '\033[1;31m  ✗ %s\033[0m\n' "$*"; }
exige() { local n="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$n"; else bad "$n"; fi; }
niega() { local n="$1"; shift; if "$@" >/dev/null 2>&1; then bad "$n"; else ok "$n"; fi; }

mkdir -p "$BASE/bin" "$BASE/app/node_modules/.bin"
cat > "$BASE/app/node_modules/.bin/next" <<'JS'
const http = require('node:http');
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/colgada')) { res.writeHead(200); res.write('a'); return; }
  res.end('ok');
});
srv.listen(0, '127.0.0.1', () => require('node:fs').writeFileSync(process.env.FAKE_PORT_FILE, String(srv.address().port)));
JS
cat > "$BASE/bin/npx" <<'NPX'
#!/usr/bin/env bash
[[ " $* " == *" --list "* ]] && { echo "Total: 1 test in 1 file"; exit 0; }
rm -f "$FAKE_PORT_FILE"
node "$FAKE_APP/node_modules/.bin/next" start & srv=$!
trap 'kill -KILL "$srv" 2>/dev/null' EXIT
for _ in $(seq 100); do [ -s "$FAKE_PORT_FILE" ] && break; sleep 0.1; done
url="http://127.0.0.1:$(cat "$FAKE_PORT_FILE")"
curl -s -m 5 "$url/ok?token=NOREGISTRAR" >/dev/null
case "$FAKE_CASO" in
  colgada) curl -s -m 7 "$url/colgada" >/dev/null ;;
  parado)  sleep 1.5; kill -STOP "$srv"; sleep 7 ;;
  *)       sleep 1.5 ;;
esac
exit "${FAKE_RUN:-0}"
NPX
chmod +x "$BASE/bin/npx"

# Centinela armado en ejecución (no hay ningún literal con forma de secreto en el repo).
CENTINELA="canario-$$-${RANDOM}${RANDOM}"
corre() { # <caso> <rc de la corrida> <carpeta>
  env -u GITHUB_OUTPUT -u NODE_OPTIONS -u MKT_SERVER_DIAG_KEEP PATH="$BASE/bin:$PATH" \
    FAKE_APP="$BASE/app" FAKE_PORT_FILE="$BASE/port" FAKE_CASO="$1" FAKE_RUN="$2" \
    CANARIO_SECRET_TOKEN="$CENTINELA" CANARIO_VAR_CUALQUIERA="otra-$CENTINELA" \
    MKT_SERVER_DIAG_DIR="$3" E2E_MKT_ON_PORT="$PUERTO_SS" \
    MKT_DIAG_STALL_OPEN_S=2 MKT_DIAG_STALL_HB_S=3 MKT_DIAG_STALL_SILENCE_S=600 MKT_DIAG_COOLDOWN_S=60 \
    "$RUN" on >"$BASE/salida-$1" 2>&1
}
# El puerto real lo elige el sistema; para que `ss` filtre por él se reserva uno antes.
PUERTO_SS="$(node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})')"
sed -i "s/srv.listen(0,/srv.listen(${PUERTO_SS},/" "$BASE/app/node_modules/.bin/next"

printf '\n\033[1m== mkt-server-diag canario ==\033[0m\n'
D="$BASE/d-colgada"; corre colgada 1 "$D"; rc=$?
exige "rojo conserva el rc de la corrida (1)" test "$rc" -eq 1
for t in start conn req cabeceras fin cierre latido; do exige "registro: línea «$t»" grep -q "\"t\":\"$t\"" "$D/requests.ndjson"; done
niega "la query no se registra" grep -r NOREGISTRAR "$D"
exige "petición colgada ⇒ foto con motivo" grep -q 'abierta(s) > 2 s' "$D/snapshot-01.json"
exige "foto: ss del puerto" grep -q ":${PUERTO_SS}" "$D/snapshot-01.json"
exige "foto: hilos del servidor" grep -q '"wchan"' "$D/snapshot-01.json"
exige "foto: informe de Node con pila y libuv" grep -q '"javascriptStack"' "$D/snapshot-01-node-report.json"
exige "informe: manejadores de libuv" grep -q '"type": "tcp"' "$D/snapshot-01-node-report.json"
niega "el centinela del entorno no está en la carpeta" grep -rF "$CENTINELA" "$D"
niega "no hay bloque de entorno ni línea de comandos" grep -rE 'environmentVariables|commandLine' "$D"
exige "la puerta aprueba la carpeta" "$GATE" "$D"

D="$BASE/d-parado"; corre parado 1 "$D"
exige "kill -STOP ⇒ foto «latido parado»" grep -q 'latido parado' "$D/snapshot-01.json"
exige "kill -STOP ⇒ la foto ve el proceso detenido (T)" grep -q '"estado": "T"' "$D/snapshot-01.json"

D="$BASE/d-verde"; corre verde 0 "$D"; rc=$?
exige "verde ⇒ rc 0" test "$rc" -eq 0
niega "verde ⇒ no queda nada que subir" test -e "$D"

mkdir -p "$BASE/d-ajeno"
MKT_DIAG_DIR="$BASE/d-ajeno" NODE_OPTIONS="--require=$ROOT_DIR/scripts/mkt-server-diag/hook.cjs" node -e 'require("http")'
niega "un node que no es «next start» no registra" test -e "$BASE/d-ajeno/requests.ndjson"

planta() { local d; d="$(mktemp -d "$BASE/g-XXXXXX")"; echo '{"t":"latido"}' > "$d/requests.ndjson"; echo "$d"; }
exige "puerta: control limpio" "$GATE" "$(planta)"
d="$(planta)"; echo "sk_""live_$(printf 'a%.0s' {1..24})" >> "$d/requests.ndjson"; niega "puerta: forma de secreto ⇒ rojo" "$GATE" "$d"
d="$(planta)"; echo '{"environmentVariables":{}}' > "$d/snapshot-01.json"; niega "puerta: bloque de entorno ⇒ rojo" "$GATE" "$d"
d="$(planta)"; : > "$d/report.20260101.json"; niega "puerta: informe crudo (fichero ajeno) ⇒ rojo" "$GATE" "$d"
d="$(planta)"; echo "$CENTINELA" >> "$d/requests.ndjson"
niega "puerta: valor de una variable *_TOKEN ⇒ rojo" env CANARIO_SECRET_TOKEN="$CENTINELA" "$GATE" "$d"

exige "e2e.yml pasa la carpeta al paso E2E" grep -q 'MKT_SERVER_DIAG_DIR: ' "$WF"
exige "e2e.yml sube el diagnóstico solo al fallar" grep -q "matrix.mode == 'on' && steps.mkt_e2e.outcome == 'failure'" "$WF"

printf '\n'
if [ "$FALLOS" -gt 0 ]; then
  for f in "$BASE"/salida-*; do echo "--- ${f##*/}"; tail -15 "$f"; done
  printf '\033[1;31mROJO: %s/%s casos fallaron.\033[0m\n' "$FALLOS" "$((FALLOS+PASADAS))"; exit 1
fi
printf '\033[1;32mVERDE: %s/%s casos: el registro y los volcados de E2E-MED-LOAD siguen vivos.\033[0m\n' "$PASADAS" "$PASADAS"
