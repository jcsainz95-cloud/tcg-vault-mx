# Encargo: `backend`, §NO-LLEGO-APROBADA — TERCERA VUELTA (regla 8 nueva: lo ya devuelto no se paga ni entra al inventario; DINERO)

Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada`, rama `claude/no-llego-aprobada`, cabeza de partida `84e314d4` (contrato con la regla 8 nueva; tu código de la segunda vuelta es `fbbcc4e7`). A LA VEZ trabaja ahí `frontend` (solo `frontend/` y su sección de STATUS): si git avisa de `index.lock`, espera y reintenta. Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-nl3`, datos de Postgres en `/var/tmp/be-nl3-pg` y puertos SOLO 62000-62499.

## Por qué
Tu hallazgo de la segunda vuelta (la fila vieja `aprobada` y ya entregada, si no se rechaza, `pay-spei` la paga) lo decidió el arquitecto: FALLA CERRADA en este lote. Lee ENTERO otra vez `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas): regla 8 nueva, criterio NL-9 y §6.

## Paso 0 — MIDE antes de construir (por HTTP, sobre la cabeza de partida). Si algo de (a) no se cumple: PARA, no construyas y dímelo.
(a) El botón nuevo de la mesa, «Quitar de la cuenta», será `PATCH items/:itemId/decision` con `decision:'reject'`, `rejectionCode:'other'` y motivo «Carta ya devuelta al vendedor». Con la fila sembrada de la regla 8 (línea `aprobada` con `pickupDoneAt` puesto) junto a otra carta aprobada, y la SOLICITUD en `recibida`, en `verificacion` y en `aprobada`: ¿responde `200` en los tres estados?, ¿qué pasa con el estado de la solicitud y con `approvedTotalCents`?, ¿`pay-spei` sella después A LA PRIMERA la cifra que enseña la mesa (12000 con la base de las pruebas)?
(b) La misma línea como ÚNICA que cuenta: ¿la solicitud se cierra?, ¿en qué estado?, ¿qué correos salen hoy?
(c) La línea vieja en `ajustada` y en `convertida_inventario` (siémbralas si no son alcanzables): ¿se puede quitar con ese `PATCH`?; si no, código exacto. (Si `convertida_inventario` no tiene salida, no lo arregles: dímelo, se declara como límite.)
(d) Lista TODOS los caminos que pagan (escriben `paidAt`) y todos los que crean piezas de inventario desde una línea (`convert-to-inventory`, `convert-all`, cualquier otro), con `fichero:línea`.

## Qué construyes (regla 8, tal cual)
1. `pay-spei`: si alguna línea NO `rechazada` y NO `skip` tiene `pickupDoneAt` ⇒ `409 PICKUP_ALREADY_DONE` con `{ itemIds }`, sin escribir nada (ni sello ni pago). Código existente; no hay códigos nuevos.
2. Inventario: `convert-to-inventory` responde el mismo `409` para esa línea; `convert-all` no la convierte (hoy llama a la misma función por línea: comprueba que esa línea cae en `failed` o `skipped` con ese código y que las demás sí se convierten).
3. La fila de ADMIN trae `pickup` con `doneAt` también en esa línea (hoy `pickupDTOOf` solo lo da en `rechazada`: `buylist-flujo-dto.ts:116`). La respuesta del VENDEDOR no cambia: pruébalo.
4. Rechazar ESA línea (por `decision:'reject'` y por `reject-items`) no manda el correo de rechazo al vendedor («Tu carta te espera»): ya tiene su carta. El rechazo de cualquier otra línea sigue mandando sus correos como hoy. Dime qué pasa con el aviso cuando ese rechazo CIERRA la solicitud (mídelo; si el contrato no lo cubre, no inventes: dímelo).
5. Pruebas NL-9 (rojo primero) en la suite del lote: pagar y convertir dan `409` y nada cambia en la base (compara la fila y la solicitud antes y después); la fila de admin trae `pickup.doneAt` y la del vendedor no cambia; «Quitar de la cuenta» por las dos vías ⇒ sin correo, y `pay-spei` sella 12000 a la primera. Mutaciones que deben salir ROJAS: quitar cada guarda (pago, conversión), quitar la omisión del correo, quitar `pickup.doneAt` de la fila de admin.

## Lo que NO cambia
Reglas 1 a 7 (hechas), `schema.prisma`, migraciones, la constante FS-12, el contrato, `frontend/`, los correos de las demás líneas, los códigos de error. Solicitudes ya pagadas: no se tocan (límite declarado). Si una aserción EXISTENTE de antes de este lote se pone roja: NO la cambies; PARA y dímelo con `fichero:línea`. La prueba de la regla 8 que escribiste en la segunda vuelta SÍ cambia (ahora pagar sin quitar la línea da `409`): dime qué aserciones tuyas cambiaste.

## Mide al final (k/N)
La suite del lote en dos órdenes; unitarias de `buylist`; las suites de integración de `buylist` de decisiones, rechazos, recogida, pagos e inventario (las mismas 38 de tu vuelta anterior, incluida `photo-stock`); `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); eslint de lo tocado; mutaciones.

## Reglas duras (las mismas de tu encargo anterior, `/home/user/tcg-vault-mx/.claude/herramientas/_enc_be_no_llego2.md`, sección «Reglas duras»: léela otra vez)
Entorno propio limpio; veto a proveedores ANTES del primer arranque; ⛔ `npm ci`; `node_modules` copiado; Postgres con `ulimit -v 3000000`; nada sin versionar en la copia; borra carpeta y datos al terminar.
Git: ⛔ `--amend`, `add .`, `commit -a`, `reset`, `stash`, `rebase`, `merge`, `push`. DOS commits Y EN ESTE ORDEN: (1) PRIMERO tu sección `## Backend` de `docs/STATUS.md` (138 líneas; tope 150: SUSTITUYE tu parte; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]`; (2) AL FINAL el de código y pruebas, SIN `[skip ci]`.

## Informe (≤12 líneas)
Paso 0 con cifras (a)-(d); qué cambiaste (archivos y líneas); NL-9 k/N y mutaciones; aserciones tuyas cambiadas, una por una; k/N de todo; POR RATIFICAR; NO MEDIDO; los dos SHA (STATUS, código); limpieza hecha.
