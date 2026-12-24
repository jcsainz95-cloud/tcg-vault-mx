# §BAJA-ACEPTADA — Lo que el vendedor aceptó es lo que se paga
Sobre §AJUSTE-LEGADO. **Solo backend (`buylist`)**: sin pantalla, esquema, verbos ni códigos nuevos.

## 1. Reglas
1. Línea `accepted`: `approve` (estado no final) escribe `approvedPriceCents = revisedPriceCents`, sobre `offeredPriceCents` y `versionPay` aunque valga más, también tras rechazarla. Siguen `422 OVER_VERSION_CAP` y el tope AML. Sin `revisedPriceCents` (no alcanzable): `500 OFFERED_PRICE_MISSING`, sin escribir.
2. **Sin cambio:** baja `pending` + «Aprobar al pactado (retira la baja)» ⇒ ofertado y `cancelled`; sin baja, `cancelled`, `declined` o `expired` ⇒ lo de hoy.
3. **Carreras:** candado (regla 9 de §AJUSTE-LEGADO) y CAS de `approve` por `itemStatus` y `revisionState`: quien leyó `pending` y llega tarde recibe `409`.
4. **Filas ya mal:** `pay-spei`, tras sus salidas por pagada o cerrada, busca líneas `accepted`, `aprobada` o `convertida_inventario`, con `approvedPriceCents != revisedPriceCents`. Si hay, en una transacción **que confirma aparte**, las iguala a `revisedPriceCents` (sin `paidAt` ni `closedAt`), recalcula el total y deja `warn`. La pantalla mandaba el neto viejo ⇒ `409 PAYOUT_CHANGED`.
5. **Costo al convertir:** línea `accepted` de solicitud **sin `paidAt`** ⇒ `acquisitionCostCents = revisedPriceCents`. Con `paidAt`: lo pagado, el `approvedPriceCents` releído. `revisedPriceCents` nulo (no alcanzable): como hoy. La línea no se escribe aquí.

## 2. Criterios (prueba roja primero; ofertado 50000, aceptado 40000, `F` = envío; una línea salvo «dos»)
- **BA-1** Aceptar, `approve`: línea y total 40000, neto 40000−F; `pay-spei` sella lo mismo. Rojo: sin regla 1.
- **BA-2** (dos) Aceptar una, `reject`, `approve`: esa línea 40000, y así en total y pago. Rojo: tomar `approvedPriceCents`, con respaldo en lo ofertado.
- **BA-3** BA-1 y lo recibido vale 60000: 40000. Rojo: dejar ganar a `versionPay`.
- **BA-4** `approve` con baja `pending`, sin baja y `declined` (dos): 3/3 50000. Rojo: usar `revisedPriceCents` siempre.
- **BA-5** Sembrada `accepted` a 50000, `aprobada` y `convertida_inventario` (2/2): pagar 50000−F da `409 PAYOUT_CHANGED`, sin pago y línea en 40000; con 40000−F, `200`. Rojo: sin regla 4, dentro de la tx del pago, o solo `aprobada`.
- **BA-6** `approve` pausado tras leer `pending`, entra `accept`: `409`, línea 40000. N=30: nunca `accepted` con 50000. Rojo: CAS sin `itemStatus` ni `revisionState`.
- **BA-7** Sembrada `accepted`, `aprobada` a 50000, sin pieza: convertir sin `paidAt` da costo 40000; con `paidAt`, 50000. Rojo: costo de `agreedPriceCentsOf` (1.ª); no mirar `paidAt` (2.ª).

Con **una** línea, `reject` cierra la solicitud y `approve` da `409 NO_LIVE_ADJUSTMENT` (`pay-spei`, `409`): nada se paga. Re-aprobar exige otra línea comprada sin rechazar.

## 3. Límites
- Lo ya pagado no se toca (Pregunta 2 de §AJUSTE-LEGADO). Una pieza dada de alta antes de este lote conserva su costo: falla a costo de más (menos ganancia en reportes, piso más alto), nunca paga de más. Cuántas: NO MEDIDO.
- El alta manual de inventario con `sourceSellRequestItemId` guarda el costo que teclea una persona: la regla 5 no la toca (leído).
- `declined` o `expired` y luego `approve` paga lo ofertado, como hoy.
- Sin versión confirmada, `approve` que manda lo recibido sobre una línea ya resuelta puede dar `409` sin escribir (previo; leído).
- Ninguna prueba previa cambia: si una queda roja, PARAR.

## 4. Compuerta y reversa
- **En compuerta:** `qa` por pantalla, sin recargar y rechazar-aprobar (dos líneas; también sin versión confirmada): línea, neto y pago = lo aceptado; convertir antes de pagar: costo = lo aceptado. `seguridad-lead`: carreras `accept`/`approve`/`pay-spei`/convertir; reglas 1, 4 y 5.
- AUTO: sin job ni mano. Reversa: revertir el commit.

## 5. Pregunta abierta (dueño)
- ¿Forma de regresar al precio original **después** de que el vendedor aceptó? Hoy aprobar paga siempre lo aceptado. **Por defecto: no.**
