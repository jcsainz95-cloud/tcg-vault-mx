# Encargo: `backend`, §NO-LLEGO-APROBADA — unir §BAJA-ACEPTADA y dejar UNA regla para la carta con rebaja aceptada (módulo `buylist`, dinero)

Eres un agente nuevo: no conoces los lotes. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí (salvo lo que la unión trae sola).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada`, rama `claude/no-llego-aprobada`, cabeza de partida `bc71c8a2` (compruébala con `git log -1`). Editas y commiteas en esa copia (nadie más la usa ahora). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-nl-u`, datos de Postgres en `/var/tmp/be-nl-u-pg` y puertos SOLO 62000-62499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `dist`).

## Por qué
- §NO-LLEGO-APROBADA («aprobar es decir que la carta sí está; la ya devuelta no se aprueba») está aprobada por calidad y seguridad, pero se construyó SIN §BAJA-ACEPTADA («lo que el vendedor aceptó es lo que se paga»), que se publica ANTES. Hay que unir aquí la rama `origin/claude/baja-aceptada` (cabeza `8d17ee19`; ya trae §AJUSTE-LEGADO y todo lo publicado).
- Hallazgo de las compuertas en esta rama sola (NL-Q2, 2 de 2; NL-S5, 1 de 1): carta con rebaja ACEPTADA (ofertado 50000, aceptado 40000) → «No llegó» → aprobar ⇒ se pagaba 50000. Con la unión manda la regla 1 de §BAJA-ACEPTADA: SIEMPRE 40000.
- El `arquitecto` ya dejó UNA regla escrita (commit `bc71c8a2`): la regla 4 nueva y el criterio NL-10 del anexo, y un párrafo en `docs/DECISIONES.md`. Tú la construyes y la MIDES.

## Lee primero
- ENTERO `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas): reglas 1, 2, 4 y 8; NL-5, NL-6, NL-10; §6.
- De la otra rama, SIN cambiar de rama: `git show origin/claude/baja-aceptada:docs/API_CONTRACT_BAJA_ACEPTADA.md` (54 líneas: reglas 1, 4 y 8; BA-2).
- En `docs/DECISIONES.md`, SOLO el párrafo «Unión con §BAJA-ACEPTADA (2026-12-24)» (Grep).
- `backend/src/modules/buylist/buylist.service.ts` (más de 11,000 líneas: ⛔ leerlo entero). Tras la unión: `itemDecision` (Grep `async itemDecision`): el bloque de la versión recibida, el rechazo, y aprobar/ajustar; `writeReceivedVersion`; `mailReceivedVersion`; en `paySpei`, `restoreAcceptedPrices` y la guarda `isReturnedStillCounted`.
- `backend/test/integration/no-llego-aprobada.e2e-spec.ts` (cómo siembra; NL-5 y NL-6) y, tras la unión, el bloque BA-2 de `backend/test/integration/baja-aceptada.e2e-spec.ts`.
- De `docs/STATUS.md`, tu sección `## Backend`.

## Paso 0 — MIDE antes de construir, y PARA si no se cumple
a) `git fetch origin claude/baja-aceptada`; debe ser `8d17ee19…`. Ensayo: `git merge-tree --write-tree --name-only HEAD FETCH_HEAD` debe marcar conflicto SOLO en `backend/src/modules/buylist/buylist.service.ts` (UN bloque, en el RECHAZO) y `docs/STATUS.md` (medido por el orquestador hoy). Si choca algo más, PARA y dímelo.
b) Con la unión hecha y ANTES de tocar código, mide y dime qué da cada uno (es el «rojo primero» y la foto de partida):
   - rebaja aceptada (50000 → 40000) con versión YA confirmada → «No llegó» (`reject` con `reasonCode: 'not_received'`) → `approve` SIN `received`: se espera `200` y línea 40000 (regla 1 de §BAJA-ACEPTADA). Si da 50000, PARA: el problema está en la unión, no en lo que vas a construir.
   - lo mismo con la versión SIN confirmar y `approve` CON `received`: se espera `409 … ITEM_FINAL` (es lo que vas a cambiar).

## Qué construyes
1. LA UNIÓN (commit de fusión, SIN `[skip ci]`): `git merge --no-commit --no-ff FETCH_HEAD`.
   - `buylist.service.ts`, el bloque del rechazo: conserva las DOS cosas: la transacción única con la solicitud bloqueada (`runWithSellRequestLocked`, §AJUSTE-LEGADO regla 9: es el lado que llega) Y `const alreadyReturned = isReturnedStillCounted(item);` de este lote (decide si se manda el correo). Nada más de ese bloque cambia.
   - `docs/STATUS.md`: NO lo mezcles a mano: `git checkout --ours -- docs/STATUS.md && git add docs/STATUS.md`.
   - `docs/DECISIONES.md` se une sola: ANTES de commitear corre, dentro de la copia, `python3 /home/user/tcg-vault-mx/.claude/herramientas/_verify_union.py docs/DECISIONES.md` (0 líneas ausentes de cada lado, 0 marcas).
   - Tras la fusión: `git diff FETCH_HEAD HEAD -- backend/prisma` VACÍO, y `python3 /home/user/tcg-vault-mx/.claude/herramientas/_fs12.py /home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada/backend` debe dar la huella de migraciones `ece040425ac30bc8934fda1c88367e1eb6aa0456b43f0d11c8ea002d36528b82`, igual a `FROZEN_MIGRATIONS_SHA` de `backend/test/integration/photo-stock.e2e-spec.ts`. Esa constante NO se toca: llega de la unión. Si no coincide, PARA.
   - `git add` SOLO de las rutas que resolviste, cada una por su ruta exacta; después `git commit -m "…"` sin rutas. Si te atoras a media fusión: ⛔ `merge --abort`, ⛔ `reset`; PARA y dímelo.
2. LA REGLA 4 NUEVA (commit de código, AL FINAL): lo que decidió el `arquitecto`, ni más ni menos:
   - `writeReceivedVersion`: con `admitRejected`, quita la exclusión de la rebaja aceptada (el `where.OR` con `revisionState`) y corrige su comentario: existía porque aprobar pagaba lo ofertado; con la regla 1 unida sobra, y dejaba sin camino a la carta rechazada con rebaja aceptada y versión sin confirmar.
   - `itemDecision`: `admitRejected` = la línea está `rechazada` Y (el plan no es `lower` O la rebaja está aceptada).
   - Con `revisionState === 'accepted'` NO sale el correo de alza por versión (`sellItemVersionHigherTemplate`, el de `mailReceivedVersion`): prometería lo que vale la versión, no lo aceptado. El correo de PAGO («Te pagamos», al registrar el pago) NO cambia.
   - Si para cumplir la regla 4 tal como está escrita hiciera falta tocar algo más que esos tres puntos, PARA y dímelo antes de hacerlo.
3. PRUEBAS en `backend/test/integration/no-llego-aprobada.e2e-spec.ts`, por HTTP, rojo primero:
   - NL-10: rebaja aceptada 40000 → «No llegó» → `approve` sin `received` ⇒ `200`; línea 40000 (también en `items[]` del detalle del vendedor); total 70000; el `payout` del detalle de admin y lo que sella `pay-spei` = 52000; causa y recogida `null`. Rojo: tomar lo ofertado.
   - Versión SIN confirmar con rebaja aceptada, `approve` con `received`: lo recibido vale 45000 ⇒ `200` y 40000; vale 60000 ⇒ `200`, 40000 y CERO correos de alza; vale menos de 40000 ⇒ `422 OVER_VERSION_CAP` sin escribir (ni versión). Rojos: reponer el `OR`; quitar la omisión del correo; quitar el tope.
   - Versión ya confirmada y `received` distinto ⇒ `409 VERSION_ALREADY_SET` sin escribir. `adjust` ⇒ `409` sin escribir.
   - Fila a la vez devuelta y mal (cuenta, tiene `pickupDoneAt`, guarda 50000 con 40000 aceptado): `pay-spei` ⇒ `409 PICKUP_ALREADY_DONE`, sin pago ni sello; la línea puede quedar en 40000 (la corrección de la regla 4 de §BAJA-ACEPTADA corre antes de la guarda); `convert-to-inventory` ⇒ `409`. Rojo: quitar la guarda.
   - NL-5 (aprobar contra «Entregada»): ahora la escritura va dentro de la transacción con la solicitud bloqueada; mide que sigue cumpliéndose (órdenes forzados y 20 rondas).
   - ÚNICA aserción existente que estás AUTORIZADO a cambiar: el caso de NL-6 «baja ACEPTADA y luego rechazada: aprobar con received sigue en 409» (≈`:574`), que pasa a `200` con 40000 porque la regla cambió. Dime literal el antes y el después. Ninguna otra aserción existente (de este lote, de §BAJA-ACEPTADA, de §AJUSTE-LEGADO o de lo publicado) se cambia: si sale roja, NO la toques; PARA y dímelo con `fichero:línea`, qué esperaba y qué recibe.

## Lo que NO cambia
`frontend/`, `schema.prisma`, migraciones, contratos, textos, y `paySpei` salvo lo que la unión trae sola.

## Mide al final (k/N), sobre el resultado
`no-llego-aprobada` y `baja-aceptada` (integración) en dos órdenes; `ajuste-legado`, `photo-stock` y las demás suites de integración de `buylist` que tocan pagos, bajas, ajustes y recogida (lístalas); unitarias de `buylist`; `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); eslint de lo tocado; tus mutaciones (k/N).

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: si arrancas la API o una suite, ANTES veta la salida a proveedores (URLs locales y llaves inventadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` a TU carpeta (trabaja sobre un `git archive` en tu carpeta para EJECUTAR; nunca dejes `node_modules` ni `dist` en la copia compartida); `npx prisma generate` con entorno limpio.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste; los tuyos, por PID. La máquina es compartida (4 CPU): jest con `--runInBand` o pocos trabajadores. Disco: no pases de 5 GB.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit).
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `merge --abort`, `push` (sube el orquestador). TRES commits, en ESTE orden: (1) la fusión, SIN `[skip ci]`; (2) tu sección `## Backend` de `docs/STATUS.md` (hoy 145 líneas; tope 150: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]` y `git commit -m "…" -- docs/STATUS.md`; (3) AL FINAL, código y pruebas (`git commit -m "…" -- <rutas>`), SIN `[skip ci]`, con mensaje que describa el diff. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤14 líneas)
Paso 0 (a y b, con lo que dio cada caso); cómo resolviste el bloque; qué cambiaste (archivos y líneas); el antes y el después de la aserción de NL-6; k/N de todo; mutaciones k/N; aserciones existentes rojas, si las hay; POR RATIFICAR; lo NO MEDIDO; los tres SHA; limpieza hecha. Última línea: `VEREDICTO: UNIDA Y MEDIDA` o `VEREDICTO: PARADO` con el motivo.
