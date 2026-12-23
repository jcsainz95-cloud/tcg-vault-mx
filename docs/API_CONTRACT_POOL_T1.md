# API_CONTRACT_POOL_T1 — Sustituir un pago con tarjeta sin retener la base 💰

Sobre `2c8fa0e1`. Reabre P-80. Sin migración, job, ajuste, endpoint ni código de error nuevo; sin cambio de `frontend/`.

## 1. Decisión
**Ninguna espera a Stripe ni al PI de otra petición ocurre con una transacción abierta** (`session`, cuenta e invitado).
1. La `tx` hace lo de hoy. Si `supersedeOwnOrder` necesita cerrar un PI (o esperar a que se adjunte), **lanza una señal interna** `NeedsPiClose{orderId, paymentIntentId|null}`: rollback, cero escrituras, sin conexión ni puerta.
2. Fuera de la `tx`: `closePaymentIntent`, igual que hoy. Sin `closed` ⇒ el mismo `409 PAYMENT_IN_PROGRESS` o `503 PAYMENT_PROVIDER_UNAVAILABLE`.
3. Con `canceled` confirmado, **otra `tx` desde cero** (puerta, releer, decidir), que recibe los PI cerrados por esta petición. Solo esos se sustituyen; otro ⇒ otra vuelta.
4. PI `null` (orden < 2 min): la espera de 5 s va fuera. Si no aparece, la siguiente `tx` sustituye; **tras** `failPendingOrder` (ya con candado de fila) relee el PI: si apareció ⇒ señal y rollback.
5. Plazo total de espera por petición: **15 s** (constante) ⇒ `503`, cero escrituras. La llamada abandonada no deja rechazo sin capturar. Cada vuelta cierra o dispensa algo nuevo. El plazo cuenta desde la primera señal; la lectura del PI en el reuso va sin `tx` y fuera del plazo.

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
- I-9 `supersededOrderIds` del `201` incluye lo cerrado aquí aunque el webhook lo haya soltado antes. El `200 reused` responde siempre `[]`, también si esta petición cerró un PI antes de hallar la orden de su gemela.
- I-10 Un SPEI vigente no llega a la señal: la guarda de SPEI-PANTALLA §2 va antes y se reevalúa en cada vuelta.

## 3. Criterios
e2e `connection_limit=5&pool_timeout=10`; en CI no puede saltarse.
- PT-1 (candado) Stripe fallando a **12 s y 24 s**; 5 reintentos a la vez de (a) un invitado, (b) una cuenta, (c) cinco compradores; un ajeno compra 1 s después ⇒ ajeno `201` en < 3 s; ningún `500`; propios `503`; 0 escrituras. El doble retarda y falla cancelación **y** lectura de estado.
- PT-2 Cancelación lenta sin fallar (9 s; lecturas sin retardo): I-7; ajeno < 3 s. Cuenta ×5 ⇒ 1×`201` + 4×`200`, mismo PI; cinco compradores ⇒ 5×`201`; invitado ×5 con el token del pedido viejo ⇒ 1×`201` + 4×`409 ITEM_UNAVAILABLE`. Ese token no prueba que el pedido nuevo sea suyo (§4-R.3) y `PAYMENT_IN_PROGRESS` afirmaría un pago que no existe.
- PT-3 «Volver a pagar», cuenta e invitado: mismo carrito ⇒ `200 reused`, mismo PI; distinto ⇒ `201`, viejo `canceled` antes del PI nuevo, `supersededOrderIds` correcto; con código de un solo uso ⇒ se aplica y no suma intentos fallidos.
- PT-4 «Reanudar pago», cuenta: reserva viva ⇒ reusa; vencida ⇒ sustituye. Huérfana con mismo carrito ⇒ `201`, nunca el secreto viejo.
- PT-5 Sustituir ∥ `succeeded` del viejo, ambos órdenes: antes ⇒ `409` y `settled`; después (forzado) ⇒ I-4; nunca pieza en dos órdenes vivas.
- PT-6 Sustituir ∥ `canceled` del viejo entre las dos `tx`: `201`, I-9; no suelta lo de la orden nueva.
- PT-7 PI que se adjunta tarde (espera agotada, ambos cruces): la lenta recibe `409 ORDER_SUPERSEDED` o la sustitución cierra su PI; nunca dos cobrables entregados.
- PT-8 Plazo de 15 s ⇒ `503`, 0 escrituras; si la cancelación llega tarde, I-5. Incluye lectura previa y cancelación lentas (9 + 9 s): `503` esperado, no lo cubre PT-2. Mientras Stripe tarde > 7.5 s en cada una, sustituir da `503` con la reserva intacta.
- PT-9 Mutantes en rojo: cerrar o esperar el PI dentro de la `tx`; sustituir uno no cerrado; quitar la relectura; entregar secreto de PI `canceled`.

## 4. Límites conocidos (fuera de este lote)
- `SPEI-SALDO-EN-TX` (anotado 2026-12-23; **se cierra antes de encender transferencias**, hoy apagadas): leen el saldo en Stripe (hasta 3 × 8 s) dentro de una `tx` de 60 s `spei.service.ts:413` y `:553`. `:413` (`markBalance`) usa candado bloqueante: cada evento simultáneo retiene una conexión, también el que espera; con pool de 5, cinco lo agotan. `:553` («Devolver») usa `try`: una por saldo distinto pulsado a la vez. Deducido del código, NO MEDIDO.
- `POOL-T1-GEMELAS-INVITADO`: la pestaña perdedora (o quien perdió la respuesta) sigue con el token muerto; al recotizar puede leer «ya no está disponible y se quitó de tu carrito» sobre piezas que aparta su propio pedido nuevo, hasta que venza la reserva. Sin cobro doble. En la misma pestaña el doble clic no manda dos (`payInFlight`). NO MEDIDO en navegador.

**Compuertas:** `qa` y `seguridad-lead` (`orders`, `payments`).
**AUTO:** ocurre en la petición; I-5 y webhooks sanan sin botón. Excepción ya existente: la devolución de I-4.
**Fuera:** SPEI (ver §4), barrido, reembolsos, `connection_limit` de producción (NO MEDIDO).
**Riesgos:** si el webhook `canceled` se adelanta, otro puede tomar la pieza (`ITEM_UNAVAILABLE`) y el motivo queda `canceled` (sin correo); cancelaciones simultáneas del mismo PI en Stripe real, NO MEDIDO.
