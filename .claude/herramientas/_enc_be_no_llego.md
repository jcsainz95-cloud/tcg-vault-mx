# Encargo: `backend`, §NO-LLEGO-APROBADA (hallazgo NV-S2; módulo `buylist`, DINERO)

Eres un agente nuevo: no conoces el lote. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada`, rama `claude/no-llego-aprobada`, nacida de `production` `924d919c`; cabeza de partida `996e2e9d` (solo añade el contrato). Editas y commiteas en esa copia. A LA VEZ trabaja ahí un `frontend` (solo `frontend/` y su sección de STATUS): no toques sus rutas; si git avisa de `index.lock`, espera unos segundos y reintenta (no lo borres). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-nl`, datos de Postgres en `/var/tmp/be-nl-pg` y puertos SOLO 62000-62499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `dist`).

## Por qué (ya pasa hoy en la tienda)
Seguridad encontró que una carta marcada «No llegó» y después aprobada conserva `rejectionCode='not_received'`: la cuenta que enseña la mesa («Se deposita», `projectPayoutNetCents`) la deja fuera y el pago (`pay-spei`) sí la cuenta. Con cartas de 50000 y 30000 y envío 18000: la mesa enseña 12000 y el pago solo sella con 62000. El dueño transfiere en su banco ANTES de confirmar: transferiría de menos. El arquitecto decidió (contrato): la carta aprobada cuenta en todas partes; la causa de rechazo solo vale mientras la línea está `rechazada`; y una carta ya devuelta al vendedor no se puede aprobar.

## Lee primero
- ENTERO `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (32 líneas). Reglas 1 a 4 son tuyas; la 5 es de `frontend`. `S` = `backend/src/modules/buylist/buylist.service.ts` (más de 11,000 líneas: solo Grep y tramos).
- `backend/src/modules/buylist/buylist-payout.ts:150-185` (`projectPayoutNetCents`).
- `S:9020-9040` (`assertItemNotFinal`), `S:9225-9300` (aprobar y ajustar: limpieza y CAS), `S:10429-10500` (`writeReceivedVersion`; el `where` de `:10453-10457`), `S:11050-11095` (recogida: `PICKUP_ALREADY_DONE`, `pickup-done`).
- `backend/src/common/sell-request-states.ts:280-291` (`isCountingLine`) y la cuenta de `pay-spei` (Grep `PAYOUT_CHANGED` en `S`).
- Cómo siembran y pagan por HTTP: `backend/test/integration/buylist-flujo-f2.e2e-spec.ts` y `buylist-item-final.e2e-spec.ts`.
- De `docs/STATUS.md`, tu sección `## Backend` (línea 119).

## Paso 0 — MIDE antes de tocar nada (por HTTP, sobre la cabeza de partida) y PARA si algo no sale como dice el contrato §2
Los cuatro casos (a) a (d) del contrato §2, con sus cifras. Además:
- (c) es el arreglo provisional que se le diría al dueño: anota qué correos salen y qué pasa si esa carta es la ÚNICA que cuenta (¿la solicitud se cierra sin pago al rechazarla?, `S:9459-9477`).
- (e) Lista TODOS los lectores de `rejectionCode` en `backend/src` (Grep `not_received` y `rejectionCode`) y di de cada uno si mira antes `itemStatus === 'rechazada'`. Medido por el orquestador: `buylist-flujo-dto.ts:116` y `S:3158` sí lo miran. Si encuentras otro lector que NO lo mire (además de `buylist-payout.ts:172`), PARA y dímelo.
- (f) ¿Hay otro camino, además de aprobar y ajustar, que saque una línea de `rechazada`? Lístalo o di que no.
Si (a), (b) o (d) no salen como dice el contrato, PARA y dime qué salió.

## Qué construyes (reglas 1 a 4 del contrato, tal cual)
1. `buylist-payout.ts:172`: fuera la exclusión por causa.
2. Aprobar o ajustar una `rechazada` deja en `null`, en la MISMA escritura, `rejectionCode`, `pickupMethod` y `pickupChosenAt` (además de fecha y motivo).
3. Con `pickupDoneAt != null`: `409 PICKUP_ALREADY_DONE`, sin escribir nada (ni versión recibida, ni correo, ni bitácora); el CAS exige `pickupDoneAt: null`, y si pierde la carrera responde ese mismo `409`.
4. `writeReceivedVersion` admite una `rechazada` SOLO cuando lo llama la decisión de aprobar o ajustar y la versión recibida no abre baja; `revisionState='accepted'` y versión que vale menos siguen en `409`.
Prueba nueva `backend/test/integration/no-llego-aprobada.e2e-spec.ts`: NL-1 a NL-6, por HTTP, ROJO PRIMERO (corre cada una contra el código de partida y anota qué falla). En NL-1 y NL-2 compara tres cifras: el `payout` del detalle de la mesa, lo que `pay-spei` acepta a la primera y lo que queda sellado. Mutaciones: el «Rojo:» de cada criterio y las que se te ocurran; dime k/N.

## Aserciones existentes
Este contrato CAMBIA comportamiento que hoy está fijado por pruebas (por ejemplo `backend/test/integration/buylist-item-final.e2e-spec.ts`, `buylist-flujo-f2*.e2e-spec.ts`, `backend/test/buylist.rejected-items.spec.ts`). Si una aserción existente fija justo lo que cambian las reglas 1 a 4, cámbiala y LÍSTAMELA una por una: `fichero:línea`, qué decía, qué dice y qué regla la cambia. Cualquier otra que se ponga roja: NO la toques; PARA y dímelo. ⛔ Borrar o saltar pruebas.

## Lo que NO cambia
`schema.prisma`, migraciones (la constante FS-12 de `photo-stock.e2e-spec.ts` no se toca), el contrato, `frontend/`, `pay-spei`, los correos, los códigos de error (no hay nuevos).

## Mide al final (k/N)
La suite nueva en dos órdenes; las unitarias de `buylist`; las de integración de `buylist` que tocan decisiones, rechazos, recogida, versión recibida y pagos (lístalas; incluye `photo-stock`); `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); eslint de lo tocado; tus mutaciones.

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: ANTES del primer arranque de la API o de cualquier suite, veta la salida a proveedores (URLs locales y llaves inventadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` a TU carpeta (trabaja sobre un `git archive` de tu cabeza en tu carpeta para EJECUTAR; nunca dejes `node_modules` ni `dist` en la copia compartida); `npx prisma generate` con entorno limpio.
- DISCO justo (≈14 GB libres para todos): una sola copia de `node_modules`, borra lo que ya no uses.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste (hay otro agente con su Postgres en el puerto 60010: no es tuyo); los tuyos, por PID. Máquina compartida (4 CPU): jest con `--runInBand` o pocos trabajadores.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol (sí dentro de `backend/src` o `backend/test`); ⛔ Read completo de archivos de más de 120 líneas.
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `merge`, `push`. DOS commits: (1) código y pruebas (`git add` de cada archivo NUEVO por su ruta exacta; `git commit -m "…" -- <rutas>`), mensaje que describa el diff, SIN `[skip ci]`; (2) tu sección `## Backend` de `docs/STATUS.md` (el archivo tiene 139 líneas; tope 150: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]`. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` sin nada tuyo en la copia.

## Informe (≤12 líneas)
Paso 0 (a) a (f) con cifras y `fichero:línea`; qué cambiaste (archivos y líneas); aserciones existentes cambiadas, una por una; k/N de todo; mutaciones; POR RATIFICAR (lo que el contrato no dice y tuviste que decidir); lo NO MEDIDO; los dos SHA; limpieza hecha.
