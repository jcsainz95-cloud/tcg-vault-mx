# Encargo `backend`: §FRENO-RETENCION, criterio FR-14 (una variante cuenta UNA vez en el resumen de las 8:00)

Tarea CHICA y cerrada. Módulo de dinero (`pricing` / resumen de gasto): después van `qa` y `seguridad-lead`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion`, rama `claude/freno-retencion`, cabeza `04b974e3` (contrato) sobre `c7aebc25` (código). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx` ni en otra copia. Solo `backend/` y TU sección de `docs/STATUS.md` (150 líneas, tope 150: SUSTITUYE dentro de tu sección). Commits con rutas explícitas; sin push.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-freno3` (con `tmp` como `TMPDIR`), datos `/var/tmp/be-freno3-pg`, puertos SOLO 62000-62499.

## Contrato (manda)
`docs/API_CONTRACT_FRENO_RETENCION.md` (59 líneas, léelo entero): §2, renglón «El bloque C…»: cada `entityId` cuenta **una** vez: `unheld` gana a `run` y `run` a `held`; la fila `run:{uuid}` de tanda no dice variantes y se suma aparte. Criterio **FR-14** (§4). Motivo: `docs/DECISIONES.md`, sección `## §FRENO-RETENCION`, renglón «Ratificado (2026-12-27)» (solo Grep).

## Qué hacer
1. ROJO primero, en `backend/test/integration/freno-retencion-resumen.e2e-spec.ts`: el mismo día y la misma variante con filas `held` + `run` ⇒ solo el renglón `run` (ni «Sigue retenido» ni dos renglones); con `run` + `unheld` ⇒ solo el de `unheld` con su renglón de carta; en los DOS órdenes de llegada, en ES y EN, y con las cuentas ({K}, {M}, {V}) exactas. Añade un caso de control: una fila de tanda `run:{uuid}` con `variants: 3` más una variante `unheld` ⇒ el renglón `run` sigue diciendo 3 (la de tanda no se resta) y el de `unheld` dice 1.
2. El cambio: `backend/src/modules/spend-alerts/spend-digest-sections.ts:226-247` (`brakeFailures`). Nada más cambia de comportamiento: sin esas coincidencias, el correo queda byte a byte igual.
3. Revisa si alguna prueba ACTUAL dependía de ver dos renglones para una misma variante (el arquitecto no lo revisó): dilo con `fichero:línea`. 0 `expect` quitados; si alguno cambia por contrato, cítalo uno por uno.
4. Medir (con `NODE_ENV=test`, `--maxWorkers=2`): las suites `freno-retencion*` y las del resumen (`spend-digest*` de integración y unitarias de `spend-alerts`), unitarias completas, `tsc` (`NODE_OPTIONS=--max-old-space-size=4096`) y lint. La integración completa la corren las compuertas sobre tu cabeza: no la repitas.

## Reglas
Entorno propio y limpio (`env -i PATH="$PATH" HOME="$HOME" …` y archivo propio con valores inventados, sin `APP_BASE_URL` ni `APP_PUBLIC_URL`; una llave inventada no empieza por `sk_test_`); sin llaves de la sesión; red a proveedores vetada antes del primer arranque. `node_modules` copiados con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules`; ⛔ `npm ci`/`npm install`. Postgres con `ulimit -v 3000000`. Sin `new RegExp` armado con argumentos en pruebas; 0 skip/only. `backend/prisma` NO cambia. Máquina compartida (hoy el sistema mató un proceso por memoria): si un comando muere con «Killed», repítelo solo. No existen `ss` ni `netstat`: `lsof -nP -iTCP -sTCP:LISTEN` y `ps`.
El último commit de código SIN `[skip ci]`; el del tablero con `[skip ci]`. Firma con tu modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.

## Informe (≤ 10 líneas)
SHA en orden; FR-14 k/N con su rojo (qué salía antes); el caso de control; pruebas existentes tocadas; k/N de cada corrida; NO MEDIDO; limpieza con `ps` y `lsof` (carpeta, datos, puertos).
