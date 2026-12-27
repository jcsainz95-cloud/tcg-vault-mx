#!/usr/bin/env bash
#
# check-e2e-suite-hang-canary.sh — «una suite colgada es ROJO CON MOTIVO, no un cancelled mudo de 6 h»  · devops
# =============================================================================
# DE DÓNDE VIENE (2026-10-19, DEVOPS_NOTES §102): `backend-e2e` (e2e.yml) se colgaba en «Test de
# integración» hasta que GitHub lo cortaba a las 6 h (run 39152042442 en `production`: paso 358,9 min,
# job `cancelled`, `e2e-ok` = failure sin decir por qué). Ahora el paso tiene presupuesto propio
# (`timeout` 35 min) y escribe `colgada=1`, el veredicto de fase lo nombra `suite-colgada` y `e2e-ok`
# lo dice. Este canario EJECUTA los `run:` REALES de e2e.yml (scripts/run-workflow-step.sh) con un
# `npm` de mentira y resultados simulados de pasos/jobs, y exige el veredicto correcto:
#
#   A · paso «Test de integración» (presupuesto E2E_SUITE_TIMEOUT=2s):
#       cuelgue sin resumen ⇒ rc 1 «SE COLGÓ» + «no llegó a imprimir» · cuelgue tras el resumen de
#       jest ⇒ rc 1 «handles abiertos» · tests en rojo ⇒ rc 1 SIN «SE COLGÓ» · verde ⇒ rc 0.
#   B · «Veredicto de fase»: success ⇒ suite-verde · failure+colgada ⇒ suite-colgada ·
#       cancelled ⇒ suite-colgada · failure sin colgada ⇒ suite-roja · tests skipped + Install
#       failure ⇒ infra-muerta (paso Install).
#   C · `e2e-ok` «Resumen»: failure+suite-colgada y cancelled+suite-colgada ⇒ rc 1 «SE COLGÓ» ·
#       failure+suite-roja ⇒ rc 1 «CORRIÓ y falló» sin «COLGÓ» · success ⇒ rc 0.
#   SIN MEMORIA (2026-10-26, run 40283150245: rc 134 + «JavaScript heap out of memory», 0 FAIL, leído como
#   suite-roja): A · jest recibe NODE_OPTIONS de scripts/integration-heap.sh y --logHeapUsage (informe de
#   pico; aviso al 80 %) · firma de V8, rc 134 sin firma y rc 137 antes del presupuesto ⇒ «SIN MEMORIA», no
#   «SE COLGÓ» · B · sin_memoria=1 ⇒ suite-sin-memoria · C · e2e-ok lo nombra, no «CORRIÓ y falló».
#   PARTES (2026-12-09, DEVOPS_NOTES §102.3: la suite corre en N partes con `jest --shard`): A · la parte
#   de la matriz llega a jest como --shard=i/N; sin matriz, la suite entera; una parte inválida (3/2) es rojo
#   de devops sin correr nada · B · parte inválida ⇒ infra-muerta y el fichero de fase dice «parte i/N» ·
#   D · `e2e-ok` junta las partes: la fase más grave gana, cada parte se lista y si FALTA una (o ninguna
#   llegó) BE_PARTES_OK=0 · C · success sin todas las partes ⇒ rojo («NO llegaron»).
# Uso: ./scripts/check-e2e-suite-hang-canary.sh [N]      (sin red, sin Docker, ~30 s por ronda)
# =============================================================================
set -uo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN="$ROOT_DIR/scripts/run-workflow-step.sh"; WF=.github/workflows/e2e.yml
N="${1:-1}"
BASE="$(mktemp -d -t hang-canario-XXXXXX)"; trap 'rm -rf "$BASE"' EXIT
FALLOS=0; PASADAS=0
ok()  { PASADAS=$((PASADAS+1)); printf '\033[1;32m  ✔ %s\033[0m\n' "$*"; }
bad() { FALLOS=$((FALLOS+1));  printf '\033[1;31m  ✗ %s\033[0m\n' "$*"; }

# npm de mentira: lo que haga lo decide FAKE_NPM.
mkdir -p "$BASE/bin"
cat > "$BASE/bin/npm" <<'NPM'
#!/usr/bin/env bash
# Lo que el paso le entrega a jest: el heap (NODE_OPTIONS) y si pidió --logHeapUsage. Sin ese flag, jest
# no imprime «MB heap size» y el informe de heap queda vacío (lo que comprueba el caso «verde»).
echo "npm-ve heap=$(grep -oE -- "--max-old-space-size=[0-9]+" <<<"${NODE_OPTIONS:-}" | tail -1)"
echo "npm-ve shard=$(grep -oE -- "--shard=[0-9]+/[0-9]+" <<<" $* " || echo ninguno)"
H=""; case " $* " in *" --logHeapUsage "*) H=", ${FAKE_HEAP_MB:-1700} MB heap size" ;; esac
case "${FAKE_NPM:-}" in
  cuelga)         echo "RUNS test/integration/a.e2e-spec.ts"; exec sleep 300 ;;
  cuelga-resumen) echo "PASS test/integration/a.e2e-spec.ts"; echo "Tests:       3 passed, 3 total"
                  echo "Jest did not exit one second after the test run has completed."; exec sleep 300 ;;
  rojo)           echo "FAIL test/integration/a.e2e-spec.ts (1.0 s$H)"; echo "Tests:       1 failed, 2 passed, 3 total"; exit 1 ;;
  verde)          echo "PASS test/integration/a.e2e-spec.ts (1.0 s$H)"; echo "PASS test/integration/b.e2e-spec.ts (1.0 s$H)"
                  echo "Test Suites: 2 passed, 2 total"; echo "Tests:       3 passed, 3 total"; exit 0 ;;
  # Lo medido en run 40283150245: PASS sin FAIL, la firma de V8 por stderr y muerte por SIGABRT (rc 134).
  oom)            echo "PASS test/integration/a.e2e-spec.ts (1.0 s$H)"
                  echo "FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory" >&2
                  exec sh -c 'kill -ABRT $$' ;;
  oom-sin-firma)  echo "PASS test/integration/a.e2e-spec.ts (1.0 s$H)"; exec sh -c 'kill -ABRT $$' ;;
  # OOM killer del kernel: SIGKILL (rc 137) mucho ANTES del presupuesto de tiempo.
  oom-kernel)     echo "PASS test/integration/a.e2e-spec.ts (1.0 s$H)"; exec sh -c 'kill -KILL $$' ;;
  *)              echo "FAKE_NPM sin definir"; exit 99 ;;
esac
NPM
chmod +x "$BASE/bin/npm"

# caso <rc esperado> <nombre> <debe contener> <no debe contener|-> <job> <paso> [VAR=valor…]
caso() {
  local esp="$1" nombre="$2" debe="$3" nodebe="$4" job="$5" paso="$6"; shift 6
  # `timeout 60`: si alguien quita el presupuesto del paso, el canario no se cuelga con él: sale rojo.
  local out rc; out="$(env "$@" PATH="$BASE/bin:$PATH" timeout 60 "$RUN" "$WF" "$job" "$paso" --root "$ROOT_DIR" 2>&1)"; rc=$?
  if [ "$rc" -ne "$esp" ]; then bad "$nombre — rc=$rc, esperaba $esp. $(grep -E '::error|fase=' <<<"$out" | head -2 | tr '\n' ' ')"; return; fi
  if [[ "$out" != *"$debe"* ]]; then bad "$nombre — rc=$rc correcto pero no dice «$debe»"; return; fi
  if [ "$nodebe" != "-" ] && [[ "$out" == *"$nodebe"* ]]; then bad "$nombre — dice «$nodebe» y no debía"; return; fi
  ok "$nombre — rc=$rc («$debe»)"
}
fase() { printf '{"steps.secrets.outcome":"success","steps.provider_guard.outcome":"success","steps.script_guard.outcome":"success","steps.setup_node.outcome":"success","steps.install.outcome":"%s","steps.s3.outcome":"success","steps.prisma.outcome":"success","steps.seed.outcome":"success","steps.tests.outcome":"%s","steps.tests.outputs.colgada":"%s","steps.tests.outputs.colgada_motivo":"motivo-canario","steps.tests.outputs.sin_memoria":"%s","steps.tests.outputs.sin_memoria_motivo":"motivo-oom-canario"}' "$1" "$2" "$3" "${4:-}"; }
# §102.3: la fase llega a «Resumen» por GITHUB_ENV (FASE/PASO/BE_PARTES_OK, los escribe el paso que junta las
# partes), no por `needs.backend-e2e.outputs`. ok_job solo simula los `needs.*.result`.
ok_job() { printf '{"needs.backend-e2e.result":"%s","needs.frontend-e2e.result":"success","needs.measurement-e2e.result":"success"}' "$1"; }
mx() { printf '{"matrix.shard":"%s","matrix.of":"%s"}' "$1" "$2"; }
fase_mx() { fase "$@" | sed 's/}$/,"matrix.shard":"1","matrix.of":"2"}/'; }
fase_inv() { fase success failure '' | sed 's/}$/,"steps.tests.outputs.parte_invalida":"1","matrix.shard":"3","matrix.of":"2"}/'; }
# partes <dir> <parte:de:fase:specs>…  — deja los ficheros como los deja download-artifact (uno por carpeta).
partes() {
  local dir="$1"; shift; rm -rf "$dir"; mkdir -p "$dir/be-fase"
  for e in "$@"; do IFS=: read -r p d f n <<<"$e"; mkdir -p "$dir/be-fase/backend-e2e-fase-$p"
    printf 'parte=%s\nde=%s\nfase=%s\npaso=Test de integración (E2E backend)\nspecs=%s\n' "$p" "$d" "$f" "$n" > "$dir/be-fase/backend-e2e-fase-$p/fase.env"; done
  printf '{"runner.temp":"%s"}' "$dir"
}

for ((r=1;r<=N;r++)); do
  printf '\n\033[1m== backend-e2e: cuelgue ≠ rojo — ronda %s/%s ==\033[0m\n' "$r" "$N"
  caso 1 "A · cuelgue sin resumen" "no llegó a imprimir su resumen" - backend-e2e tests FAKE_NPM=cuelga E2E_SUITE_TIMEOUT=2s
  caso 1 "A · cuelgue tras el resumen de jest" "handles abiertos" - backend-e2e tests FAKE_NPM=cuelga-resumen E2E_SUITE_TIMEOUT=2s
  caso 1 "A · tests en rojo (no es cuelgue)" "FAIL test/integration" "SE COLGÓ" backend-e2e tests FAKE_NPM=rojo E2E_SUITE_TIMEOUT=2s
  caso 0 "A · tests verdes" "3 passed" "SE COLGÓ" backend-e2e tests FAKE_NPM=verde E2E_SUITE_TIMEOUT=2s
  # §102 (2026-10-26) · SIN MEMORIA ≠ ROJO — run 40283150245: rc 134 + firma de V8, 236 PASS, 0 FAIL, y se leyó «suite-roja».
  caso 1 "A · tests en rojo no es OOM" "FAIL test/integration" "SIN MEMORIA" backend-e2e tests FAKE_NPM=rojo E2E_SUITE_TIMEOUT=2s
  # `-u NODE_OPTIONS`: en el runner no viene puesta; si viniera exportada, olvidar el `export` no se vería.
  caso 0 "A · jest recibe el heap del presupuesto" "npm-ve heap=--max-old-space-size=6144" "SIN MEMORIA" backend-e2e tests -u NODE_OPTIONS FAKE_NPM=verde E2E_SUITE_TIMEOUT=2s
  caso 0 "A · informe de heap por spec (--logHeapUsage)" "pico 1700 MB" "heap al " backend-e2e tests FAKE_NPM=verde E2E_SUITE_TIMEOUT=2s
  caso 0 "A · pico > 80 % del límite ⇒ aviso antes de morir" "heap al 90%" "SIN MEMORIA" backend-e2e tests FAKE_NPM=verde E2E_SUITE_TIMEOUT=2s E2E_HEAP_MB=1000 FAKE_HEAP_MB=900
  caso 1 "A · OOM con firma de V8 (run 40283150245)" "SIN MEMORIA::V8 agotó el heap" "SE COLGÓ" backend-e2e tests FAKE_NPM=oom E2E_SUITE_TIMEOUT=30s
  caso 1 "A · OOM: cuenta lo que pasó antes de morir" "1 specs PASS y 0 FAIL" "CORRIÓ y falló" backend-e2e tests FAKE_NPM=oom E2E_SUITE_TIMEOUT=30s
  caso 1 "A · SIGABRT (rc 134) sin firma" "abortó con SIGABRT" "SE COLGÓ" backend-e2e tests FAKE_NPM=oom-sin-firma E2E_SUITE_TIMEOUT=30s
  caso 1 "A · SIGKILL antes del presupuesto ⇒ OOM killer, no cuelgue" "OOM killer del kernel" "SE COLGÓ" backend-e2e tests FAKE_NPM=oom-kernel E2E_SUITE_TIMEOUT=30s
  caso 0 "B · success ⇒ suite-verde" "fase=suite-verde" - backend-e2e fase RUN_STEP_EXPRS="$(fase success success '')"
  caso 0 "B · failure + colgada ⇒ suite-colgada" "fase=suite-colgada" "suite-roja" backend-e2e fase RUN_STEP_EXPRS="$(fase success failure 1)"
  caso 0 "B · cancelled (respaldo) ⇒ suite-colgada" "fase=suite-colgada" "suite-roja" backend-e2e fase RUN_STEP_EXPRS="$(fase success cancelled '')"
  caso 0 "B · failure sin colgada ⇒ suite-roja" "fase=suite-roja" "COLGÓ" backend-e2e fase RUN_STEP_EXPRS="$(fase success failure '')"
  caso 0 "B · failure + sin_memoria ⇒ suite-sin-memoria" "fase=suite-sin-memoria" "suite-roja" backend-e2e fase RUN_STEP_EXPRS="$(fase success failure '' 1)"
  caso 0 "B · Install failure ⇒ infra-muerta" "fase=infra-muerta · paso=Install" - backend-e2e fase RUN_STEP_EXPRS="$(fase failure skipped '')"
  caso 1 "C · e2e-ok: failure + suite-colgada" "SE COLGÓ" "CORRIÓ y falló" e2e-ok Resumen RUN_STEP_EXPRS="$(ok_job failure)" FASE=suite-colgada BE_PARTES_OK=1
  caso 1 "C · e2e-ok: cancelled + suite-colgada" "SE COLGÓ" - e2e-ok Resumen RUN_STEP_EXPRS="$(ok_job cancelled)" FASE=suite-colgada BE_PARTES_OK=1
  caso 1 "C · e2e-ok: failure + suite-roja" "CORRIÓ y falló" "COLGÓ" e2e-ok Resumen RUN_STEP_EXPRS="$(ok_job failure)" FASE=suite-roja BE_PARTES_OK=1
  caso 1 "C · e2e-ok: failure + suite-sin-memoria" "SE QUEDÓ SIN MEMORIA" "CORRIÓ y falló" e2e-ok Resumen RUN_STEP_EXPRS="$(ok_job failure)" FASE=suite-sin-memoria BE_PARTES_OK=1
  caso 0 "C · e2e-ok: success" "E2E gate OK" - e2e-ok Resumen RUN_STEP_EXPRS="$(ok_job success)" FASE=suite-verde BE_PARTES_OK=1
  # §102.3 · PARTES
  caso 0 "A · parte 2/2 de la matriz ⇒ jest recibe --shard=2/2" "npm-ve shard=--shard=2/2" "SE COLGÓ" backend-e2e tests RUN_STEP_EXPRS="$(mx 2 2)" FAKE_NPM=verde E2E_SUITE_TIMEOUT=2s
  caso 0 "A · sin matriz ⇒ la suite entera (sin --shard)" "npm-ve shard=ninguno" "SE COLGÓ" backend-e2e tests FAKE_NPM=verde E2E_SUITE_TIMEOUT=2s
  caso 0 "A · parte 1/2 de la matriz ⇒ jest recibe --shard=1/2" "npm-ve shard=--shard=1/2" - backend-e2e tests RUN_STEP_EXPRS="$(mx 1 2)" FAKE_NPM=verde E2E_SUITE_TIMEOUT=2s
  caso 0 "A · parte 3/3 de la matriz ⇒ jest recibe --shard=3/3" "npm-ve shard=--shard=3/3" - backend-e2e tests RUN_STEP_EXPRS="$(mx 3 3)" FAKE_NPM=verde E2E_SUITE_TIMEOUT=2s
  caso 1 "A · cuelgue en una parte ⇒ SE COLGÓ (el presupuesto es por parte)" "no llegó a imprimir su resumen" - backend-e2e tests RUN_STEP_EXPRS="$(mx 1 2)" FAKE_NPM=cuelga E2E_SUITE_TIMEOUT=2s
  caso 2 "A · parte inválida 3/2 ⇒ rojo de devops, no corre nada" "parte inválida" "npm-ve" backend-e2e tests RUN_STEP_EXPRS="$(mx 3 2)" FAKE_NPM=verde E2E_SUITE_TIMEOUT=2s
  caso 0 "B · parte inválida ⇒ infra-muerta" "fase=infra-muerta · paso=Parte de la suite" "suite-roja" backend-e2e fase RUN_STEP_EXPRS="$(fase_inv)"
  caso 0 "B · el fichero de fase dice su parte" "parte 1/2 · fase=suite-verde" - backend-e2e fase RUN_STEP_EXPRS="$(fase_mx success success '')"
  caso 0 "D · 2/2 partes verdes ⇒ verde completo" "fase agregada=suite-verde · partes completas=1" "FALTAN" e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d1" 1:2:suite-verde:131 2:2:suite-verde:130)"
  caso 0 "D · 3/3 partes verdes ⇒ verde completo" "specs ejecutados (suma de partes): 325" "FALTAN" e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d9" 1:3:suite-verde:109 2:3:suite-verde:108 3:3:suite-verde:108)"
  caso 0 "D · falta la parte 3 de 3 ⇒ incompleto" "FALTAN: 3/3" "partes completas=1" e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d10" 1:3:suite-verde:109 2:3:suite-verde:108)"
  caso 0 "D · suma de specs de las partes" "specs ejecutados (suma de partes): 261" - e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d1" 1:2:suite-verde:131 2:2:suite-verde:130)"
  caso 0 "D · verde + roja ⇒ suite-roja" "fase agregada=suite-roja · partes completas=1" - e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d2" 1:2:suite-verde:131 2:2:suite-roja:130)"
  caso 0 "D · colgada + sin memoria ⇒ suite-colgada" "fase agregada=suite-colgada" - e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d3" 1:2:suite-colgada: 2:2:suite-sin-memoria:)"
  caso 0 "D · falta la parte 2 ⇒ incompleto" "FALTAN: 2/2" "partes completas=1" e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d4" 1:2:suite-verde:131)"
  caso 0 "D · ninguna parte llegó ⇒ incompleto" "partes completas=0" "partes completas=1" e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d5")"
  caso 0 "D · partes que no coinciden en N ⇒ incompleto" "partes completas=0" "partes completas=1" e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d6" 1:2:suite-verde:131 2:3:suite-verde:90)"
  # Los valores del fichero de fase van a `seq` y a aritmética de bash: `a[$(cmd)]` se EJECUTARÍA en `$((…))`.
  caso 0 "D · parte no entera ⇒ incompleto" "partes completas=0" "partes completas=1" e2e-ok "Veredicto de backend-e2e por partes" RUN_STEP_EXPRS="$(partes "$BASE/d7" 1:2:suite-verde:131 x:2:suite-verde:130)"
  rm -f "$BASE/pwn"
  caso 0 "D · specs no entero no entra en la aritmética" "partes completas=1" - e2e-ok "Veredicto de backend-e2e por partes" CANARY_PWN="$BASE/pwn" RUN_STEP_EXPRS="$(partes "$BASE/d8" 1:2:suite-verde:131 '2:2:suite-verde:a[$(touch $CANARY_PWN)]')"
  if [ -e "$BASE/pwn" ]; then bad "D · un valor del fichero de fase se EJECUTÓ"; else ok "D · los valores del fichero no se ejecutan"; fi
  caso 1 "C · success sin todas las partes ⇒ rojo" "NO llegaron los veredictos" "E2E gate OK" e2e-ok Resumen RUN_STEP_EXPRS="$(ok_job success)" FASE=suite-verde BE_PARTES_OK=0
done
printf '\n'
if [ "$FALLOS" -gt 0 ]; then printf '\033[1;31mROJO: %s/%s casos fallaron.\033[0m\n' "$FALLOS" "$((FALLOS+PASADAS))"; exit 1; fi
printf '\033[1;32mVERDE: %s/%s casos (N=%s rondas): un cuelgue sale rojo con motivo, distinto de un rojo de aserción.\033[0m\n' "$PASADAS" "$PASADAS" "$N"
