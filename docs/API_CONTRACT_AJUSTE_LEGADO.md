# §AJUSTE-LEGADO — No se paga sin respuesta ni se cierra solo lo que la tienda debe

Encima de §M5-POR-PAGAR. **Solo backend (`buylist`); sin pantalla, esquema ni migración.** Cambia §M5-R R.3: `adjust` sí exige recepción.

## 1. Reglas
1. **Ajuste sin responder** = `offerSentAt == null` y `adjustmentSentAt != null` y alguna línea `ajustada`. Una sola definición en `sell-request-states.ts` (parte de `:301`, más su forma `where`). En ciclo de oferta un sello viejo no cuenta: mandan `ITEMS_NOT_DECIDED` y `REVISION_PENDING`.
2. **`adjust` exige `receivedAt`:** si no, **`422 REQUEST_NOT_RECEIVED {sellRequestId,status}`**, cero escrituras (`assertRequestReceived` y `receivedWhere`, `:9053`). Con `offerSentAt` sigue antes el `409 ADJUST_NOT_ALLOWED_IN_OFFER_CYCLE`.
3. **`pay-spei`:** con ajuste sin responder, **`409 REVISION_PENDING {itemIds}`** (las `ajustada`), sin escribir. Junto a `:11276` y en el `AND` del `updateMany` (`:11447`), no en `payableWhere()`.
4. **Segunda guarda (`:11538`):** la misma `409` si la releída lo tiene, antes de «el monto cambió».
5. **Barrido (`buylist-sweep.service.ts:411-416`):** vence a los 7 días solo lo de la regla 1; lectura y escritura comparten `where`.
6. **`respond` (`:3449-3461`):** exige lo mismo; si no, `409 NO_LIVE_ADJUSTMENT`.
7. **Abandono a 30 días (`:441-452`):** no toca una solicitud **pagable sin pagar**: `NOT` la forma `where` de `isPayableSellRequestWithItems` (con la regla 1), escrita junto a ella; lectura y escritura comparten `where`.
8. Pantalla: ya trata `REVISION_PENDING` (`BuylistFlowParts.tsx:120`, `revisionPendingPay`, es/en).

## 2. Criterios (prueba roja primero; «viejo» = `offerSentAt` nulo)
- **AL-1** Viejo sin responder, pagar: 30/30 `409`; ni `pagada`, registro, correo o bounty. Rojo: quitar las guardas de la regla 3.
- **AL-2** Ajuste que entra a media operación: nunca `pagada`, responde `REVISION_PENDING`. Rojo: quitar el término del `AND` o la regla 4.
- **AL-3** Viejo con sello y línea ya aprobada: paga `200`. Rojo: bloquear solo por el sello.
- **AL-4** Esa misma, a los 8 días: el barrido no la toca. Rojo: quitar `ajustada` del barrido.
- **AL-5** Viejo sin responder: a los 8 días `rechazada`; a los 6, no. Rojo: exigir que no haya `ajustada`.
- **AL-6** Dos pagos a la vez sobre AL-3: un pago y un correo. Rojo: quitar estado y `paidAt` del `where`.
- **AL-7** `respond` sobre AL-3: `409`, nada cambia. Rojo: quitar la regla 6.
- **AL-8** `adjust` en `cotizada` nueva, `aceptada` y `en_transito`: 3/3 `422`, sin sello ni línea cambiada. Rojo: regla 2 solo para `approve`.
- **AL-9** Con oferta, `verificacion`, sello sembrado de 8 días, línea comprada resuelta y sin resolver: rechazadas 0/2; resuelta paga `200`, la otra `422 ITEMS_NOT_DECIDED`. Rojo: quitar `offerSentAt: null` del barrido.
- **AL-10** Con oferta, sello y línea `skip` `ajustada`: `isPayable` no la frena. Rojo: quitar `offerSentAt == null` de la definición.

- **AL-11** Recibidas hace 31 días: pagables sin pagar (`verificacion`, `aprobada`) siguen 2/2; no pagables (`recibida`, compradas sin decidir, nada aprobado) `abandonada` 3/3; `where` y función coinciden en sus combinaciones. Rojo: quitar el `NOT`, o excluir toda `verificacion`.

## 3. Antes de construir (local)
- Ya medido (`78456393`), verlo rojo: pagar sin responder 30/30; barrido sobre resuelta 1/1 y `respond` 200; `adjust` en `cotizada` nueva 200 y rechazo tras recibirla 30/30.
- **S1** Pagable sin pagar, recibida hace 31 días: el barrido la deja `abandonada`. Si no se reproduce, PARAR.
- **S2** Con oferta, `skip` `ajustada` con precio viejo, resto aprobado: pagar por API (con `payout.netCents` y con el `currentNetCents` del `409`) y por pantalla (confirmar dos veces). Si sale más que lo ofertado de las compradas menos envío, PARAR y reportar; si solo `PAYOUT_CHANGED` sin pagar, anotar la cifra como límite. Leído: se espera que pague de más (`:11359` usa `approvedTotalCents`, `:9375` suma la `skip`, `BuylistFlowParts.tsx:104` reenvía el monto nuevo).

## 4. AUTO, reversa, límites, fuera
- Barrido ya programado; reintenta en la siguiente corrida. Sin saneo. Reversa: revertir el commit; sin datos que deshacer.
- Llegan solicitudes nuevas si el personal ajustó por API antes de la oferta. En la tienda: NO MEDIDO; lo ya rechazado no se reabre.
- Fuera: MP-S4 (aprobar a menor precio; antes 2027-01-31); MP-Q4 (mock, `frontend`, 2027-01-31); lo no pagable se sigue abandonando a los 30 días, aunque la demora sea de la tienda.
- **Pregunta al dueño:** si las cartas llegaron y en 30 días no hemos terminado de revisarlas, ¿la solicitud se sigue cerrando sola como «abandonada»? Por defecto: sí, igual que hoy.
