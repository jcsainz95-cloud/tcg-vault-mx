# Encargo: `backend`, ajuste BA-18 de §BAJA-ACEPTADA (módulo `buylist`; cambio PEQUEÑO)

Eres un agente nuevo: no conoces el lote. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/baja-aceptada`, rama `claude/baja-aceptada`, cabeza de partida `f05d6eea`. Editas y commiteas en esa copia (nadie más la usa ahora). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-baja8`, datos de Postgres en `/var/tmp/be-baja8-pg` y puertos SOLO 62000-62499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `dist`).

## Lee primero
- ENTERO `docs/API_CONTRACT_BAJA_ACEPTADA.md` (54 líneas): regla 4 («fila mal»), regla 8 («lo que se lee es lo que se sella»), BA-17 y BA-18 (nuevo).
- ENTERO `backend/src/modules/buylist/buylist-published.ts` (38 líneas): la función única `publishedSellRequest`.
- `backend/src/modules/buylist/buylist.service.ts`, SOLO `respondRevision` (≈`:10950-11045`; Grep `respondRevision` y Read con offset/limit).
- En `backend/test/integration/baja-aceptada.e2e-spec.ts`, el bloque de BA-17 (Grep `BA-17`), para sembrar igual la «fila mal».
- De `docs/STATUS.md`, tu sección `## Backend` (cómo arrancó su entorno el constructor anterior).

## Por qué
Una «fila mal» guarda 50000 aunque el vendedor aceptó 40000. La regla 8 ya la PUBLICA a 40000 en toda lectura. Pero cuando el vendedor REPITE «aceptar» con 40000, `respondRevision` compara con el aprobado GUARDADO (`sameDecisionOk`, ≈`:10975-10978`, y `:11036`) y contestaría `409 REVISION_CHANGED` con `currentRevisedPriceCents` 50000 (leído por el arquitecto, NO MEDIDO). No mueve dinero (esa rama no escribe), pero le dice al vendedor una cifra que la regla 8 ya no publica.

## Paso 0 — MIDE antes de construir, y PARA si no se cumple
Rojo previo de BA-18 sobre el código de hoy: fila mal viva (guardado 50000, aceptado 40000, `paidAt` nulo): repetir `accept` con 40000 da `409 REVISION_CHANGED` con 50000. Si hoy ya da `200`, PARA y dímelo (el supuesto del arquitecto sería falso).

## Qué construyes (instrucción del arquitecto)
1. En `respondRevision`, UN ayudante local que dé el aprobado PUBLICADO de la línea: `publishedSellRequest({ ...solicitud, items: [línea] }).items[0].approvedPriceCents`. Úsalo donde hoy se pasa el aprobado guardado a `sameDecisionOk(...)` y a `changed(...)` (≈`:10978-10979`) y en la relectura (≈`:11036`).
2. Añade `paidAt: true` a los dos `select` de `sellRequest` de esa función (≈`:10962` y `:11033`): sin él la función única no puede aplicar el filtro de «sin pagar».
3. Prueba BA-18 en `baja-aceptada.e2e-spec.ts`, rojo primero: (a) fila mal: repetir `accept` con 40000 ⇒ `200` y la base SIGUE en 50000 (no escribe); (b) fila mal: repetir con 50000 ⇒ `409 REVISION_CHANGED` con `currentRevisedPriceCents` 40000; (c) solicitud PAGADA que guarda 50000: repetir con 40000 ⇒ `409` con 50000. Rojos que debe matar: usar lo guardado; quitar el filtro de `paidAt`.

## Lo que NO cambia
Escrituras, las guardas (`guard` / `updateMany`), `recomputeApprovedTotal`, `customer-overview`, «en persona», la migración (FS-12 NO cambia: la huella sigue `b16baa26ad35e5a85dd8d2717518fb2913324b05cc2966d483dd83477e17a513`), `frontend/`, `schema.prisma`, el contrato, ni ninguna prueba EXISTENTE. Si una aserción existente se pone roja: NO la cambies; PARA y dímelo con `fichero:línea`, qué esperaba y qué recibe.

## Mide al final (k/N)
Suite `baja-aceptada` en dos órdenes; las suites de integración que ejercitan `respondRevision` (Grep por `revision` en `backend/test/integration` filtrando por nombre de archivo: lístalas); unitarias de `buylist`; `photo-stock` (FS-12, debe seguir verde sin tocarla); `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); eslint de lo tocado; las dos mutaciones de BA-18. Al filtrar jest usa `test/integration/<nombre>` (la ruta de la copia contiene «baja-aceptada»: un filtro por esa palabra corre TODA la integración).

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: si arrancas la API, ANTES veta la salida a proveedores (URLs locales y llaves inventadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` a TU carpeta (trabaja sobre un `git archive` de la cabeza en tu carpeta, o enlaza; nunca dejes `node_modules` en la copia compartida); `npx prisma generate` con entorno limpio.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste (hay otro agente con su Postgres en el puerto 63100: no es tuyo); los tuyos, por PID.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas.
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: `git commit -m "…" -- <rutas>`. ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `push`. DOS commits: (1) código (`backend/…`), mensaje que describa el diff, SIN `[skip ci]`; (2) tu sección de `docs/STATUS.md` (hoy 146 líneas; tope 150: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]`. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤10 líneas)
Paso 0 (el rojo previo medido); qué cambiaste (archivos y líneas); k/N de todo; mutaciones; aserciones existentes rojas, si las hay; POR RATIFICAR; lo NO MEDIDO; los dos SHA; limpieza hecha.
