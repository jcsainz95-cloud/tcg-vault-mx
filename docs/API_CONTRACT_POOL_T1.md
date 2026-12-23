# API_CONTRACT_POOL_T1 — Sustituir un pago con tarjeta sin retener la base 💰

Sobre `2c8fa0e1`. Reabre P-80. Sin migración, job, ajuste, endpoint ni código de error nuevo; sin cambio de `frontend/`.

## 1. Decisión
**Ninguna espera a Stripe ni al PI de otra petición ocurre con una transacción abierta** (`session`, cuenta e invitado).
1. La `tx` hace lo de hoy. Si `supersedeOwnOrder` necesita cerrar un PI (o esperar a que se adjunte), **lanza una señal interna** `NeedsPiClose{orderId, paymentIntentId|null}`: rollback, cero escrituras, sin conexión ni puerta.
2. Fuera de la `tx`: `closePaymentIntent`, igual que hoy. Sin `closed` ⇒ el mismo `409 PAYMENT_IN_PROGRESS` o `503 PAYMENT_PROVIDER_UNAVAILABLE`.
3. Con `canceled` confirmado, **otra `tx` desde cero** (puerta, releer, decidir), que recibe los PI cerrados por esta petición. Solo esos se sustituyen; otro ⇒ otra vuelta.
4. PI `null` (orden < 2 min): la espera de 5 s va fuera. Si no aparece, la siguiente `tx` sustituye; **tras** `failPendingOrder` (ya con candado de fila) relee el PI: si apareció ⇒ señal y rollback.
5. Plazo total de espera por petición: **15 s** (constante) ⇒ `503`, cero escrituras. La llamada abandonada no deja rechazo sin capturar. Cada vuelta cierra o dispensa algo nuevo.

**Por qué.** Quien espera la puerta también retiene conexión. Acortar la espera no basta; una cola en memoria no sirve con varias instancias.

**P-80.** Queda: cancelar antes de crear; no soltar sin `canceled`; «huérfana de pago» (orden `pending` + PI `canceled`) legal y sanable; 8 s por intento. Cambia: la cancelación **sale** de la `tx` y se retira el riesgo aceptado de agotar el pool. Un PI `canceled` no vuelve a cobrar (NO MEDIDO contra Stripe real: confirmar uno cancelado en `e2e-real`).

## 2. Invariantes 💰
- I-1 Por carrito, a lo sumo un PI cobrable entregado: el nuevo se crea tras el commit, y el commit exige los sustituidos en `canceled`.
- I-2 Cancelación fallida o sin respuesta ⇒ se lee el estado; solo `canceled` avanza. `null` ⇒ `503`; `processing|succeeded|requires_capture|requires_action` ⇒ `409`. Cero escrituras.
- I-3 Cobro viejo pagado en el hueco, antes de cancelar ⇒ `409`; lo liquida su webhook.
- I-4 `succeeded` sobre un sustituido (`failed` es liquidable) ⇒ como hoy, en el webhook (reintenta Stripe): se honra con la pieza o copia; sin ella, «requiere atención» y correo al dueño, que decide devolver.
- I-5 Huérfana: la sanan el webhook `canceled`, el siguiente `session` o el barrido (cada 15 min tras la reserva de 60 ⇒ ≤ 75 min; si Stripe sigue fallando, reintenta y alerta a las 24 h).
- I-6 Se libera solo con `canceled`, CAS `pending → failed` y `reservationGuard`: nunca una pieza pagada ni dos veces.
- I-7 N reintentos, a la vez o no ⇒ 1 orden `pending`, 1 PI; misma clave `pi-order-<id>`.
- I-8 Reuso cuyo PI se lee `canceled` ⇒ **no** se entrega su `clientSecret`: se sustituye en la misma petición (hoy `paymentIntentForReuse` ignora el estado).
- I-9 `supersededOrderIds` del `201` incluye lo cerrado aquí aunque el webhook lo haya soltado antes.
- I-10 Un SPEI vigente no llega a la señal: la guarda de SPEI-PANTALLA §2 va antes y se reevalúa en cada vuelta.

## 3. Criterios
e2e `connection_limit=5&pool_timeout=10`; en CI no puede saltarse.
- PT-1 (candado) Stripe fallando a **12 s y 24 s**; 5 reintentos a la vez de (a) un invitado, (b) una cuenta, (c) cinco compradores; un ajeno compra 1 s después ⇒ ajeno `201` en < 3 s; ningún `500`; propios `503`; 0 escrituras. El doble retarda y falla cancelación **y** lectura de estado.
- PT-2 Lento sin fallar (9 s): propios `200/201`, I-7; ajeno < 3 s.
- PT-3 «Volver a pagar», cuenta e invitado: mismo carrito ⇒ `200 reused`, mismo PI; distinto ⇒ `201`, viejo `canceled` antes del PI nuevo, `supersededOrderIds` correcto; con código de un solo uso ⇒ se aplica y no suma intentos fallidos.
- PT-4 «Reanudar pago», cuenta: reserva viva ⇒ reusa; vencida ⇒ sustituye. Huérfana con mismo carrito ⇒ `201`, nunca el secreto viejo.
- PT-5 Sustituir ∥ `succeeded` del viejo, ambos órdenes: antes ⇒ `409` y `settled`; después (forzado) ⇒ I-4; nunca pieza en dos órdenes vivas.
- PT-6 Sustituir ∥ `canceled` del viejo entre las dos `tx`: `201`, I-9; no suelta lo de la orden nueva.
- PT-7 PI que se adjunta tarde (espera agotada, ambos cruces): la lenta recibe `409 ORDER_SUPERSEDED` o la sustitución cierra su PI; nunca dos cobrables entregados.
- PT-8 Plazo de 15 s ⇒ `503`, 0 escrituras; si la cancelación llega tarde, I-5.
- PT-9 Mutantes en rojo: cerrar o esperar el PI dentro de la `tx`; sustituir uno no cerrado; quitar la relectura; entregar secreto de PI `canceled`.

## 4. Tareas `backend`
1. «Crea `orders/close-before-supersede.ts`: la señal, el bucle (PI cerrados, dispensados, órdenes cerradas, plazo) y el cierre fuera de la `tx`.»
2. «En `supersedeOwnOrder` cambia solo el bloque de espera y cierre (`orders.service.ts:1248-1280`) y añade la relectura tras el CAS. No toques la guarda SPEI.»
3. «En las dos rutas de `session` envuelve con el bucle `runTx` **y** `paymentIntentForReuse`; el reuso excluye PI cerrados. `openAttempt`, precios y `tokens.issue`, una vez.»
4. «Escribe PT-1…9, amplía `TestStripeService`, adapta `orders.reservation-owner`, `orders.td4-failed-cas` y `td4-failed-cas.e2e` sin perder propiedades; actualiza los comentarios de `stripe.service.ts:179-205` y `reservation.ts:136-142`.»
5. «Parte de una base que ya tenga SPEI-PANTALLA; reporta otras llamadas a Stripe dentro de `$transaction` sin arreglarlas.»

**Compuertas:** `qa` y `seguridad-lead` (`orders`, `payments`).
**AUTO:** ocurre en la petición; I-5 y webhooks sanan sin botón. Excepción ya existente: la devolución de I-4.
**Fuera:** SPEI, barrido, reembolsos, `connection_limit` de producción (NO MEDIDO).
**Riesgos:** si el webhook `canceled` se adelanta, otro puede tomar la pieza (`ITEM_UNAVAILABLE`) y el motivo queda `canceled` (sin correo); cancelaciones simultáneas del mismo PI en Stripe real, NO MEDIDO.
