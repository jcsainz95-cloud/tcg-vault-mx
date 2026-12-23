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
8. Pantalla: sin cambios (`revisionPendingPay`).
9. (`e129d571`) `PATCH …/decision` (incluido `adjust`): **una** transacción como `reject-items` (`runSerializable`, `FOR UPDATE` de `SellRequest`, línea, recálculo); correos después. El que pierde no escribe ni da `500`: `pay-spei` choca (40001/P2034), `runSerializable` reintenta y relee: `409 PAYOUT_CHANGED` o `422`; agotado, `503 BUSY_TRY_AGAIN`. Decidir en `pagada`: `409 NO_LIVE_ADJUSTMENT`.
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

## 3. Pruebas que ya estaban
**Se permite solo esto** (⛔ tocar importes, códigos u otras aserciones; borrar o saltar; si algo sigue rojo, PARAR):
- Dobles y fila sembrada de `buylist-cycle`: `approvedPriceCents` (`aprobada`) en líneas que sumen **exactamente** el total ya puesto, y el doble de `aggregate` que lo sume.
- BL-1 (`buylist.reject.spec.ts`): el `OR` de `offerDecision` en el `where` esperado.
- `pay-spei-where-composition` (B1 ventana, mutación, assert 9): `aggregate` da 40000 con la fila ya en `null`. Caso nuevo: `aggregate` `null` ⇒ `422`, sin `updateMany`.
- Añadir `offerSentAt: null, adjustmentSentAt: null` a: `baseRow` de `m5p` y `m5t`, `PAGABLE` de `amount-cas`, `fila` de la transición en `security`.
- `respond-guard`: el `updateMany` del doble evalúa `items.some` contra `[{itemStatus:'ajustada'}]`, sin meter `items` en la fila.
- **Código:** regla 5 plana (`...unansweredAdjustmentWhere()` + `adjustmentSentAt:{not,lte}`), sin `AND` (el doble lo salta).
- `offerSentAt: null` en `VENCIDA_R5` (`write-predicate`) y en `base()` (`seven-rules`); su doble no evalúa `items.some`: lo cubre AL-4.
- `sweep.closedat`, literales sin importar el helper. R5: `{id, status:{in:['verificacion','aprobada']}, closedAt:null, offerSentAt:null, adjustmentSentAt:{not:null,lte:<la de hoy>}, items:{some:{itemStatus:'ajustada'}}}`. R6: el de hoy más `NOT:` y el objeto de `payableUnpaidWhere()` del parche, transcrito.
- `m5r`, «`adjust` fuera del ciclo NO lo gana»: su cuerpo pasa a `receivedAt: RECIBIDA`; caso nuevo sin recepción: `422 REQUEST_NOT_RECEIVED {sellRequestId:'sr-1',status:'ofertada'}`, sin escribir. La regla 2 se queda: la pantalla solo ofrece ajustar en `recibida`/`verificacion`.
- BRJ-8 (a) y (b): solo la 2.ª barrera: espera local en `pg_stat_activity` (`Lock`, `ILIKE '%FROM "SellRequest" WHERE id%FOR UPDATE%'`); `esperarBloqueoDeFila(…,'SellRequest')` puede contar a la 1.ª. Respuestas sin cambio: (a) `409 CONFLICT {reason:'CONCURRENT_UPDATE'}` (pantalla: «Hubo un conflicto con el estado actual.»); (b) `200` y `[200,409]`. Si sale otra, PARAR.
- En compuerta: `qa` mide S2 por pantalla (paga 32000, nunca 82000 ni 112000); `seguridad-lead`, la carrera de `pay-spei` contra rechazo o aprobación de línea (nunca se paga una rechazada).

## 4. AUTO, reversa, límites, fuera
- Se corrige al pagar, sin saneo ni mano. Reversa: revertir el commit.
- Límites: en filas viejas «Total aprobado» se ve inflado hasta pagar; lo ya pagado o rechazado no se toca; cuántas hay: NO MEDIDO. Una fila escrita a mano (total sin precios) no sale en «Por pagar» y queda abierta, sin alerta; reaprobar sus cartas le pondría precio (NO MEDIDO).
- Fuera: MP-S4 (antes 2027-01-31); MP-Q4 (`frontend`, 2027-01-31); lo no pagable se abandona a 30 días.
- **Pregunta 1:** si las cartas llegaron y en 30 días no acabamos de revisarlas, ¿se cierra sola como «abandonada»? Por defecto: sí, como hoy.
- **Pregunta 2:** ¿revisar si alguna venta ya pagada salió de más? Por defecto: no.
