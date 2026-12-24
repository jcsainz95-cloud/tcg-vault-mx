# §BAJA-ACEPTADA — Lo que el vendedor aceptó es lo que se paga
Sobre §AJUSTE-LEGADO. **Solo backend (`buylist`) y una migración de datos**: sin pantalla, esquema, verbos ni códigos nuevos.

## 1. Reglas
1. Línea `accepted`: `approve` (estado no final) escribe `approvedPriceCents = revisedPriceCents`, sobre `offeredPriceCents` y `versionPay` aunque valga más, también tras rechazarla. Siguen `422 OVER_VERSION_CAP` y el tope AML. Sin `revisedPriceCents` (no alcanzable): `500 OFFERED_PRICE_MISSING`, sin escribir. Con importe en el cuerpo: `422 OFFER_PRICE_IMMUTABLE` (baja aceptada ⇒ hay oferta); nunca manda sobre lo aceptado.
2. **Sin cambio:** baja `pending` + «Aprobar al pactado (retira la baja)» ⇒ ofertado y `cancelled`; sin baja, `cancelled`, `declined` o `expired` ⇒ lo de hoy.
3. **Carreras:** candado (regla 9 de §AJUSTE-LEGADO) y CAS de `approve` por `itemStatus` (más `revisionState='pending'` si retira la baja): quien leyó `pending` y llega tarde recibe `409`.
4. **Fila mal** (una definición para 4, 5 y 6): línea `accepted`, `aprobada` o `convertida_inventario`, con `approvedPriceCents > revisedPriceCents`. **Solo se baja, nunca se sube** sin una persona (la menor: AJUSTE-LEGADO-APROBAR-MENOR). 4 y 6 exigen además solicitud viva (`liveRequestWhere()`: estado no terminal y `closedAt` nulo) y `paidAt` nulo. `pay-spei`, tras sus salidas por pagada o cerrada, iguala esas filas a `revisedPriceCents` y recalcula el total, en una transacción **que confirma aparte**; el `where` exige lo anterior y el `approvedPriceCents` leído. La pantalla mandaba el neto viejo ⇒ `409 PAYOUT_CHANGED`.
5. **Costo al convertir:** fila mal no pagada ⇒ `acquisitionCostCents = revisedPriceCents`. Pagada (`paidAt` o estado `pagada`): el `approvedPriceCents` releído. Lo demás, como hoy.
6. **Al desplegar, una vez** (`migrate deploy`): migración de datos, un solo bloque `DO`, que corrige toda fila mal y deja en `approvedTotalCents` lo que da el recálculo del servidor (`countingLineWhere()`), solicitudes `FOR UPDATE`. Sin correos. Así mesa y «Por pagar» enseñan lo aceptado **antes** de transferir. Si falla, el servidor no arranca y nada más se publica sin `migrate resolve`: SQL simple (`DO`, `gen_random_uuid()::text`, `INSERT INTO "AuditLog"`, y `FOR UPDATE`, que estrena aquí y mide BA-8), candados solicitud → líneas, sin `RAISE`, nombre posterior a `20270112000000_spei_excess_manual_return`.
7. **Bitácora:** cada línea que corrijan 4 o 6 deja, en la misma transacción, un `AuditLog` `buylist.item.accepted_price_restore` (`SellRequestItem`, id; `before` `{approvedPriceCents}`, `after` `{approvedPriceCents, sellRequestId}`). Actor: `actorUserId` de quien registra el pago, sin rol; en 6, nulo.

## 2. Criterios (rojo primero; ofertado 50000, aceptado 40000, `F` = envío; «mal» = fila mal a 50000)
- **BA-1** Aceptar, `approve`: línea y total 40000, neto 40000−F; `pay-spei` sella lo mismo. Rojo: sin regla 1.
- **BA-2** (dos) Aceptar una, `reject`, `approve`: esa línea 40000, también en total y pago. Rojo: tomar `approvedPriceCents`, con respaldo en lo ofertado.
- **BA-3** BA-1 y lo recibido vale 60000: 40000. Rojo: dejar ganar a `versionPay`.
- **BA-4** `approve` con baja `pending`, sin baja y `declined` (dos): 3/3 50000. Rojo: usar `revisedPriceCents` siempre.
- **BA-5** Mal, `aprobada` y `convertida_inventario` (2/2): pagar 50000−F da `409 PAYOUT_CHANGED`, sin pago y línea en 40000; con 40000−F, `200`. Rojo: sin regla 4, dentro de la tx del pago, o solo `aprobada`.
- **BA-6** `approve` pausado tras leer `pending`, entra `accept`: `409`, línea 40000. N=30: nunca `accepted` con 50000. Rojo: CAS sin `itemStatus` ni `revisionState`.
- **BA-7** Mal, `aprobada`, sin pieza: convertir sin `paidAt` da costo 40000; con `paidAt`, 50000. Rojo: costo de `agreedPriceCentsOf` (1.ª); no mirar `paidAt` (2.ª).
- **BA-8** Mal, con líneas `rechazada`, `skip` y sin `offerDecision`, todas con precio. Aparte: una con `paidAt`, una con `closedAt` y una por estado terminal con `closedAt` nulo (4/4). Correr el SQL dos veces: el `GET` admin y el DTO del vendedor (`items[]`, no `offer`) dan lo aceptado sin intentar pagar; total igual al agregado con `countingLineWhere()`; las aparte intactas; un asiento. Con base vacía y sin filas mal, termina sin cambios. Rojo: sin migración; total distinto; quitar el filtro de `paidAt`, `closedAt` o estado.
- **BA-9** BA-5 y dos `pay-spei` a la vez: un asiento, 50000 → 40000. Rojo: sin asiento, fuera de la tx, o `where` sin el importe leído.
- **BA-10** Mal; entre la lectura y la transacción de la regla 4 se siembra **un** campo: `paidAt`, `closedAt`, estado terminal, `itemStatus` o `revisedPriceCents` (5/5): la regla no escribe línea ni asiento. Rojo: quitar del `where` la guarda de ese campo.
- **BA-11** Sembrada en 30000 con aceptado 40000: ni migración ni `pay-spei` (neto 30000−F, `200`) la tocan, y su costo es 30000. Rojo: `!=` en la regla 4, 5 o 6.

## 3. Límites
- Lo ya pagado no se toca (Pregunta 2 de §AJUSTE-LEGADO). Una pieza dada de alta antes conserva su costo: de más, nunca paga de más. Cuántas: NO MEDIDO.
- Mientras despliega, el servidor viejo aún podría crear una fila mal: la cubre la regla 4.
- **Deuda §ALTA-LIGADA (`backend`, antes 2027-01-31):** el alta manual admite `sourceSellRequestItemId` y costo tecleado; la línea queda sin convertir y la regla 5 no corre: el costo puede superar lo aceptado (no cambia el pago).
- **Candados (leído):** quien escribe línea y solicitud en una transacción toma antes la solicitud ⇒ sin ciclo con la 6. Residual: la fusión de versiones manuales (`manual-version-merge.service.ts:122`) escribe líneas sin tomarla; exigiría 2 filas mal de un mismo producto manual y coincidir con el despliegue.
- **Deuda §NETO-VENDEDOR (`backend` y `frontend`, antes 2027-01-08; BA-Q2):** el vendedor sigue leyendo `offer.netCents` (lo ofertado), aun ya pagada. `offer` no se muta.
- **§AJUSTE-PANTALLA (antes 2027-01-31):** BA-Q1, BA-Q3 y BA-Q4 (sin versión confirmada, re-aprobar da `409 ITEM_FINAL`).
- Ninguna prueba previa cambia: si una queda roja, PARAR. Única excepción: `FROZEN_MIGRATIONS_SHA` (FS-12, `photo-stock.e2e-spec.ts:413`); `FROZEN_SCHEMA_SHA` no.

## 4. Compuerta y reversa
- **Segunda pasada:** `qa`: fila mal tras la migración, en mesa, «Por pagar» y DTO del vendedor, sin intentar pagar. `seguridad-lead`: BA-8 a BA-11 con sus mutaciones, dos `pay-spei` y los candados contra el código de `origin/production`.
- AUTO: el despliegue corre la 6; sin job ni mano. Reversa: revertir el código **sin borrar la carpeta de la migración**; lo corregido se queda. `backend` ensaya aplicada y sin carpeta (`migrate deploy`: rc y salida) y lo anota.

## 5. Pregunta abierta (dueño)
- ¿Forma de regresar al precio original **después** de que el vendedor aceptó? Hoy aprobar paga siempre lo aceptado. **Por defecto: no.**
