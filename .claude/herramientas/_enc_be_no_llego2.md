# Encargo: `backend`, §NO-LLEGO-APROBADA — SEGUNDA VUELTA (regla 6: carrera aprobar / «Entregada»; módulo `buylist`, DINERO)

Eres un agente nuevo: no conoces el lote. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada`, rama `claude/no-llego-aprobada`, cabeza de partida `1e0cb973`. Editas y commiteas en esa copia. A LA VEZ trabaja ahí un `frontend` (solo `frontend/` y su sección de STATUS): no toques sus rutas; si git avisa de `index.lock`, espera unos segundos y reintenta (no lo borres). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-nl2`, datos de Postgres en `/var/tmp/be-nl2-pg` y puertos SOLO 62000-62499. No dejes nada sin versionar en la copia.

## Por qué
El lote arregla que una carta marcada «No llegó» y después aprobada no sumaba en lo que la mesa ve que se deposita, y prohíbe aprobar una carta ya devuelta al vendedor («Entregada», `pickupDoneAt`). La primera vuelta (`1d977756`) construyó las reglas 1 a 4 y dejó ABIERTO un caso: en la carrera aprobar / «Entregada», 3 de 20 rondas respondían `200` a las DOS llamadas: la carta queda `aprobada` (se pagará) y quien pulsó «Entregada» ve éxito y puede devolverla, y el controlador anota bitácora `pickup_done`. Causa: `markPickupDone` no mira el `count` de su `updateMany`. El arquitecto lo decidió en la regla 6 del contrato.

## Lee primero
- ENTERO `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (37 líneas). Tuyo en esta vuelta: regla 6, criterio NL-5 reforzado y lo POR MEDIR de la regla 8.
- El diff de la primera vuelta: `git show 1d977756 -- backend/src` (corto).
- `backend/src/modules/buylist/buylist.service.ts` (más de 11,000 líneas: solo Grep y tramos): `markPickupDone` (Grep `async markPickupDone`, ≈`:11108-11123`) y el tramo de aprobar (≈`:9033-9039` y `:9275-9310`).
- `backend/src/modules/buylist/admin-buylist.controller.ts:730-742` (dónde se anota la bitácora `buylist.item.pickup_done`: DESPUÉS de `markPickupDone`).
- La prueba del lote: `backend/test/integration/no-llego-aprobada.e2e-spec.ts` (395 líneas: Grep `NL-5` y lee ese bloque y los ayudantes de siembra; no la abras entera).
- De `docs/STATUS.md`, tu sección `## Backend` (Grep `^## Backend`).

## Qué construyes
1. Regla 6, tal cual: en `markPickupDone`, si su `updateMany` da `count 0` y la fila RELEÍDA no tiene `pickupDoneAt` ⇒ `409 CONFLICT` con `{ itemId, itemStatus, reason: 'CONCURRENT_UPDATE' }` (código y forma que YA existen en el servicio: Grep `CONCURRENT_UPDATE`), sin bitácora (el controlador solo la anota si el servicio no lanza); si la fila releída SÍ tiene `pickupDoneAt`, `200` idempotente como hoy.
2. NL-5 reforzado (rojo primero): además de las 20 rondas a la vez, FUERZA cada orden entre la lectura y la escritura (por ejemplo, un espía de la suite que dispare la otra llamada justo después de la lectura de una; o el mecanismo que ya use la suite para carreras: Grep `CONCURRENT_UPDATE` en `backend/test/integration`). En cada ronda: un solo `200`; la otra `409` (o `422` si `pickup-done` ya leyó la carta `aprobada`); NUNCA queda la fila `aprobada` con `pickupDoneAt`, ni una bitácora `buylist.item.pickup_done` de una carta que quedó aprobada. Mutaciones que deben salir ROJAS en los forzados: ignorar el `count`; quitar `pickupDoneAt: null` del CAS de aprobar.
3. MIDE por HTTP y dímelo con cifras (añádelo a la suite si cabe):
   - Regla 8: fila sembrada «vieja» (`aprobada` con `pickupDoneAt` puesto, versión sin confirmar) junto a otra carta aprobada: confirmar su versión da `409`; rechazarla con el rechazo múltiple (`reject-items`, causa `other`, solicitud en `verificacion`) la saca de la cuenta; y después `pay-spei` sella a la primera con la cifra que enseña la mesa. ¿Qué correo sale?
   - Versión que vale menos SIN baja previa, sobre una rechazada: ¿`409 ITEM_FINAL`? (el contrato lo da por leído).
   - El «mismo `409`» de la regla 3 al perder la carrera: ya cubierto en NL-4/NL-5; confirma k/N.

## Lo que NO cambia
Reglas 1 a 4 (ya hechas), `schema.prisma`, migraciones (la constante FS-12 de `photo-stock.e2e-spec.ts` no se toca), el contrato, `frontend/`, `pay-spei`, correos, códigos de error (no hay nuevos). Si una aserción EXISTENTE (de antes de este lote) se pone roja: NO la cambies; PARA y dímelo con `fichero:línea`. Las del propio lote (`no-llego-aprobada.e2e-spec.ts`) solo cambian si la regla 6 lo exige: lístamelas.

## Mide al final (k/N)
La suite del lote en dos órdenes; las unitarias de `buylist`; las suites de integración de `buylist` que tocan decisiones, rechazos, recogida y pagos (lístalas; incluye `photo-stock`); `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); eslint de lo tocado; mutaciones.

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: ANTES del primer arranque de la API o de cualquier suite, veta la salida a proveedores (URLs locales y llaves inventadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` a TU carpeta (trabaja sobre un `git archive` de tu cabeza en tu carpeta para EJECUTAR; nunca dejes `node_modules` ni `dist` en la copia compartida); `npx prisma generate` con entorno limpio. (Esa copia difiere un poco del candado de dependencias de la rama: `undici`, `domutils`, `semver`. Lo local no es idéntico a CI; dilo si algo depende de eso.)
- DISCO justo: una sola copia de `node_modules`, borra lo que ya no uses.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste; los tuyos, por PID. Máquina compartida (4 CPU): jest con `--runInBand` o pocos trabajadores.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol (sí dentro de `backend/src` o `backend/test`); ⛔ Read completo de archivos de más de 120 líneas.
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `merge`, `push`. DOS commits Y EN ESTE ORDEN: (1) PRIMERO tu sección `## Backend` de `docs/STATUS.md` (el archivo tiene 138 líneas; tope 150: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]`; (2) AL FINAL el de código y pruebas (`git commit -m "…" -- <rutas>`), mensaje que describa el diff, SIN `[skip ci]` (la cabeza de la rama debe quedar en un commit de código para que corran las revisiones automáticas). Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` sin nada tuyo en la copia.

## Informe (≤12 líneas)
Qué cambiaste (archivos y líneas); NL-5 forzado: cómo fuerzas cada orden y k/N; las tres mediciones del punto 3 con cifras; aserciones cambiadas, una por una; k/N de todo; mutaciones; POR RATIFICAR; NO MEDIDO; los dos SHA (en el orden STATUS, código); limpieza hecha.
