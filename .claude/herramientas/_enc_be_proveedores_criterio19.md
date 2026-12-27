# Encargo: `backend`, §PROVEEDORES-ANCLA §8, criterio 19 — la oferta abierta que ya no cabe también bloquea «Aceptar»

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/pantallas-precios` (rama `claude/pantallas-precios`, sobre la cabeza que encuentres: `46d79789` o posterior). ⛔ La copia principal no es tuya: todo `git` con `git -C <copia>`. No haces `push`.
En esa copia trabaja a la vez un `frontend` (solo en `frontend/`): sus archivos, commiteados o no, no son tuyos. Antes de CADA commit mira `git log -3` y `git status`; commitea solo tus rutas.
Reglas duras: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (léelas ENTERAS). Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-pp3` (con `tmp` como `TMPDIR`); Postgres propio en `/var/tmp/be-pp3-pg` con `ulimit -v 3000000`; puertos SOLO 63500-63999.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_PROVEEDORES_ANCLA.md` de esa copia (101 líneas): §8 (líneas 93-99) y el criterio 19. `docs/DECISIONES.md`, SOLO con `Grep`: renglones «Ratificado tras construir §8» y «Oferta abierta que ya no cabe (entra en §8, criterio 19)». Léelos enteros.

## Qué hay hoy (commit `3cbcff15`, ya en la rama)
- `backend/src/modules/supply/supply-pricing.service.ts`: `acceptTerms(req, offerUnitCents, price)` decide precio a pagar y bloqueo SOLO de precio (`ABOVE_*`, `NO_*`). La usan la lista (`supply-views.ts`, `offerAdminView`) y aceptar (`supply-offer.service.ts`, `adminRespond`, ≈:138-198).
- Una oferta `open` sobre una solicitud cubierta, sin piezas suficientes o vencida sale en la lista con `acceptBlock: null`, y aceptar responde `409 COVERED` o `409 INVALID_STATE` desde la reserva atómica (≈:170-181); una oferta pasada de su `expiresAt` y aún sin barrer responde `410 OFFER_EXPIRED` (≈:142). Las pruebas «Paso 0» de `backend/test/integration/supply-ancla.e2e-spec.ts` (≈:377-409) fijan ese comportamiento viejo: cambian con este encargo.

## Qué construyes (solo `backend/`)
1. `acceptBlock` y el `POST` de aceptar deciden con LA MISMA función y en este orden, antes del precio y antes de `SUPPLY_PRICE_CHANGED`: `OFFER_EXPIRED` → `INVALID_STATE` (solicitud vencida o cerrada, también la que pasó su `expiresAt` y el barrido aún no corre) → `COVERED` (cubierta, o quedan menos piezas abiertas que las de la oferta) → `ABOVE_*` / `NO_*` → nulo. Los códigos y estados HTTP del `POST` no cambian (410, 409, 409, 422).
2. La reserva atómica dentro de la transacción NO se toca: sigue decidiendo las carreras.
3. `payUnitCents` y `payTotalCents` siguen viniendo con `COVERED` e `INVALID_STATE` (así lo dice `docs/DECISIONES.md`). Si con `OFFER_EXPIRED` el contrato no te alcanza para decidir, haz lo que dé la función y lístalo como POR RATIFICAR.
4. La tienda (proveedor) sigue sin recibir nada de esto por ninguna ruta suya: las pruebas de fuga siguen verdes.

## Paso 0 (mide ANTES de construir; cifras y `fichero:línea`; si algo contradice al contrato, PARA e informa)
a. «Al liberarse la reserva, vuelve»: cancelar o dejar vencer un acuerdo reabre la solicitud (`supply-expiry.service.ts` ≈:47-52, `supply-purchase.service.ts` ≈:114-116). ¿La oferta que seguía `open` vuelve a ser aceptable?
b. Los dos casos que el arquitecto dejó sin comprobar: solicitud aún `open` con menos piezas abiertas que las de la oferta; y oferta pasada de `expiresAt` antes del barrido (corre cada hora, `backend/src/jobs/scheduler.service.ts` ≈:516-518).
c. Solo para informar (no lo cambies): ¿qué responde RECHAZAR una oferta pasada de `expiresAt` y sin barrer?
d. Lista y `POST` comparan `expiresAt` con el mismo criterio (`<=` contra `>`): di si hay un instante en que discrepan.

## Pruebas
- Criterio 19 con ROJO primero («Rojo: bloquear solo por precio»): por cada código, `acceptBlock` = código del `POST`, también cuando además el precio rebasa el tope (manda el estado), y 0 escrituras (oferta, solicitud, acuerdo, evento, bitácora). Tras liberar la reserva: `acceptBlock` nulo y aceptar crea el acuerdo.
- Prueba unitaria de la función con los cuatro escalones del orden.
- Lista cada `expect` EXISTENTE que cambies con `fichero:línea`, antes y después (las «Paso 0» cambian; las demás no deberían).
- ⛔ `skip`/`only`; ⛔ `new RegExp(` armado con argumentos. Sin migración: `backend/prisma` 0 cambios.
- Corre: unitarias de `supply`, integración `supply` (k/N, `--runInBand`, `NODE_ENV=test`), `tsc --noEmit` (con `NODE_OPTIONS=--max-old-space-size=4096`) y lint. No hace falta la integración completa. Si la carga de 1 minuto (`uptime`) pasa de 6, espera antes de una tanda pesada.

## Cierre
- Tu sección de `docs/STATUS.md` en commit propio con `[skip ci]` SUSTITUYENDO (150 de 150: no añadas líneas); tu último commit, de código y sin `[skip ci]`.
- Limpieza: procesos por PID, `be-pp3` y `/var/tmp/be-pp3-pg` borrados; comprobado con `ls`, `ps` y `lsof`.

## Informe (≤ 12 líneas)
LISTO / NO LISTO; commits en orden; Paso 0 a-d con cifras; criterio 19 con su rojo y k/N; pruebas existentes cambiadas; qué debe saber `frontend` (forma exacta de lo que cambió); POR RATIFICAR; NO MEDIDO; limpieza.
