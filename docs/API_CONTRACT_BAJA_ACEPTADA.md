# §BAJA-ACEPTADA — Lo que el vendedor aceptó es lo que se paga
Sobre §AJUSTE-LEGADO. **Solo `buylist` y una migración de datos**: sin pantalla, esquema, verbos ni códigos.

## 1. Reglas
1. Línea `accepted`: `approve` (estado no final) escribe `approvedPriceCents = revisedPriceCents`, sobre `offeredPriceCents` y `versionPay` aunque valga más, también tras rechazarla. Siguen `422 OVER_VERSION_CAP` y el tope AML. Sin `revisedPriceCents` (no alcanzable): `500 OFFERED_PRICE_MISSING`, sin escribir. Con importe en el cuerpo: `422 OFFER_PRICE_IMMUTABLE`.
2. **Sin cambio:** baja `pending` + «Aprobar al pactado (retira la baja)» ⇒ ofertado y `cancelled`; sin baja, `cancelled`, `declined` o `expired` ⇒ lo de hoy.
3. **Carreras:** candado (regla 9 de §AJUSTE-LEGADO) y CAS de `approve` por `itemStatus` (más `revisionState='pending'` si retira la baja): quien leyó `pending` y llega tarde recibe `409`.
4. **Fila mal** (para 4, 5 y 6): línea `accepted`, `aprobada` o `convertida_inventario`, con `approvedPriceCents > revisedPriceCents`. **Solo se baja, nunca se sube** sin una persona. 4 y 6 exigen además solicitud viva (`liveRequestWhere()`: no terminal y `closedAt` nulo) y `paidAt` nulo. `pay-spei`, tras sus salidas por pagada o cerrada, iguala esas filas a `revisedPriceCents` y recalcula el total, en una transacción **que confirma aparte**; el `where` exige lo anterior y el `approvedPriceCents` leído. La pantalla mandaba el neto viejo ⇒ `409 PAYOUT_CHANGED`.
5. **Costo al convertir:** fila mal no pagada ⇒ `acquisitionCostCents = revisedPriceCents`. Pagada (`paidAt` o estado `pagada`): el `approvedPriceCents` releído.
6. **Al desplegar, una vez** (`migrate deploy`): migración de datos, un solo `DO`, que corrige toda fila mal y deja en `approvedTotalCents` lo que da el recálculo (`countingLineWhere()`), solicitudes `FOR UPDATE`. Sin correos. SQL simple, candados solicitud → líneas, sin `RAISE`, nombre posterior a `20270112000000_spei_excess_manual_return`.
   - **Reintento (manda sobre «SQL simple»):** **todo** el recorrido va en un `BEGIN … EXCEPTION WHEN deadlock_detected OR lock_not_available` dentro de un `LOOP`: hasta 5 intentos, `pg_sleep(1)` entre ellos. Nunca un bloque por solicitud: conservaría líneas ya tomadas y el ciclo volvería. Deshacer el bloque suelta sus candados de solicitud y línea y sus asientos. Ningún otro error se atrapa.
   - **Espera acotada:** antes del `LOOP` y fuera del bloque (rige también al diferir), `set_config('lock_timeout', '5s', true)`. Cubre la tx normal de una solicitud (5 s); los 5 intentos (≈29 s), la de la fusión (30 s).
   - **Agotados: no aborta.** Termina sin error y, sin candados, deja por cada solicitud que siga mal un `AuditLog` `buylist.request.accepted_price_restore_deferred` (`SellRequest`, id; `after` `{attempts, sqlstate}`; actor nulo). Las corrige la regla 4 o la 1, sin job; hasta entonces las pantallas enseñan el importe de más, pero el servidor nuevo no lo registra como pago.
7. **Bitácora:** cada línea que corrijan 4 o 6 deja, en la misma transacción, un `AuditLog` `buylist.item.accepted_price_restore` (`SellRequestItem`, id; `before` `{approvedPriceCents}`, `after` `{approvedPriceCents, sellRequestId}`). Actor: `actorUserId` de quien registra el pago, sin rol; en 6, nulo.

## 2. Criterios (rojo primero; ofertado 50000, aceptado 40000, `F` = envío; «mal» = fila mal a 50000)
- **BA-1** Aceptar, `approve`: línea y total 40000; `pay-spei` sella 40000−F. Rojo: sin regla 1.
- **BA-2** (dos) Aceptar una, `reject`, `approve`: esa línea 40000, también en total y pago. Rojo: tomar `approvedPriceCents` o lo ofertado.
- **BA-3** BA-1 y lo recibido vale 60000: 40000. Rojo: gana `versionPay`.
- **BA-4** `approve` con baja `pending`, sin baja y `declined` (dos): 3/3 50000. Rojo: `revisedPriceCents` siempre.
- **BA-5** Mal, `aprobada` y `convertida_inventario` (2/2): pagar 50000−F da `409 PAYOUT_CHANGED`, sin pago y línea en 40000; con 40000−F, `200`. Rojo: sin regla 4, dentro de la tx del pago, o solo `aprobada`.
- **BA-6** `approve` pausado tras leer `pending`, entra `accept`: `409`, línea 40000. N=30: nunca `accepted` con 50000. Rojo: CAS sin `itemStatus` ni `revisionState`.
- **BA-7** Mal, `aprobada`, sin pieza: convertir sin `paidAt` da costo 40000; con `paidAt`, 50000. Rojo: costo de `agreedPriceCentsOf`; no mirar `paidAt`.
- **BA-8** Mal; en una solicitud con fila mal, además líneas `rechazada`, `skip`, sin `offerDecision`, `declined` y `cancelled` con aprobado sobre revisado. Aparte: con `paidAt`, `closedAt` y cada estado terminal (4/4). SQL dos veces: `GET` admin y DTO del vendedor (`items[]`) dan lo aceptado; total como `countingLineWhere()`; lo demás intacto; un asiento. Sin filas mal: sin cambios. Rojo: sin migración; total distinto; sin filtro de `revisionState`, `paidAt`, `closedAt` o estado.
- **BA-9** BA-5 y dos `pay-spei` a la vez: un asiento, 50000 → 40000. Rojo: sin asiento, fuera de la tx, o `where` sin el importe leído.
- **BA-10** Mal; entre la lectura y la tx de la regla 4 se siembra **un** campo: `paidAt`, `closedAt`, estado terminal, `itemStatus` o `revisedPriceCents` (5/5): ni línea ni asiento. Rojo: `where` sin esa guarda.
- **BA-11** En 30000 con aceptado 40000: ni migración ni `pay-spei` (neto 30000−F, `200`) la tocan; costo 30000. Rojo: `!=` en la regla 4, 5 o 6.
- **BA-12** Interbloqueo forzado. Mal en solicitudes A<B (por id). Un rival (`deadlock_timeout` 10 s; la sesión del SQL, 2 s) escribe la línea de B sin cambiar valores; arranca el SQL; cuando `pg_locks` lo muestra esperando, el rival escribe la de A y confirma. SQL sin error, 2/2 corregidas y con asiento: 5/5 en batería y 30/30 una vez; `migrate deploy` rc 0. Rojo: el SQL de hoy (`40P01`); `EXCEPTION` por solicitud.
- **BA-13** Agotados. El rival retiene la línea de B y la sesión **no** fija `lock_timeout`: sin error en ≥29 s, filas intactas, un `_deferred` por solicitud (2, `55P03`); después BA-5 sobre una paga lo aceptado. Rojo: sin `set_config` (no termina); abortar al agotar.
- **BA-14** Otro error al corregir (`check_violation`): el SQL falla y no queda nada. Rojo: atrapar `OTHERS`.

## 3. Límites
- Lo ya pagado no se toca. Una pieza ya dada de alta conserva su costo (no cambia pagos). Cuántas: NO MEDIDO.
- **Despliegue:** el servidor viejo paga lo repuesto (lo de hoy) si paga antes de la 6, o si tras ella re-aprueba y paga; re-aprobada y sin pagar, la corrige la regla 4. Cuánto dura: NO MEDIDO.
- **Sin cubrir:** un `statement_timeout` de la base menor que la espera abortaría (NO MEDIDO). `railway.json:9` da 300 s de arranque.
- **Al publicar:** sin horas que evitar. Recomendado: no aprobar ni pagar compras mientras publica.
- **Deuda §ALTA-LIGADA (`backend`, 2027-01-31):** el alta manual admite `sourceSellRequestItemId` y costo tecleado, que puede superar lo aceptado (no cambia el pago).
- **Candados (leído):** quien escribe línea y solicitud toma antes la solicitud; la fusión de versiones manuales (`manual-version-merge.service.ts:122`) no: la cubre el reintento.
- **Deuda §NETO-VENDEDOR (2027-01-08; BA-Q2):** el vendedor sigue leyendo `offer.netCents` (lo ofertado). `offer` no se muta.
- **§AJUSTE-PANTALLA (2027-01-31):** BA-Q1, Q3 y Q4.
- Ninguna prueba previa cambia (si queda roja, PARAR), salvo la constante `FROZEN_MIGRATIONS_SHA` (FS-12).

## 4. Compuerta y reversa
- **Tercera pasada:** `seguridad-lead`: BA-8 y BA-12 a BA-14 con mutaciones, la fusión del servidor viejo frenada contra la migración (N=30) y `migrate deploy` (vacía, con filas mal, 2.ª vez, sin la carpeta). `qa`: la suite de este anexo y FS-12.
- AUTO: el despliegue corre la 6. Reversa: revertir el código **sin borrar la carpeta de la migración**; lo corregido se queda.

## 5. Pregunta abierta
- ¿Volver al precio original **después** de que el vendedor aceptó? **Por defecto: no.**
