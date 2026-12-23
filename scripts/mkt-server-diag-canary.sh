#!/usr/bin/env bash
#
# mkt-server-diag-canary.sh — ¿la instrumentación de E2E-MED-LOAD sigue produciendo evidencia,
# sin filtrar el entorno?                                                                 · devops
# =============================================================================
# Sin red externa ni Next: un `next` de mentira (mismo argv que `next start`) atiende en un puerto
# local, lanzado por un `npx` de mentira desde measurement-e2e-run.sh DE VERDAD. Se exige:
#   · registro: arranque, petición, cabeceras, fin, latido, sockets con bytes y salientes (`fetch` y
#     `http`: inicio, enviada, cabeceras, fin, error); la query y los tokens de la ruta NUNCA salen;
#   · foto: salientes sin terminar, bytes por socket y `ss` de los dos puertos;
#   · el informe CRUDO de Node sale ya sin entorno; la carpeta ajena o del repo se RECHAZA sin borrar;
#   · el guion borra lo que la puerta rechaza y siempre dice «N peticiones, M fotos»;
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
const api = Number(process.env.FAKE_API_PORT || 0);
// Stub de API: `/lenta` no contesta nunca.
const stub = http.createServer((req, res) => { if (!req.url.startsWith('/lenta')) res.end('ok'); });
if (api) stub.listen(api, '127.0.0.1');
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/colgada')) {
    res.writeHead(200);
    res.write('a');
    if (api) fetch(`http://127.0.0.1:${api}/lenta?k=NOREGISTRAR`).catch(() => {});
    return;
  }
  if (req.url.startsWith('/saliente')) {
    const base = `http://127.0.0.1:${api}`;
    Promise.all([
      fetch(`${base}/por-fetch?k=NOREGISTRAR`).then((r) => r.text()),
      new Promise((ok) => http.get(`${base}/por-http?k=NOREGISTRAR`, (r) => r.on('end', ok).resume())),
      fetch(`http://127.0.0.1:${process.env.FAKE_CERRADO}/cerrado`).catch(() => {}),
      new Promise((ok) => http.get(`http://127.0.0.1:${process.env.FAKE_CERRADO}/cerrado-http`).on('error', ok)),
    ]).then(() => res.end('ok'));
    return;
  }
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
curl -s -m 5 "$url/saliente" >/dev/null
curl -s -m 5 "$url/orden/TOKENENRUTA0123456789abcd/e%79JhbGciOiJIUzI1NiJ9" >/dev/null
curl -s -m 5 "$url/ok?token=NOREGISTRAR" >/dev/null
case "$FAKE_CASO" in
  colgada) curl -s -m 7 "$url/colgada" >/dev/null ;;
  parado)  sleep 1.5; kill -STOP "$srv"; sleep 7 ;;
  sucio)   sleep 1.5; echo "$FAKE_PLANTA" >> "$MKT_DIAG_DIR/requests.ndjson" ;;
  mudo)    rm -f "$MKT_DIAG_DIR/requests.ndjson" ;;
  *)       sleep 1.5 ;;
esac
exit "${FAKE_RUN:-0}"
NPX
chmod +x "$BASE/bin/npx"

# Centinela armado en ejecución (no hay ningún literal con forma de secreto en el repo).
CENTINELA="canario-$$-${RANDOM}${RANDOM}"
corre() { # <caso> <rc de la corrida> <carpeta>
  env -u GITHUB_OUTPUT -u NODE_OPTIONS -u MKT_SERVER_DIAG_KEEP PATH="$BASE/bin:$PATH" \
    FAKE_APP="$BASE/app" FAKE_PORT_FILE="$BASE/port" FAKE_CASO="$1" FAKE_RUN="$2" FAKE_API_PORT="$PUERTO_API" \
    E2E_MKT_ON_API_PORT="$PUERTO_API" FAKE_CERRADO="$PUERTO_CERRADO" FAKE_PLANTA="sk_""live_abcdefghij0123456789" \
    "$VAR_CENTINELA=$CENTINELA" CANARIO_VAR_CUALQUIERA="otra-$CENTINELA" \
    MKT_SERVER_DIAG_DIR="$3" E2E_MKT_ON_PORT="$PUERTO_SS" \
    MKT_DIAG_STALL_OPEN_S=2 MKT_DIAG_STALL_HB_S=3 MKT_DIAG_STALL_SILENCE_S=600 MKT_DIAG_COOLDOWN_S=60 \
    "$RUN" on >"$BASE/salida-$1" 2>&1
}
# El puerto real lo elige el sistema; para que `ss` filtre por él se reserva uno antes.
libre() { node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})'; }
# PUERTO_CERRADO: nadie escucha (no vale el 1: `fetch` lo veta antes de intentar conectar).
PUERTO_SS="$(libre)"; PUERTO_API="$(libre)"; PUERTO_CERRADO="$(libre)"
# El nombre va en una variable para no escribir en el repo una asignación que parezca un secreto
# (scripts/gen-published-secrets-manifest.sh la recogería).
VAR_CENTINELA="CANARIO_SECRET""_TOKEN"
sed -i "s/srv.listen(0,/srv.listen(${PUERTO_SS},/" "$BASE/app/node_modules/.bin/next"

printf '\n\033[1m== mkt-server-diag canario ==\033[0m\n'
D="$BASE/d-colgada"; corre colgada 1 "$D"; rc=$?
exige "rojo conserva el rc de la corrida (1)" test "$rc" -eq 1
for t in start conn req cabeceras fin cierre latido; do exige "registro: línea «$t»" grep -q "\"t\":\"$t\"" "$D/requests.ndjson"; done
niega "la query no se registra" grep -r NOREGISTRAR "$D"
niega "el token de la ruta no se registra" grep -rE 'TOKENENRUTA|JhbGci' "$D"
exige "ruta recortada, con su prefijo" grep -q '"p":"/orden/<recortado:' "$D/requests.ndjson"
exige "req con bytes del socket" grep -qE '"t":"req".*"bytesRead":[1-9]' "$D/requests.ndjson"
exige "latido de sockets vivos con bytes" grep -qE '"t":"sockets".*"bytesRead":[1-9].*"bytesWritten":' "$D/requests.ndjson"
exige "conexión cerrada con bytes leídos y escritos" grep -qE '"t":"conn-cerrada".*"bytesRead":[1-9].*"bytesWritten":[1-9].*"bytesSinPeticion":' "$D/requests.ndjson"
for via in fetch http; do
  exige "saliente por $via: inicio con destino y ruta" grep -q "\"t\":\"sal-inicio\".*\"via\":\"$via\",\"destino\":\"127.0.0.1:${PUERTO_API}\".*\"p\":\"/por-$via\"" "$D/requests.ndjson"
done
exige "saliente fetch: enviada" grep -q '"t":"sal-enviada"' "$D/requests.ndjson"
exige "saliente: cabeceras con estado" grep -qE '"t":"sal-cabeceras","s":[0-9]+,"ms":[0-9]+,"status":200' "$D/requests.ndjson"
exige "saliente: fin (fetch y http)" test "$(grep -c '"t":"sal-fin"' "$D/requests.ndjson")" -ge 2
exige "saliente: error (uno por fetch y otro por http)" test "$(grep -c '"t":"sal-error".*ECONNREFUSED' "$D/requests.ndjson")" -eq 2
exige "foto: la saliente colgada, ya enviada" grep -qz '"salientesAbiertas": \[[^]]*"/lenta"[^]]*"enviada": true' "$D/snapshot-01.json"
exige "foto: bytes por socket del servidor" grep -qz '"socketsDelServidor": {.*"bytesRead"' "$D/snapshot-01.json"
exige "foto: ss del puerto del stub" grep -qzE "\"ss\": \[[^]]*:${PUERTO_API}[^0-9]" "$D/snapshot-01.json"
exige "la salida cuenta peticiones y fotos" grep -qE '\[mkt-diag\] [1-9][0-9]* peticiones, [1-9][0-9]* salientes, 1 fotos' "$BASE/salida-colgada"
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
exige "verde ⇒ aun así dice que enganchó" grep -qE '\[mkt-diag\] [1-9][0-9]* peticiones, [0-9]+ salientes, 0 fotos' "$BASE/salida-verde"

D="$BASE/d-mudo"; corre mudo 0 "$D"
exige "sin ninguna petición registrada ⇒ aviso" grep -q '::warning title=E2E-MED-LOAD sin registro' "$BASE/salida-mudo"

D="$BASE/d-sucio"; corre sucio 1 "$D"; rc=$?
exige "rojo con contenido prohibido: conserva el rc" test "$rc" -eq 1
exige "el guion pasa la puerta (la llama)" grep -q 'Diagnóstico NO publicable' "$BASE/salida-sucio"
niega "lo que la puerta rechaza se borra" test -e "$D"

# EML-S2: rutas que el guion no puede borrar.
rechaza() { # <nombre> <ruta> <fichero que debe seguir>
  corre verde 0 "$2"; local rc=$?
  if [ "$rc" -eq 2 ] && [ -e "$3" ] && grep -q 'MKT_SERVER_DIAG_DIR no vale' "$BASE/salida-verde"; then ok "rechaza $1"; else bad "rechaza $1 (rc=$rc)"; fi
}
# Copia mínima del repo: si el candado se rompe, lo que se borra es la copia.
REPO_FALSO="$BASE/padre/repo"; mkdir -p "$REPO_FALSO/frontend/e2e"
cp -R "$ROOT_DIR/scripts" "$REPO_FALSO/"; : > "$REPO_FALSO/frontend/e2e/spec.ts"; : > "$REPO_FALSO/frontend/playwright.measurement-on.config.ts"
RUN_REAL="$RUN"; RUN="$REPO_FALSO/scripts/measurement-e2e-run.sh"
SPEC_FALSO="$REPO_FALSO/frontend/e2e/spec.ts"
rechaza "una ruta relativa (aunque caiga fuera del repo)" ../../../rel-nueva "$SPEC_FALSO"
rechaza "una carpeta nueva dentro del repo" "$REPO_FALSO/diag-nueva" "$SPEC_FALSO"
: > "$BASE/padre/.mkt-diag-propia"
rechaza "una carpeta que contiene al repo (aun con marcador)" "$BASE/padre" "$SPEC_FALSO"
mkdir -p "$BASE/ajena"; : > "$BASE/ajena/dato"
rechaza "una carpeta con contenido ajeno" "$BASE/ajena" "$BASE/ajena/dato"
mkdir -p "$BASE/vacia"; ln -s "$BASE/vacia" "$BASE/enlace"
rechaza "un enlace simbólico (a una carpeta vacía)" "$BASE/enlace" "$BASE/enlace"
RUN="$RUN_REAL"
mkdir -p "$BASE/propia"; : > "$BASE/propia/.mkt-diag-propia"; : > "$BASE/propia/viejo"
corre verde 0 "$BASE/propia"; exige "acepta (y borra) una carpeta que él creó" test ! -e "$BASE/propia"

# El informe CRUDO, antes del filtro de watch.cjs, ya no debe traer entorno.
mkdir -p "$BASE/raw" "$BASE/raw-reg"; rm -f "$BASE/port"
env "$VAR_CENTINELA=$CENTINELA" FAKE_PORT_FILE="$BASE/port" MKT_DIAG_DIR="$BASE/raw-reg" MKT_DIAG_RAW_DIR="$BASE/raw" \
  NODE_OPTIONS="--require=$ROOT_DIR/scripts/mkt-server-diag/hook.cjs" node "$BASE/app/node_modules/.bin/next" start >/dev/null 2>&1 & SRV=$!
for _ in $(seq 100); do [ -s "$BASE/port" ] && break; sleep 0.1; done
kill -USR2 "$SRV"; sleep 1.5; kill "$SRV"; wait "$SRV" 2>/dev/null
exige "informe crudo generado" grep -rq '"javascriptStack"' "$BASE/raw"
niega "informe crudo sin bloque de entorno ni su valor" grep -rE "environmentVariables|$CENTINELA" "$BASE/raw"

mkdir -p "$BASE/d-ajeno"
MKT_DIAG_DIR="$BASE/d-ajeno" NODE_OPTIONS="--require=$ROOT_DIR/scripts/mkt-server-diag/hook.cjs" node -e 'require("http")'
niega "un node que no es «next start» no registra" test -e "$BASE/d-ajeno/requests.ndjson"

planta() { local d; d="$(mktemp -d "$BASE/g-XXXXXX")"; echo '{"t":"latido"}' > "$d/requests.ndjson"; echo "$d"; }
exige "puerta: control limpio" "$GATE" "$(planta)"
d="$(planta)"; echo "sk_""live_$(printf 'a%.0s' {1..24})" >> "$d/requests.ndjson"; niega "puerta: forma de secreto ⇒ rojo" "$GATE" "$d"
d="$(planta)"; echo '{"environmentVariables":{}}' > "$d/snapshot-01.json"; niega "puerta: bloque de entorno ⇒ rojo" "$GATE" "$d"
d="$(planta)"; : > "$d/report.20260101.json"; niega "puerta: informe crudo (fichero ajeno) ⇒ rojo" "$GATE" "$d"
d="$(planta)"; echo "$CENTINELA" >> "$d/requests.ndjson"
niega "puerta: valor de una variable *_TOKEN ⇒ rojo" env "$VAR_CENTINELA=$CENTINELA" "$GATE" "$d"
# EML-S1: cada burla, un caso. Las muestras se arman aquí (nada con forma de secreto en el repo).
burla() { local d; d="$(planta)"; printf '%s\n' "$2" >> "$d/requests.ndjson"; shift 2; local n="${BURLA}"; niega "puerta: $n ⇒ rojo" env "$@" "$GATE" "$d"; }
J="eyJ""hbGciOiJIUzI1NiJ9"
BURLA="JWT con %2E";            burla x "$J%2E$J%2Esig" A=b
AR="@"
for esq in https mysql amqp; do BURLA="$esq con clave en la URL"; burla x "$(printf '%s://%s:%s%shost/x' "$esq" u "c$$" "$AR")" A=b; done
BURLA="sk-ant-…";               burla x "$(printf 'sk-%s-%s' ant "api03-$(printf 'a%.0s' {1..12})")" A=b
V="v4l0r-$$"
# El NOMBRE de la variable también va armado: una asignación literal entraría en el manifiesto.
asigna() { printf '%s_%s=%s' "$1" "$2" "$3"; }
for par in SMTP:PASS APP:PEPPER smtp:password mi_api:key; do BURLA="valor de ${par/:/_}"; burla x "$V" "$(asigna "${par%:*}" "${par#*:}" "$V")"; done
C6="zq$((1000+RANDOM%8999))"
BURLA="valor de 6 caracteres";  burla x "$C6" "$(asigna OTRA KEY "$C6")"
BARRA="c$$/secreta"
BURLA="valor %-codificado";     burla x "%63$$%2Fsecreta" "$(asigna OTRA TOKEN "$BARRA")"
COMILLA="c$$/con\"comilla"
BURLA="valor escapado en JSON"; burla x "\\u0063$$\\/con\\\"comilla" "$(asigna OTRA TOKEN "$COMILLA")"
BURLA="valor en base64";        burla x "$(printf '%s' "$V-largo" | base64)" "$(asigna OTRA SECRET "$V-largo")"
d="$(planta)"; echo dato > "$BASE/fuera"; ln -s "$BASE/fuera" "$d/final.txt"; niega "puerta: enlace simbólico con nombre permitido ⇒ rojo" "$GATE" "$d"
d="$(planta)"; mkdir "$d/snapshot-01.json"; niega "puerta: subcarpeta ⇒ rojo" "$GATE" "$d"

exige "e2e.yml pasa la carpeta al paso E2E" grep -q 'MKT_SERVER_DIAG_DIR: ' "$WF"
# El bloque del paso de subida, y su `if` EXACTO (un `|| always()` añadido es rojo).
SUBIDA="$(awk '/- name: Subir diagnóstico del servidor/{f=1;print;next} f&&/^      - |^  [a-z]/{exit} f' "$WF" | sed 's/^ *//')"
exige "e2e.yml sube el diagnóstico solo al fallar" grep -qxF "if: \${{ !cancelled() && matrix.mode == 'on' && steps.mkt_e2e.outcome == 'failure' }}" <<<"$SUBIDA"
exige "e2e.yml sube la misma carpeta que pasa" grep -qxF 'path: ${{ runner.temp }}/mkt-server-diag' <<<"$SUBIDA"

printf '\n'
if [ "$FALLOS" -gt 0 ]; then
  for f in "$BASE"/salida-*; do echo "--- ${f##*/}"; tail -15 "$f"; done
  printf '\033[1;31mROJO: %s/%s casos fallaron.\033[0m\n' "$FALLOS" "$((FALLOS+PASADAS))"; exit 1
fi
printf '\033[1;32mVERDE: %s/%s casos: el registro y los volcados de E2E-MED-LOAD siguen vivos.\033[0m\n' "$PASADAS" "$PASADAS"
