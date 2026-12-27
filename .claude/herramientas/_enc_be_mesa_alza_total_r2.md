# Encargo: `backend`, §MESA-ALZA-TOTAL — ronda 2, CORTA: lo que cambió la ratificación del arquitecto (criterios 10 y 11)

Rol `backend`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza-total`, rama `claude/mesa-alza-total`. Cabeza de arranque, carpeta, datos y puertos: en el mensaje de arranque. ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`.

## Contexto
Tu antecesor construyó los criterios 1 a 12 (cabeza `57e4b5ea`; su parte del tablero lo cuenta). El arquitecto ratificó lo que quedó abierto: lee ENTERO `git diff 57e4b5ea HEAD -- docs/API_CONTRACT_MESA_ALZA_TOTAL.md` (dos commits míos de documentos encima de `57e4b5ea`). Casi todo queda como está. Del servidor cambian dos cosas, más un arreglo de la CI.

## Lo que haces
0. **La CI de `57e4b5ea` salió ROJA en unitarias (1 de 12110): causa ya medida.** `backend/test/refund-review.spec.ts:82-87` («censo de plantillas») compara todos los `export function …Template` de `backend/src` con una lista fija, y el lote añadió `sellRequestIneRequestedTemplate`. Tu antecesor corrió solo 103 de las 697 suites unitarias y no la vio. El contrato (S4, línea 68) ya la admite con límite exacto: en ese archivo solo `+2 −0` (el nombre en su orden y un comentario); cualquier otro cambio ahí es rojo. Hazlo, y esta vez corre las unitarias ENTERAS (las 697 suites, como la CI: `NODE_ENV=test`) y di k/N.
1. **Criterio 11 (dinero; va primero).** Prueba nueva en `backend/test/integration/mesa-alza-total.e2e-spec.ts`: con marcas `buylist.raise.held` en la base, una solicitud lista para pagarse y sin pagar, recibida hace 31 días, NO se abandona. Dos casos: la marcada es ella; la marcada es OTRA. La regla 6 (`backend/src/jobs/buylist-sweep.service.ts`, `abandonUnreturned`) pasó de una exclusión a una lista de dos cuando hay marcas, y nadie lo ha medido. Si la prueba sale ROJA sobre el código actual, es un defecto de dinero: corrige el predicado y dilo en la PRIMERA línea de tu informe. Si sale verde, demuestra que muerde: la mutación «con marcas, excluir solo las marcadas» debe ponerla roja.
2. **«Sin resultado anotado» (sección «La espera») y criterio 10.** `retryIneMails` envía también el `buylist.ine.requested` de más de 1 h que no tiene `mail_sent` ni `mail_failed`, con las mismas condiciones de hoy (solicitud viva y sin INE válida). Pruebas: de más de 1 h sale uno; reciente no; con la INE subida no; solicitud cerrada no. Rojo: partir solo de `mail_failed`. Mide además qué pasa en los barridos siguientes y di cuántos correos puede llegar a recibir un vendedor como máximo y en qué caso (el contrato acepta «puede repetir»; quiero la cifra).
3. En `backend/test/avisos.pendings.spec.ts`, el comentario de la cláusula (b) sigue diciendo que hoy es «casi con certeza VACÍA»: ya no es cierto. Corrige solo el comentario.
4. Nada más: no toques la pantalla, `backend/prisma` ni los criterios ya verdes. Las pruebas previas que pueden cambiar son la lista cerrada de S4 del contrato; otra roja ⇒ PARA e informa.

## Medición
`mesa-alza` y `mesa-alza-total` enteras; las suites del barrido (`buylist-sweep*`) y de avisos; las unitarias ENTERAS; `tsc` y lint; `./scripts/check-secret-defaults.sh`. Mutaciones de los puntos 1 y 2 con k/N.

## Entrega
Commits solo de `backend/`, sin `[skip ci]`; tu sección del tablero con `[skip ci]` ANTES del último commit de código (el archivo tiene tope de 150 líneas: sustituye, no crezcas; `bash scripts/check-doc-size.sh` rc=0). Sin `push`. Limpieza con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 8 líneas)
Punto 0 con el k/N de las unitarias enteras; punto 1: verde o ROJA sobre el código actual (y qué corregiste); punto 2 con k/N y el máximo de correos; pruebas previas tocadas con `fichero:línea`; mutaciones; lo NO MEDIDO; SHAs; limpieza. VEREDICTO: LISTO / NO LISTO.
