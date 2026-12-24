# Encargo: `frontend`, §NO-LLEGO-APROBADA — regla 5 (una condición en la mesa de «Solicitudes de venta»)

Eres un agente nuevo: no conoces el lote. Rol `frontend`: tus rutas son `frontend/` y tu sección `## Frontend` de `docs/STATUS.md`. Nada fuera de ahí.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada`, rama `claude/no-llego-aprobada`, nacida de `production` `924d919c`; cabeza de partida `996e2e9d` (solo añade el contrato). Editas y commiteas en esa copia. A LA VEZ trabaja ahí un `backend` (solo `backend/` y su sección de STATUS): no toques sus rutas; si git avisa de `index.lock`, espera unos segundos y reintenta (no lo borres). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-nl`. No dejes nada sin versionar en la copia (ni `node_modules`, ni `.next`).

## Por qué
El servidor va a dejar que la mesa apruebe una carta que estaba rechazada (por ejemplo, marcada «No llegó» cuando sí venía), y va a responder `409 PICKUP_ALREADY_DONE` si esa carta ya se le devolvió al vendedor. La pantalla no debe ofrecer botones de decisión en una carta ya devuelta («Entregada el {date}»).

## Lee primero
- ENTERO `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (32 líneas). Tuya es la regla 5 y el criterio NL-7.
- `frontend/src/app/[locale]/(admin)/admin/m5/M5View.tsx`: SOLO tramos (`:1595-1606`, `:1755-1800`, y dónde pinta la recogida: Grep `pickup`). ⛔ Read completo.
- `frontend/src/app/[locale]/(admin)/admin/m5/BuylistReviewActions.tsx:140-190` (el botón «Aprobar al pactado» es el de `:154`).
- Cómo se prueba esa pantalla: `M5View.test.tsx` (Grep `pickup` y `f2-approve`).
- De `docs/STATUS.md`, tu sección `## Frontend` (línea 129).

## Paso 0 — MIDE antes de tocar nada
- (a) Con una prueba (rojo primero): hoy, una fila `rechazada` con `pickup.doneAt` puesto, en una solicitud en `verificacion`, ¿pinta el selector de versión recibida y los botones de decisión? Dime qué pinta.
- (b) Lista dónde lee la pantalla `rejectionCode` (mesa y página del vendedor) y di si cada lectura mira antes `itemStatus === 'rechazada'`. Medido por el orquestador: `SellerFlujoLines.tsx:223` sí lo mira y `M5View.tsx` no lo lee para pintar. Si encuentras una lectura que no lo mire, NO la arregles: dímelo.
- (c) Por lectura: tras aprobar con éxito una fila, ¿qué consultas se invalidan? ¿«Se deposita» se refresca sin recargar la página? (La comprobación en navegador la hará `qa`.)
- (d) Por lectura: si el servidor responde `409 PICKUP_ALREADY_DONE` al aprobar, ¿qué mensaje ve la persona hoy? (No añadas textos: dímelo.)

## Qué construyes
Regla 5, tal cual: con `pickup.doneAt` la fila NO pinta ni el selector de versión recibida ni los botones de decisión (condición en `M5View.tsx:1763`); una rechazada SIN entregar los sigue pintando. Sin textos nuevos, sin cambios de estilo. Prueba NL-7 en vitest, rojo primero, y su mutación (quitar la condición ⇒ roja).

## Lo que NO cambia
Textos (`messages/es.json`, `messages/en.json`), `frontend/src/lib/api.ts`, tipos del contrato, la página del vendedor, `docs/DESIGN_SYSTEM.md`. ⛔ Pruebas Playwright nuevas en este lote (solo vitest). Si una prueba existente se pone roja: NO la cambies; PARA y dímelo con `fichero:línea`.

## Mide al final (k/N)
vitest de la carpeta `m5` y de lo que toque la fila; `tsc --noEmit`; eslint de lo tocado; tu mutación.

## Reglas duras
- ⛔ `next build` y ⛔ levantar la tienda: hay otro agente compilando en la máquina (una sola compilación a la vez). Solo vitest, `tsc` y eslint.
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …`. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ red a proveedores.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/frontend/node_modules` a TU carpeta y EJECUTA sobre un `git archive` de tu cabeza en tu carpeta (lleva tus cambios a tu carpeta para probarlos; nunca dejes `node_modules` en la copia compartida).
- DISCO justo (≈14 GB libres para todos): una sola copia de `node_modules`; bórrala al terminar.
- No detengas procesos que no arrancaste. Máquina compartida (4 CPU): vitest con pocos trabajadores.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol (sí dentro de `frontend/src`); ⛔ Read completo de archivos de más de 120 líneas; nunca abras enteros `frontend/src/lib/api.ts`, `messages/es.json`, `messages/en.json`, `fixtures.ts`.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `merge`, `push`. DOS commits: (1) código y prueba (`git commit -m "…" -- <rutas>`), mensaje que describa el diff, SIN `[skip ci]`; (2) tu sección `## Frontend` de `docs/STATUS.md` (el archivo tiene 139 líneas; tope 150: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]`. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: carpeta borrada (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` sin nada tuyo en la copia.

## Informe (≤10 líneas)
Paso 0 (a) a (d); qué cambiaste (archivo y líneas); k/N; mutación; lo NO MEDIDO (navegador); los dos SHA; limpieza hecha.
