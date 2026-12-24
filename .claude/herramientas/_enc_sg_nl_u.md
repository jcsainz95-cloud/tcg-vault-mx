# Encargo: compuerta de SEGURIDAD y CALIDAD de §NO-LLEGO-APROBADA tras unir §BAJA-ACEPTADA (pasada CORTA)

DINERO, módulo `buylist`. Eres un agente nuevo: no conoces los lotes. `qa` mide a la vez, por su cuenta (pantalla de la mesa, página del vendedor y correos): no lo repitas.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/sg-nl-u`; datos de Postgres: `/var/tmp/sg-nl-u-pg`; puertos SOLO 61000-61499. UNA sola base de datos de trabajo a la vez y nada de copias repetidas de `node_modules`. No compiles la tienda: mides por API.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada`, rama `claude/no-llego-aprobada`; la CABEZA a medir, el SHA de la fusión y lo que dijo el constructor te los doy en el mensaje de arranque. Lee ENTEROS: `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas), `docs/API_CONTRACT_BAJA_ACEPTADA.md` (54 líneas: reglas 1, 4 y 8; BA-2) y `backend/src/modules/buylist/buylist-published.ts` (38 líneas). En `docs/DECISIONES.md`, SOLO el párrafo «Unión con §BAJA-ACEPTADA (2026-12-24)» (Grep). De `docs/STATUS.md`: `## Backend` y lo que tu sección diga de §NO-LLEGO-APROBADA (veredicto previo, sobre `d0f2572c`).

## El lote en corto
§NO-LLEGO-APROBADA («aprobar es decir que la carta sí está; la ya devuelta no se aprueba») fue APROBADO por las dos compuertas sobre `d0f2572c`, construido SIN §BAJA-ACEPTADA («lo que el vendedor aceptó es lo que se paga»). Lo NUEVO, que es lo que mides:
1. Se unió la cabeza final de §BAJA-ACEPTADA (`8d17ee19`; trae §AJUSTE-LEGADO y todo lo publicado). Hubo UN bloque en conflicto, en el RECHAZO de `itemDecision`: se conservó la transacción única con la solicitud bloqueada (`runWithSellRequestLocked`, §AJUSTE-LEGADO regla 9) y el `alreadyReturned` de este lote.
2. Regla 4 NUEVA (arquitecto): una carta `rechazada` con rebaja ACEPTADA (ejemplo: ofertado 50000, aceptado 40000) se aprueba SIEMPRE a lo aceptado, con o sin versión confirmada, sin el correo de alza por versión (`sellItemVersionHigherTemplate`; el correo de pago no cambia); si lo recibido vale menos que lo aceptado, `422 OVER_VERSION_CAP` sin escribir; otra versión que la confirmada, `409 VERSION_ALREADY_SET`; `adjust`, `409`. Antes, en esta rama sola, pagaba 50000 (tus hallazgos NL-S5 y el NL-Q2 de `qa`).
3. Criterio nuevo NL-10 y sus pruebas. UNA aserción existente cambió a propósito (NL-6: «baja ACEPTADA y luego rechazada: aprobar con received» pasó de `409` a `200` con 40000): es cambio de regla, no hallazgo.

## Qué mides y atacas (con k/N)
1. LA FUSIÓN: el diff de la fusión contra cada padre, en `backend` y `frontend`: contra `8d17ee19` solo debe quedar lo de §NO-LLEGO-APROBADA; contra el otro padre, solo lo que llega. ¿Se perdió o se duplicó algo (guardas `isReturnedStillCounted`, `pickupDoneAt: null` en el CAS, llamadas a `publishedSellRequest`, `restoreAcceptedPrices`, `countingLineWhere`)? `backend/prisma` idéntico a `8d17ee19`; FS-12 (`photo-stock`) verde.
2. NUNCA MÁS DE LO ACEPTADO. Línea con rebaja aceptada, por cada camino alcanzable: «No llegó» o rechazo por otra causa (también por `reject-items`) y después `approve` sin `received`; con `received` igual, distinto y con la versión sin confirmar (que valga 45000, 60000 y 35000); `adjust`; aprobar → «No llegó» → aprobar. En cada uno: la línea, el total, el `payout` de la mesa, el detalle del vendedor y lo que sella `pay-spei` deben ser ≤ lo aceptado. ¿Hay algún camino que pague 50000? Con rebaja NO aceptada (pendiente, retirada, vencida) deben seguir las reglas de antes. Correos: 0 de alza con rebaja aceptada; el de pago sale con la cifra sellada.
3. NUNCA SE PAGA UNA CARTA DEVUELTA. Fila a la vez devuelta y mal (cuenta, con `pickupDoneAt`, guarda 50000 con 40000 aceptado): `pay-spei` y `convert-to-inventory` ⇒ `409`, sin pago, sello ni alta; di EXACTAMENTE qué queda escrito (se admite la corrección del precio a lo aceptado y su asiento) y si repetir la llamada escribe otra vez. Tras `pickup-done`: aprobar y ajustar ⇒ `409 PICKUP_ALREADY_DONE` (repite en corto tu matriz de caminos: antes 0 de 88 cambiaban la fila).
4. CARRERAS (N≥30 cada una; tu hallazgo NL-S1 daba 4 de 40): «No llegó» ∥ pagar; aprobar una rechazada ∥ pagar; «Quitar de la cuenta» ∥ pagar; aprobar ∥ «Entregada» (NL-5). Con la transacción única se espera 0 de N sellos con un total viejo y 0 respuestas `500`. Si NL-S1 da 0 de N en las tres, dilo con todas las letras (cierra una fila pendiente); si no, sigue siendo la deuda conocida.
5. MUTACIONES propias sobre la regla nueva (las del constructor van en el mensaje de arranque; repite las que dudes y añade las tuyas).
6. PERMISOS: 401 y 403 igual que antes en lo tocado.
7. SUITES: `no-llego-aprobada`, `baja-aceptada`, `ajuste-legado`, `photo-stock`, las de integración de `buylist` de pago, recogida y respuesta a la baja (lístalas), unitarias de `buylist`, `tsc --noEmit`, eslint de lo tocado.

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
NL-S2 (fila vieja ya en inventario bloquea el pago de la solicitud), NL-S3, NL-S4, NL-S6, NL-T1; `ids-stamped-ingest` (IDS-B7) roja también en la base; BA-S9, BA-S10, BA-S3; antes de aprobar, la fila rechazada con rebaja aceptada enseña como pactado lo ofertado (deuda de pantalla; no cambia el pago).

## Informe (≤14 líneas)
VEREDICTO de seguridad y de calidad (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; k/N de los puntos 1 a 7; NL-S1 y NL-S5: cerrados o no, con sus cifras; hallazgos nuevos con id (siguiendo tu numeración NL-S…), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
