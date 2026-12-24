# §BAJA-ACEPTADA — Lo que el vendedor aceptó es lo que se paga
Sobre §AJUSTE-LEGADO. **Solo backend (`buylist`); sin pantalla, esquema ni migración.** Sin verbos ni códigos nuevos.

## 1. Reglas
1. Línea con `revisionState='accepted'`: `approve` escribe `approvedPriceCents = revisedPriceCents`, en cualquier `itemStatus` no final. Manda sobre `offeredPriceCents` y sobre `versionPay`, aunque valga más. Rechazar borra `approvedPriceCents` pero conserva `revisedPriceCents` y `accepted`: de ahí sale en ambos caminos. Siguen `assertWithinReceivedVersion` (`422 OVER_VERSION_CAP`) y el tope AML. `revisedPriceCents` nulo (no alcanzable): `500 OFFERED_PRICE_MISSING`, sin escribir; nunca lo ofertado.
2. **Sin cambio:** baja `pending` + «Aprobar al pactado (retira la baja)» ⇒ lo de hoy (ofertado) y `cancelled`; sin baja, `cancelled`, `declined` o `expired` ⇒ lo de hoy.
3. **Al mismo instante:** basta lo que hay (candado de la regla 9 de §AJUSTE-LEGADO y CAS de `approve` por `itemStatus` y `revisionState`): quien leyó `pending` y llega tarde recibe `409`.
4. **Filas ya mal (se corrigen al pagar):** `pay-spei`, después de sus salidas por pagada o cerrada, mira en las líneas ya leídas si alguna `aprobada` o `convertida_inventario` `accepted` tiene `approvedPriceCents != revisedPriceCents`. Solo entonces, en una transacción previa **que confirma aparte** (`runWithSellRequestLocked`): escribe `revisedPriceCents` en esas líneas, con solicitud sin `paidAt` ni `closedAt`, recalcula el total y deja `warn` con los ids. El pago sigue igual: la pantalla mandaba el neto viejo ⇒ `409 PAYOUT_CHANGED`; al recargar ve el correcto.

## 2. Criterios (prueba roja primero; ofertado 50000, aceptado 40000, una línea, `F` = envío)
- **BA-1** Aceptar y `approve`: línea y `approvedTotalCents` 40000, neto 40000−F; `pay-spei` sella lo mismo. Rojo: sin regla 1.
- **BA-2** Aceptar, `reject`, `approve`: igual que BA-1. Rojo: tomar el importe de `approvedPriceCents`, con lo ofertado de respaldo.
- **BA-3** Como BA-1 y lo recibido vale 60000: 40000. Rojo: dejar ganar a `versionPay`.
- **BA-4** `approve` con baja `pending`, sin baja y `declined`: 3/3 50000. Rojo: usar `revisedPriceCents` siempre que exista.
- **BA-5** Fila sembrada `accepted` a 50000, `aprobada` y `convertida_inventario` (2/2): pagar 50000−F da `409 PAYOUT_CHANGED {currentNetCents:40000−F}`, sin pago y con línea ya en 40000; con 40000−F, `200`. Rojo: sin regla 4, corregir dentro de la tx del pago, o solo `aprobada`.
- **BA-6** `approve` pausado tras leer `pending`, entra `accept`: `409`, línea 40000. Más N=30 a la vez: nunca `accepted` con 50000. Rojo: CAS sin `itemStatus` ni `revisionState`.

## 3. Pruebas que ya estaban
No hallé ninguna que afirme lo viejo (`accepted` en `backend/test`, sin ejecutar). **No se permite cambiar ninguna:** si una queda roja, PARAR.

## 4. Límites, compuerta, reversa
- Lo ya pagado no se toca (Pregunta 2 de §AJUSTE-LEGADO). El costo de una pieza ya dada de alta no se reescribe. Cuántas filas hay así: NO MEDIDO; las sin pagar salen en el `warn`.
- `declined` o `expired` y luego `approve` (también pantalla sin recargar) paga lo ofertado aunque al vendedor se le pidió recoger: como hoy.
- Sin versión confirmada, `approve` que manda lo recibido sobre una línea ya resuelta puede dar `409` sin escribir (previo; leído).
- **En compuerta:** `qa` por pantalla, ambos caminos (sin recargar; rechazar y aprobar): línea, neto y pago = lo aceptado, bien mostrado. `seguridad-lead`: carreras `accept`/`approve`/`pay-spei`; las reglas 1 y 4 no pagan menos ni más que lo aceptado.
- AUTO: sin job ni mano. Reversa: revertir el commit.
