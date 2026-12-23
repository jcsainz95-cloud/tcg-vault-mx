# §AJUSTE-LEGADO — No se paga de más ni sin respuesta; no se cierra solo lo debido
Sobre §M5-POR-PAGAR. **Solo backend (`buylist`); sin pantalla, esquema ni migración.** Cambia §M5-R R.3: `adjust` exige recepción.

## 1. Reglas (la 0 va primero; ⛔ ningún commit trae la 1 sin ella)
0. **Línea que cuenta** = `approvedPriceCents != null`, no `rechazada` y `offerDecision` nulo o distinto de `skip` (con `OR`, como `buylist-card-cap.ts:26`; `not: 'skip'` borra los nulos).
   - `recomputeApprovedTotal` suma solo esas.
   - `pay-spei` **deriva el bruto de las líneas** dentro de su transacción, también en filas ya infladas; al pagar sella ese total en `approvedTotalCents` junto con `payoutNetCents`, y el tope mensual usa esa cifra. El CAS sigue sobre lo guardado.
   - `isPayable` (y su `where`) exige además alguna línea que cuente; `pay-spei` sin ella: `422 VALIDATION_ERROR`, sin escribir ni caer a `offerGrossCents`.
   - `OFFER_LINE_NULL` (`:5059`; emitir y cancelar oferta) pone también `approvedPriceCents: null`.
1. **Ajuste sin responder** = `offerSentAt == null`, `adjustmentSentAt != null` y alguna línea `ajustada`. Una definición en `sell-request-states.ts` (`:301`, más su `where`). Con oferta, el sello no cuenta: mandan `ITEMS_NOT_DECIDED` y `REVISION_PENDING`.
2. **`adjust` exige `receivedAt`:** si no, `422 REQUEST_NOT_RECEIVED {sellRequestId,status}`, sin escribir (`:9053`). Con `offerSentAt` va antes `409 ADJUST_NOT_ALLOWED_IN_OFFER_CYCLE`.
3. **`pay-spei`** con ajuste sin responder: `409 REVISION_PENDING {itemIds}` (las `ajustada`), sin escribir; junto a `:11276` y en el `AND` del `updateMany` (`:11447`), no en `payableWhere()`.
4. **Segunda guarda (`:11538`):** la misma `409`, antes de «el monto cambió».
5. **Barrido (`buylist-sweep.service.ts:411-416`):** vence a 7 días solo lo de la regla 1; lectura y escritura comparten `where`.
6. **`respond` (`:3449`):** exige lo mismo; si no, `409 NO_LIVE_ADJUSTMENT`.
7. **Abandono a 30 días (`:441-452`):** `NOT` el `where` de «pagable sin pagar» (reglas 0 y 1), junto a `isPayableSellRequestWithItems`; lectura y escritura lo comparten.
8. Pantalla: ya trata `REVISION_PENDING` (`revisionPendingPay`).

## 2. Criterios (prueba roja primero; «viejo» = `offerSentAt` nulo)
- **AL-1** Viejo sin responder, pagar: 30/30 `409`; sin `pagada`, correo ni bounty. Rojo: sin regla 3.
- **AL-2** Ajuste que entra a media operación: `REVISION_PENDING`. Rojo: sin término del `AND` o regla 4.
- **AL-3** Viejo con sello y línea ya aprobada: paga `200`. Rojo: bloquear por el sello.
- **AL-4** Esa, a los 8 días: intacta. Rojo: barrido sin `ajustada`.
- **AL-5** Viejo sin responder: 8 días `rechazada`; 6, no. Rojo: exigir que no haya `ajustada`.
- **AL-6** Dos pagos a la vez sobre AL-3: un pago y un correo. Rojo: sin estado y `paidAt` en el `where`.
- **AL-7** `respond` sobre AL-3: `409`. Rojo: sin regla 6.
- **AL-8** `adjust` en `cotizada`, `aceptada`, `en_transito`: 3/3 `422`, nada cambia. Rojo: regla 2 solo en `approve`.
- **AL-9** Con oferta, `verificacion`, sello de 8 días: rechazadas 0/2; resuelta paga `200`, sin resolver `422 ITEMS_NOT_DECIDED`. Rojo: barrido sin `offerSentAt: null`.
- **AL-10** S2 (ajuste 50000 y 80000), total inflado ya guardado: `isPayable` `true` y `payout.netCents` 32000. Con 82000/112000: `409 PAYOUT_CHANGED {currentNetCents:32000}`, sin escribir. Con 32000 o sin monto: `200`, sella 32000 y total 50000. Nunca 82000 ni 112000. Rojo: sumar la `skip` al pagar.
- **AL-11** Hace 31 días: `verificacion` y `aprobada` pagables siguen 2/2; `recibida`, sin decidir y sin aprobado, `abandonada` 3/3; `where` = función. Rojo: sin `NOT`, o excluir toda `verificacion`.
- **AL-12** Compradas rechazadas y `skip` con precio: `isPayable` `false`, `422`. Rojo: sumar la `skip`.
- **AL-13** Decidir en S2 guarda total 50000; sin oferta (`offerDecision` nulo) paga igual que hoy. Rojo: `recompute` sin filtro; `not: 'skip'` sin `OR`.

## 3. Antes de construir (local)
- Medidos (ver rojos): pagar sin responder; barrido sobre resuelta y `respond` 200; `adjust` en `cotizada`; S1 (abandona lo pagable); S2 por API (82000 y 112000).
- **S3** Ninguna pagable legítima tiene total guardado sin líneas que cuenten (suite y siembras). Si alguna, PARAR.
- **S4** S2 cancelando y reemitiendo la oferta (línea vieja `skip`, luego `buy`): nunca sale más que compradas menos envío. Si sale más, PARAR.
- qa: S2 por pantalla muestra y paga 32000.

## 4. AUTO, reversa, límites, fuera
- Se corrige al pagar, sin saneo ni mano; barrido ya programado. Reversa: revertir el commit; lo sellado queda bien.
- Límites: en filas viejas «Total aprobado» sigue inflado hasta pagar; lo ya pagado o rechazado no se toca. Cuántas hay: NO MEDIDO.
- Fuera: MP-S4 (antes 2027-01-31); MP-Q4 (`frontend`, 2027-01-31); lo no pagable se abandona a 30 días.
- **Pregunta 1:** si las cartas llegaron y en 30 días no acabamos de revisarlas, ¿se cierra sola como «abandonada»? Por defecto: sí, como hoy.
- **Pregunta 2:** ¿revisar si alguna venta ya pagada salió de más? Por defecto: no.
