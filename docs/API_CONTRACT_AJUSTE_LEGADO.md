# §AJUSTE-LEGADO — Sin respuesta del vendedor no se paga ni se vence lo ya resuelto

Encima de §M5-POR-PAGAR. **Solo backend (`buylist`); sin pantalla, esquema ni migración.**

## 1. Reglas
1. **Ajuste sin responder** = `adjustmentSentAt != null` y alguna línea `ajustada`. Una sola definición en `sell-request-states.ts` (la de `:301`, extraída, más su forma `where`). El sello solo no cuenta.
2. **`pay-spei`:** con ajuste sin responder, **`409 REVISION_PENDING {itemIds}`** (las `ajustada`), sin escribir nada. Junto a la guarda de `:11276` y además en el `AND` del `updateMany` (`:11447`), no dentro de `payableWhere()`.
3. **Segunda guarda (`:11538`):** si la releída tiene ajuste sin responder, la misma `409`, antes de «el monto cambió».
4. **Barrido (`buylist-sweep.service.ts:411-416`):** solo vence a los 7 días con ajuste sin responder; lectura y escritura comparten el `where`.
5. **`respond` (`:3449-3461`):** exige lo mismo; con el sello y sin línea `ajustada`, `409 NO_LIVE_ADJUSTMENT` (un «no» tardío no rechaza una pagable).
6. Pantalla: ya trata `REVISION_PENDING` (`BuylistFlowParts.tsx:120`, clave `revisionPendingPay`, es/en) y recarga. Sin clave nueva.

## 2. Criterios (prueba roja primero)
- **AL-1** Pagar con ajuste sin responder: `409`; no queda `pagada`, ni registro de pago, correo o bounty. Rojo: quitar ambas guardas de la regla 2.
- **AL-2** El `where` del `updateMany` lleva el término; un ajuste que entra a media operación nunca acaba `pagada` y responde `REVISION_PENDING`. Rojo: quitarlo del `AND`, o quitar la regla 3.
- **AL-3** Sello puesto y línea ya aprobada: paga `200`. Rojo: bloquear solo por `adjustmentSentAt`.
- **AL-4** Esa misma, a los 8 días, el barrido no la toca. Rojo: quitar la línea `ajustada` del `where` del barrido.
- **AL-5** Con ajuste sin responder: a los 8 días `rechazada`; a los 6, no. Rojo: exigir que no haya `ajustada`.
- **AL-6** Dos pagos a la vez sobre AL-3: un solo pago y un correo. Rojo: quitar estado y `paidAt` del `where`.
- **AL-7** `respond` sobre AL-3: `409`, nada cambia. Rojo: quitar la regla 5.

## 3. Medir antes, en local con Postgres; si falla, PARAR
- **S1** Hoy `pay-spei` da 200 con ajuste sin responder (`offerSentAt` nulo).
- **S2** Hoy el barrido rechaza a los 8 días una con sello y sin línea `ajustada`.

## 4. AUTO, reversa, límites
- Job: el barrido ya programado; un fallo se repite en la siguiente corrida. Sin saneo: el sello sobrante deja de tener efecto.
- Reversa: revertir el commit (vuelven ambos defectos); sin datos que deshacer.
- Solo filas viejas: `offerSentAt` se escribe (`:5521`, `:5688`) y nunca se borra; `recibida` exige haber pasado por la oferta. En la tienda: NO MEDIDO; no se reabre nada ya rechazado.
- Fuera: aprobar fuera del ciclo con un precio tecleado menor, sin pedir ajuste. Preguntas al dueño: ninguna.
