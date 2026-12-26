# §AJUSTE-LEGADO — No pagar de más ni sin respuesta; no cerrar solo lo debido
Sobre §M5-POR-PAGAR. **Solo backend (`buylist`); sin pantalla, esquema ni migración.** Cambia §M5-R R.3: `adjust` exige recepción.

## 1. Reglas (la 0 va primero; ⛔ ningún commit trae la 1 sin ella)
0. **Línea que cuenta** = `approvedPriceCents != null`, no `rechazada`, `offerDecision` nulo o distinto de `skip` (con `OR`: `not: 'skip'` borra los nulos).
   - `recomputeApprovedTotal` suma solo esas.
   - `pay-spei` **deriva el bruto de las líneas** en su transacción, también en filas ya infladas; sella ese total en `approvedTotalCents` junto con `payoutNetCents`; el tope mensual usa esa cifra. El CAS sigue sobre lo guardado.
   - `isPayable` exige alguna línea que cuente; sin ella `pay-spei`: `422 VALIDATION_ERROR`, sin escribir ni caer a `offerGrossCents` ni a lo guardado.
   - `OFFER_LINE_NULL` (emitir y cancelar oferta) anula también `approvedPriceCents`.
1. **Ajuste sin responder** = `offerSentAt == null`, `adjustmentSentAt != null` y alguna línea `ajustada`. Una definición en `sell-request-states.ts` (y su `where`). Con oferta mandan `ITEMS_NOT_DECIDED` y `REVISION_PENDING`.
2. **`adjust` exige `receivedAt`:** si no, `422 REQUEST_NOT_RECEIVED {sellRequestId,status}`, sin escribir. Con `offerSentAt` va antes `409 ADJUST_NOT_ALLOWED_IN_OFFER_CYCLE`.
3. **`pay-spei`** con ajuste sin responder: `409 REVISION_PENDING {itemIds}` (las `ajustada`), sin escribir; junto a `:11276` y en el `AND` del `updateMany`, no en `payableWhere()`. Si a media operación cambia el neto, antes puede salir `409 PAYOUT_CHANGED`.
4. **Segunda guarda (`:11538`):** la misma `409`, antes de «el monto cambió».
5. **Barrido (`buylist-sweep.service.ts:411-416`):** vence a 7 días solo lo de la regla 1; lectura y escritura comparten `where`.
6. **`respond` (`:3449`):** exige lo mismo; si no, `409 NO_LIVE_ADJUSTMENT`.
7. **Abandono a 30 días (`:441-452`):** `NOT` el `where` de «pagable sin pagar» (con la regla 1 y **sin** el término de líneas que cuentan: con total guardado no se cierra solo); lectura y escritura lo comparten.
8. Pantalla: sin cambios. `revisionPendingPay` **no** explica el botón apagado: solo sale si el ajuste entra con el modal abierto (`qa` AL-Q2).
9. (`e129d571`) `PATCH …/decision` (incluido `adjust`): **una** transacción como `reject-items` (`runSerializable`, `FOR UPDATE` de `SellRequest`, línea, recálculo); correos después. El que pierde no escribe ni da `500`: `pay-spei` choca (40001/P2034), `runSerializable` reintenta y relee: `409 PAYOUT_CHANGED` o `422`; agotado, `503 BUSY_TRY_AGAIN`. Decidir en `pagada`: `409 NO_LIVE_ADJUSTMENT`.
10. **Candado** en barridos 5 y 6 (una tx por fila), `respond` y `respondRevision`: `$transaction` READ COMMITTED (⛔ `runSerializable`); **primero** `SELECT … FOR UPDATE` de la `SellRequest` (nunca antes una línea); **después**, en otra sentencia, la escritura con el mismo `where`, que así se reevalúa. El `SELECT` no decide: `count` 0 = sin escribir ni contar; `respond` da su `409` de hoy. En el barrido, el fallo de una fila: `warn`, sigue con las demás y la corrida siguiente la retoma. `respondRevision` escribe línea y recalcula en esa tx; si la solicitud ya cerró: `409 NO_LIVE_ADJUSTMENT`.
11. **Plazo (amplía la 5):** además `OR: [{verifiedAt: null}, {verifiedAt: {lte: hace 7 días}}]`: los 7 días no vencen antes de 7 desde la verificación, cuando ya se puede responder. El abandono a 30 días no cambia.
## 2. Criterios (prueba roja primero; «viejo» = `offerSentAt` nulo)
- **AL-1** Viejo sin responder, pagar: 30/30 `409`; sin `pagada`, correo ni bounty. Rojo: sin regla 3.
- **AL-2** Ajuste que entra a media operación: `REVISION_PENDING`. Rojo: sin término del `AND` o regla 4.
- **AL-3** Viejo con sello y línea ya aprobada: paga `200`. Rojo: bloquear por el sello.
- **AL-4** Esa, a los 8 días: intacta. Rojo: barrido sin `ajustada`.
- **AL-5** Viejo sin responder: 8 días `rechazada`; 6, no. Rojo: exigir que no haya `ajustada`.
- **AL-6** Dos pagos a la vez sobre AL-3: un pago y un correo. Rojo: sin estado, `paidAt` ni `closedAt` en el `where`.
- **AL-7** `respond` sobre AL-3: `409`. Rojo: sin regla 6.
- **AL-8** `adjust` en `cotizada`, `aceptada`, `en_transito`: 3/3 `422`, nada cambia. Rojo: regla 2 solo en `approve`.
- **AL-9** Con oferta, `verificacion`, sello de 8 días: rechazadas 0/2; resuelta paga `200`, sin resolver `422 ITEMS_NOT_DECIDED`. Rojo: barrido sin `offerSentAt: null`.
- **AL-10** S2 (ajuste 50000 y 80000), total inflado guardado: `isPayable` `true`, neto 32000. Con 82000/112000: `409 PAYOUT_CHANGED {currentNetCents:32000}`, sin escribir. Con 32000: `200`, sella 32000 y total 50000. Sin monto: `400` por API; 32000 solo llamando al servicio. Rojo: sumar la `skip` al pagar.
- **AL-11** Hace 31 días: `verificacion` y `aprobada` pagables siguen 2/2; `recibida`, sin decidir ni aprobado, `abandonada` 3/3; con total y sin precios, sigue. Rojo: sin `NOT`, excluir toda `verificacion`, o exigir línea que cuente.
- **AL-12** Compradas rechazadas y `skip` con precio: `isPayable` `false`, `422`. Rojo: sumar la `skip`.
- **AL-13** Decidir en S2 guarda 50000; `offerDecision` nulo paga como hoy. Rojo: `recompute` sin filtro; `not: 'skip'` sin `OR`.
- **AL-14** Rechazo contra pago, 30 y 1 forzado (entre leer y escribir): nunca se paga una rechazada ni queda `pagada` sin línea `aprobada` confirmada antes; sellado = líneas que cuentan al confirmar.
- **AL-15** `countingLinesTotalCents` falla una vez en `approve`, `adjust` y `reject`: 3/3 `5xx` con línea, total y sello intactos. Rojo: recálculo fuera de la tx.
- **AL-16** Con la solicitud `FOR UPDATE` tomada por la prueba y la decisión ya esperando, `FOR UPDATE NOWAIT` de su línea pasa (3/3 verbos); al soltar, `200`. Rojo: sin el `FOR UPDATE` de `runWithSellRequestLocked`.
- **AL-17** Ajuste a otro importe a media operación: `409 PAYOUT_CHANGED`, nada escrito; pagar el `currentNetCents`: `409 REVISION_PENDING`. Rojo: sin regla 3 ni término del `AND`.
- **AL-18** Decisión pausada dentro de su tx (ya escribió la línea) contra barrido 5 y contra barrido 6 (31 días, última línea): al soltar, `200` y solicitud abierta, 2/2. Rojo: barrido sin `FOR UPDATE`.
- **AL-19** Igual contra `respond` `accept` y `decline`: 2/2 `409 NO_LIVE_ADJUSTMENT`, sin cerrar. Rojo: `respond` sin `FOR UPDATE`.
- **AL-20** `respondRevision` `accept` pausado contra barrido 6: `200`, sin abandonar. Con el barrido primero: `409 NO_LIVE_ADJUSTMENT`, línea intacta. Rojo: sin su candado.
- **AL-21** Ajuste en `recibida` hace 8 días, verificado hoy: el barrido no cierra y `accept` da `200`; verificado hace 8: `rechazada`. Rojo: sin regla 11.

## 3. Pruebas que ya estaban
**Se permite solo esto** (⛔ tocar importes, códigos u otras aserciones; borrar o saltar; si algo sigue rojo, PARAR):
- Lo permitido para las reglas 0-9 ya está aplicado (lista: §3 en `e240d30a`).
- **Código:** regla 5 plana (`...unansweredAdjustmentWhere()` + `adjustmentSentAt:{not,lte}` + el `OR` de la 11), sin `AND`.
- Reglas 10-11, nada más: todo doble unitario de prisma que pase por `respond`, `respondRevision` o los barridos 5 y 6 sin `$queryRaw` (hoy `respond-guard` y `no-raw-entity-response`) recibe solo la línea `$queryRaw: jest.fn(async () => [])`, con sus aserciones intactas; `sweep.closedat`, el `OR` literal de la 11 en R5; `ajuste-legado.e2e` AL-4, AL-5 y AL-9, envejecer `verifiedAt` junto con el sello. Los dobles `buylist-sweep.*` ya traen `$transaction` y `$queryRaw`: no se tocan.

## 4. AUTO, reversa, límites, fuera
- Se corrige al pagar, sin saneo ni mano. Reversa: revertir el commit.
- Límites: en filas viejas «Total aprobado» se ve inflado hasta pagar; lo ya pagado o rechazado no se toca; cuántas hay: NO MEDIDO. Una fila escrita a mano (total sin precios) no sale en «Por pagar» y queda abierta, sin alerta; reaprobar sus cartas le pondría precio (NO MEDIDO).
- Fuera: MP-S4 (antes 2027-01-31); MP-Q4 (`frontend`, 2027-01-31); lo no pagable se abandona a 30 días.
- **§BAJA-ACEPTADA** (`backend`, lote siguiente, antes 2027-01-08), ⚠ **paga de más** (AL-S7): tras aceptar el vendedor una baja, `approve` repone lo ofertado. Regla: con `revisionState='accepted'`, `approve` escribe `revisedPriceCents`. Rojo: aceptar y aprobar, o rechazar y aprobar, dejan lo ofertado.
- **§AJUSTE-RESPUESTA** (`backend` y `frontend`, antes 2027-01-31), ⚠ **dinero sin regla**: el vendedor puede cobrar menos de lo que creyó aceptar si el personal cambia el ajuste mientras él decide (MX$25 por MX$50, 5/5). Pide el importe visto en `respond` y pantalla, y el correo del ajuste, que hoy no existe (AL-Q9).
- **§AJUSTE-PANTALLA** (antes 2027-01-31): AL-Q1..Q8 de `qa`. Deuda `backend` (2027-01-31): AL-S4 y AL-S5 de `seguridad-lead` (pre-check de la 3 sin prueba propia).
- **Pregunta 1** (AL-S6, antes 2027-01-31): las cartas llegaron hace 31 días; hoy las revisamos, aprobamos una y propusimos otro precio por otra. En la siguiente pasada automática la venta se cierra como «abandonada»: el vendedor ya no puede contestar, no cobra ni la aprobada, no recibe correo y sus cartas siguen en la tienda sin devolución registrada. Igual si en 30 días no acabamos de revisarlas. ¿Debe ser así? Por defecto: sí, como hoy.
- **Pregunta 2:** ¿revisar si alguna venta ya pagada salió de más? Por defecto: no.
