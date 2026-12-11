# API_CONTRACT_LAK_SPEI — Recoger en persona (con cita) + pago por SPEI

Fuente: HECHOS 2026-12-11 «Punto de entrega con cita en Lak Rincón Deli + textos de Nosotros + SPEI» (sustituye la fila 308 del 2026-11-18) y fila 496: la opción se llama **«Recoger en persona (con cita)» / «Pick up in person (by appointment)»**; Lak y su dirección salen como **dato debajo**; pago (tarjeta|SPEI) y entrega (envío|recoger) son elecciones independientes. **Los identificadores internos (`pickup_lak`, `OrderFulfillment`, `pickupLak`, `LAK_PICKUP`, `lak_pickup_enabled`) NO se renombran**: solo cambian rótulos. Enums (§0 no los conoce): `OrderFulfillment = ship | pickup_lak`; `PaymentMethodKind = card | spei`. Dinero en centavos MXN. Gates: qa + seguridad-lead (orders, payments). Todo cambio de `schema.prisma` pasa por el arquitecto; la migración es **aditiva**.
Nombres y comportamiento de Stripe verificados contra su documentación (2026-12-11; informe del orquestador). API fijada `2024-06-20` (`stripe.service.ts:139`): se usa `payment_method_types` (no `allowed_payment_method_types`). **NO VERIFICADO** = pendiente de prueba real.

---
## A. §LAK — «Recoger en persona (con cita)»

### A.1 Reglas
1. Tercera forma de entrega, junto a domicilio y bóveda: **Recoger en persona (con cita)**, **sin costo**. Lugar: **Lak Rincón Deli, Pico de Verapaz 435, local 1, Jardines en la Montaña, Tlalpan, CDMX** (café abierto al público; **no es tienda TCG HUNT con horario**: se entrega solo con cita).
2. Aplica **solo al invitado** (compra a domicilio: carta suelta, sellado, accesorios y energías). **La cuenta no tiene compra a domicilio** (solo bóveda; verificado en código): sin envío no hay recoger en persona para la cuenta, la pantalla no lo ofrece y `POST /checkout/session` con `pickup_lak` ⇒ `400 VALIDATION_ERROR {field:'fulfillment'}`. **Bóveda no cambia**: la carta no sale. El retiro de bóveda queda fuera de este anexo.
3. El pedido `pickup_lak` **no pide dirección, CP, teléfono de envío ni cotización**; no consulta Skydropx/FedEx ni el motor §ENV3. `shippingFeeCents = 0`, `shippingQuoteSnapshot = {free:'pickup'}` y `shippingAddressSnapshot = {pickup:'lak'}` (marcador sin datos personales: el CHECK `Order_direct_ship_has_address_chk` exige snapshot no nulo; los lectores toleran un snapshot sin campos), sin guía. Los umbrales («gratis desde MX$4,000») no intervienen.
4. Cierre: reutiliza §PERSONA. El pedido pagado entra al armado (M4) con etiqueta **«Recoger en persona»**; al «Preparado» (`preparedAt`) el botón existente **«Entregado en persona»** lo pasa a `entregado` (mismos efectos de inventario, paquetería 0, un correo). Como el envío vale 0, **AG-25 nunca se dispara**. No se crea estado nuevo de envío: «Por recoger» = `picking` + `fulfillment=pickup_lak`.
5. **Cita por WhatsApp de trabajo**, no por formulario: enlace `https://wa.me/<número>?text=<texto codificado>` con el folio. Número = **única fuente** `CONTACT_PHONE` (`frontend/src/lib/about.ts:25`, helper `whatsappHref()`; HECHOS 2026-11-01 «WhatsApp público»). **Nunca** otro número ni uno escrito en un texto suelto. Texto prellenado es: «Hola, quiero agendar mi cita para recoger mi pedido {folio} en Lak Rincón Deli.»; en: «Hi, I'd like to schedule a pickup appointment for order {folio} at Lak Rincón Deli.»
6. Dirección y texto de lugar viven en **una constante** (`LAK_PICKUP` en el backend, expuesta por la sesión de checkout y reutilizada por Nosotros, ficha y correo): cambiar la dirección = un solo sitio.

### A.2 Contrato
- **Sesión pública de checkout** (`guest-orders.controller.ts:52`) añade `pickupLak: { enabled, name, address }`.
- **`POST /checkout/guest/session` y `POST /checkout/guest/quote`**: campo opcional `fulfillment: 'ship' | 'pickup_lak'` (default `'ship'`). Con `pickup_lak` no se exigen `shippingAddress`, CP ni `shippingQuoteId` (si vienen, se ignoran). Con `lak_pickup_enabled=off` ⇒ `409 PICKUP_DISABLED`. `quote` con `pickup_lak` devuelve el **mismo cuerpo** que hoy con `breakdown.shippingFeeCents = 0` (sin cotización ni umbral). **`POST /checkout/session` (cuenta, solo bóveda)** no ofrece la opción: `pickup_lak` ⇒ `400`. `POST /orders` no existe.
- **Pedido (DTO de lectura, invitado `/pedido`, cuenta y admin)**: `fulfillment` y, si es `pickup_lak`, `pickup: { address, whatsappUrl }` (solo pagado y no entregado). `GET /admin/orders` suma también `pickupLak: boolean` y `awaitingTransfer: boolean` (derivados).
- **Armado**: filas de `GET /admin/shipments` (`AdminShipmentDTO`) y `ShipPreparationOrderDTO` llevan **`fulfillment`** (`'ship'|'pickup_lak'`; retiro de bóveda y pedidos viejos ⇒ `'ship'`) y **`pickupOverdue: boolean`** (`true` ⇔ existe la marca `OrderNotice kind='pickup_overdue'` del job `pickup-reminder`; una sola consulta por página, sin N+1). `pickupLak` (boolean, ya en `ShipPreparationOrderDTO`) queda como alias; el cliente usa `fulfillment`.
- **Filtros admin (clase E de C-EQ-1, `Object.values(OrderFulfillment|PaymentMethodKind)`; vacío ⇒ sin filtro; otro valor ⇒ `400 VALIDATION_ERROR {field, allowed}` sin eco)**, filas del registro §0-Q punto 4 (escritas aquí; en el censo pasan a `transcrita`): `GET /admin/orders?fulfillment=` · `GET /admin/orders?paymentMethod=` · `GET /admin/shipments/picking-list?fulfillment=` · `GET /admin/reports/operations/flow?fulfillment=`.
- **Schema (aditivo)**: `enum OrderFulfillment { ship pickup_lak }`; `Order.fulfillment OrderFulfillment @default(ship)`. Ajuste `lak_pickup_enabled` (bool, default `on`; clase super_admin no money-out; es interruptor de emergencia, no paso manual).

### A.3 Textos (es / en; el frontend los pone en `messages/*.json`)
- **Checkout, opción**: «Recoger en persona (con cita) · Gratis» / «Pick up in person (by appointment) · Free»; debajo, como dato, `{name} · {address}` del servidor y «agendas tu cita por WhatsApp después de pagar». Desglose: «Recoger en persona (con cita)» + «Gratis». Barra: «Recoger en persona · gratis» / «Pick up in person · free». Elegir pago y elegir entrega son grupos separados.
- **Ficha (carta y sellado)**, bajo el texto de envío: «Gratis: recógelo en persona con cita (Lak Rincón Deli, Tlalpan, CDMX).» / «Free: pick it up in person by appointment (Lak Rincón Deli, Tlalpan, CDMX).» Sin días ni horarios.
- **Otros rótulos**: etiqueta de armado/pedidos admin «Recoger en persona» / «Pick up in person»; `/pedido` «Recoger en persona (con cita)»; `PICKUP_DISABLED` «Recoger en persona no está disponible en este momento. No se cobró nada: elige otra forma de entrega.»; correo «te espera»: «Tu pedido te espera para recoger en persona» / «Your order is waiting for in-person pickup»; informe diario «Por recoger en persona: n» / «To pick up in person: n». **Sin cambio**: texto prellenado de WhatsApp (idéntico en `lak-pickup.ts` y `messages/*.json`), Nosotros y la dirección.
- **Nosotros** (es/en): «Entregamos en persona con cita en Lak Rincón Deli (dirección completa)…» (hecho; `messages/*.json` `intro`); ninguna frase «no atendemos/no tenemos tienda física» (es/en, `seo.ts`); sin `LocalBusiness` con horario.
- **Correo de confirmación (pickup_lak)**: bloque «Cómo recoger»: folio, dirección, botón «Agendar cita por WhatsApp» (enlace con folio), nota «Sin cita no podemos entregarte». Sin bloque de guía ni rastreo. Con SPEI el botón de cita aparece **hasta que el pago esté confirmado** (el correo de instrucciones SPEI no lo lleva).
- **Correo «listo para recoger»**: al marcar «Preparado» un pedido `pickup_lak`, un correo automático (idempotente por pedido) con el mismo botón.

### A.4 Finanzas y reportes
- Envío 0, **sin costo de paquetería**; el P&L no marca «costo faltante» (regla §PERSONA); fuera de AG-26 y de la tabla §ENV3. Reembolso: sin envío que devolver.
- Reportes de flujo: dimensión `fulfillment` (`byFulfillment`); «Por recoger» (`picking` + `pickup_lak`) aparte de «Por enviar». Informe diario: cuántos por recoger y el más antiguo.

### A.5 Automático (regla AUTO)
- **Disparo**: correo de cita al confirmarse el pago; «listo para recoger» al «Preparado»; job `pickup-reminder` cada 6 h (idempotente por pedido y escalón) a los **7 y 14 días**. Reintento: cola de correo.
- **Dudoso**: a los **30 días** sin recoger ⇒ `pickup_overdue` (`pickupOverdue` en armado e informe diario; no cancela ni reembolsa). Ver P-LAK-1.

### A.6 Criterios de aceptación LAK
- LAK-1 Con `lak_pickup_enabled=on`, el checkout de **invitado** muestra «Recoger en persona (con cita) · Gratis» con tarjeta o con SPEI; el de cuenta (solo bóveda) no la muestra y `POST /checkout/session` con `pickup_lak` ⇒ 400. `grep -r "Recoger en Lak\|Pick up at Lak" frontend/messages backend/src` = 0.
- LAK-2 Pedido `pickup_lak`: 0 llamadas a cotización/guía; `shippingCents=0`; no exige dirección ni CP (prueba de integración con mock de Skydropx que falla si se invoca).
- LAK-3 El desglose mostrado = cobrado (total sin envío) para carta, sellado y accesorios.
- LAK-4 `fulfillment` omitido ⇒ `ship` y el comportamiento actual no cambia (regresión §ENV3 verde).
- LAK-5 `lak_pickup_enabled=off` ⇒ `409 PICKUP_DISABLED` y la opción desaparece de la sesión.
- LAK-6 El pedido pagado aparece en armado con «Recoger en persona» (`fulfillment='pickup_lak'`; `pickupOverdue=true` a los 30 días); «Preparado» + «Entregado en persona» ⇒ `entregado`, 1 correo, 0 AG-25; 2 pulsaciones ⇒ 1 entrega.
- LAK-7 El enlace usa `whatsappHref()`/`CONTACT_PHONE` con el folio codificado (es/en según idioma); ningún otro número en los textos nuevos.
- LAK-8 La ficha usa la forma corta de A.3; la dirección completa sale en checkout, correo y Nosotros (es y en); «No atendemos en persona» ya no está en `messages/*.json` (`grep` = 0).
- LAK-9 Correo `pickup_lak` sin guía/rastreo; con SPEI, sin botón de cita hasta pagar.
- LAK-10 Reporte de pedidos filtra por `fulfillment`; «Por recoger» no se suma a «Por enviar».
- LAK-11 `pickup-reminder`: 7 y 14 días ⇒ 1 correo cada uno (sin duplicar al re-ejecutar).
- LAK-12 A 30 días ⇒ `pickup_overdue`, sin cancelar ni reembolsar.

---
## B. §SPEI — transferencia bancaria (solo SPEI, sin OXXO)

### B.1 Reglas
1. Método nuevo `paymentMethod: 'spei'` (invitado y cuenta, y con cualquier `fulfillment`). **Solo SPEI**: OXXO y los demás métodos de efectivo siguen apagados; **ningún PaymentIntent de TCG HUNT lleva `oxxo`**.
2. Stripe **customer_balance** con `bank_transfer` tipo `mx_bank_transfer`. PaymentIntent con: `customer` **obligatorio**, `amount`, `currency: 'mxn'`, `payment_method_types: ['customer_balance']`, `payment_method_data: { type: 'customer_balance' }`, `payment_method_options.customer_balance: { funding_type: 'bank_transfer', bank_transfer: { type: 'mx_bank_transfer' } }`, `confirm: true`, `metadata` como hoy, `idempotencyKey` por pedido. `StripeService.createPaymentIntent` gana una variante `createSpeiPaymentIntent`; la ruta de tarjeta (`automatic_payment_methods`, `stripe.service.ts:193`) **no se toca**.
3. **Customer**: **uno por pedido SPEI, también para cuentas** (idempotencia `cus-order-{orderId}`, correo y folio en `metadata`; sin `User.stripeCustomerId`). Motivo: la CLABE es **permanente por Customer** y Stripe concilia solo; compartido, el dinero tardío de un pedido pagaría otro. El saldo sobrante vive en ese Customer.
4. **Pago diferido**: el PI queda esperando (`requires_action`; Stripe devuelve `next_action.display_bank_transfer_instructions` con CLABE, banco, referencia y `hosted_instructions_url`; sin vigencia propia: el plazo es nuestro). El pedido queda `pending` con `paymentMethod=spei`; **solo `payment_intent.succeeded` lo paga** (como la tarjeta; mismos efectos de titularidad, correo y finanzas). El envío/entrega no se prepara hasta entonces.
5. **Interruptor y activación automática** (la cuenta de Stripe aún NO tiene SPEI): ajuste `spei_mode` = `auto` (default) | `off`. SPEI se ofrece solo si `spei_mode=auto` **y** la prueba de capacidad pasa. **Prueba de capacidad** (el sondeo contra Stripe corre **solo** en el job `spei-capability-probe`: al desplegar, cada 15 min mientras SPEI está inactivo y cada 6 h mientras está activo; guarda el último resultado). Las peticiones públicas (`GET /checkout/shipping-rule`, checkout) **solo leen ese resultado y nunca llaman a Stripe**; sin resultado ⇒ `speiAvailable=false`. Señal principal `GET /v1/payment_method_configurations` ⇒ `customer_balance.available`. Refuerzo: PI de MX$10 `customer_balance` **sin confirmar** con **un único Customer de sondeo fijo** (no uno por día), y cancelarlo; cualquier error de Stripe ⇒ `available=false`. Cuando Stripe lo active, la opción aparece **sola** en ≤ 15 min, sin que el dueño toque nada. El panel muestra «SPEI: activo / pendiente en Stripe / apagado» y el último sondeo; `off` es atajo de emergencia.
6. **Reserva extendida**: pedidos `spei` reservan hasta `paymentExpiresAt = createdAt + spei_reservation_ttl_hours` (ajuste, default **72 h**, rango 24–168). Tarjeta sigue en 60 min (`ORDER_RESERVATION_TTL_MIN`, `reservation.ts:26`). Durante la reserva la **pieza única** queda `reserved` (no se vende a otro; sellado/accesorios descuentan cantidad reservada igual que hoy). Anti-abuso: máx. **3 pedidos SPEI pendientes por correo y por IP**; el 4.º ⇒ `409 SPEI_PENDING_LIMIT`. El candado se toma también por **hash de IP**, dentro de la transacción (sin carrera). Tope global de pendientes: ajuste `spei_max_pending_global` (default 30). Decisión: los alias `+` del correo **no** se normalizan (cambiaría la identidad de cuentas existentes). `vault_operator` no ve CLABE ni referencia en `GET /admin/orders/:id`.
7. **Expiración**: el barrido `order-reservation-sweep` (cada 15 min, `scheduler.service.ts:298`) usa `paymentExpiresAt` por pedido (en tarjeta, el corte de 60 min actual). Al vencer: cancela el PI (`cancelPaymentIntent`, con la guarda B3: si Stripe dice `succeeded` **no** se libera), libera piezas (`reserved→listed`), marca el pedido vencido y manda **un** correo propio de SPEI «venció» (idempotente por `OrderNotice`); el correo genérico de §PEDIDOS-FALLIDOS «tu pago no se completó» **no corre** para pedidos `spei`. Recordatorios automáticos: correo a las **24 h** y a las **6 h** antes de vencer (job en el mismo barrido, idempotente por pedido y escalón).
8. **Pagos parciales** (`payment_intent.partially_funded`): el PI sigue esperando con `amount_remaining` menor. Se guarda `Order.speiReceivedCents`; la reserva **no se extiende ni se libera**; correo «Recibimos MX$X; faltan MX$Y» (idempotente por monto recibido) y la pantalla se actualiza. El cliente puede completar con una segunda transferencia a la misma CLABE/referencia. Si vence con parcial: se cancela el PI, el dinero recibido queda en el saldo del Customer y se **devuelve solo** (regla 9).
9. **Excedentes y dinero huérfano** (customer balance): Stripe aplica al PI **solo hasta su monto**; lo que sobra, y lo que llega a un PI cancelado/vencido o sin PI, queda en el `cash_balance` del Customer. Job `spei-balance-return` (disparado por `customer_cash_balance_transaction.created` / `cash_balance.funds_available` filtrado a `funded`/`unapplied_from_payment`, y por el barrido diario): el saldo se lee **dentro del candado**; si existe **cualquier** fila previa (`pending`, `quarantine` o `returned`) que cubra ese saldo, no se crea otra. Una fila `quarantine` **congela** ese Customer (sin devoluciones automáticas nuevas) hasta que el super_admin la resuelva; `resolve` consulta el saldo actual en Stripe, guarda el valor leído y solo cierra si es 0, si no ⇒ `409 SPEI_BALANCE_NOT_ZERO`, salvo marca explícita «devuelto fuera de Stripe» (entonces no se devuelve nada automático). Por cada saldo > 0 sin PI abierto ni fila previa, crea un **`SpeiBalanceReturn`** (único por `stripeTxnId`) y pide `POST /v1/refunds` con `origin=customer_balance`, `customer`, `amount`, `currency`. Backoff 10-20-40-80-160 min; tras 6 fallos o un `refund.failed` ⇒ `quarantine` (informe diario; devolución fuera de Stripe; ver P-SPEI-2). A los 75 días Stripe devuelve lo no conciliado y a los 90 lo pasa a nuestro saldo (`transferred_to_balance` ⇒ `quarantine`): nunca es ingreso. Idempotente (`spei-return-{stripeTxnId}`).
10. **Pedido pagado tarde** (llegó dinero tras vencer): no se «resucita» el pedido (la pieza puede ya estar vendida); el dinero sigue la regla 9 y el cliente recibe «tu pedido venció; devolvemos tu transferencia» y el correo «Te devolvemos» **solo sale cuando Stripe confirma la devolución**. En `/pedido` el estado del SPEI vencido es «Venció», no «Cancelado».
11. **Instrucciones**: pantalla de pedido (`/pedido/{ref}`) y correo «Transferencia pendiente» muestran **CLABE, banco, referencia, monto exacto** (`amountRemainingCents`), plazo (`paymentExpiresAt`), botón «Copiar CLABE», enlace `hosted_instructions_url`, y el estado (esperando / recibido parcial / pagado / vencido). **La página sigue accesible todo el plazo**: si el token de invitado (`GUEST_CHECKOUT_TOKEN_TTL_MIN = 120`) es más corto, el enlace del correo usa un token con vigencia `ttl SPEI + 7 días` (solo `spei`).
12. **Reembolsos de SPEI**: un reembolso de un pedido pagado por SPEI se pide con la misma acción de reembolso existente (idempotente, `@MoneyOut`); vuelve a la cuenta de origen (hasta 5 días hábiles; hasta 180 días tras el pago; no se cancela). Queda `pending` hasta `refund.updated`; el correo dice «te llegará a la cuenta desde la que pagaste; hasta 5 días hábiles». Si `refund.failed` ⇒ `quarantine` y devolución fuera de Stripe. `charge.dispute.*` no aplica.
13. **Conciliación**: job `spei-reconcile` cada hora: para cada pedido `spei` `pending` (y los vencidos en las últimas 72 h) lee el PI en Stripe; si está `succeeded` y el pedido no, ejecuta el **mismo** manejador del webhook (idempotente); el recibido parcial = `amount − amount_remaining`. Diario (04:30 UTC): recorre Customers con saldo ≠ 0 y dispara la regla 9. Finanzas muestra SPEI cobrado, pendiente, parciales, devuelto y en cuarentena. La **comisión** se lee del `balance_transaction` (no se asume tarifa); si falta se registra tal cual.

### B.2 Webhooks (`POST /webhooks/stripe`; handlers en `payments.service.ts:221`; la lista suscrita vive en `security/stripe-webhook-events.txt`)
Todos idempotentes por id de evento (mecanismo actual) y por pedido. | Evento | Acción |
|---|---|
| `payment_intent.requires_action` | solo registro |
| `payment_intent.processing` | no se espera en SPEI; si llega, inocuo (ni paga ni libera) |
| `payment_intent.partially_funded` | regla 8 |
| `payment_intent.succeeded` | **ya existe**: paga; el excedente nunca entra al PI (regla 9) |
| `payment_intent.payment_failed` / `.canceled` | **ya existen**: pedido fallido, correo «reintenta», libera reserva |
| `customer_cash_balance_transaction.created`, `cash_balance.funds_available` | regla 9 (nunca pagan pedidos) |
| `refund.created` / `refund.updated` / `refund.failed` | **nuevos**: reembolsos y devoluciones de saldo (sin cargo); reglas 9 y 12. `charge.refunded` ya existe |
Despliegue: `scripts/` (devops) sincroniza `enabled_events` por API, idempotente; si la llave no puede (NO MEDIDO) ⇒ excepción: el dueño los marca una vez en Stripe (≈ 2 min).

### B.3 Contrato
- **Sesión pública de checkout**: `speiAvailable: boolean` (caché 60 s, calculado con la regla 5) y `speiTtlHours`. El frontend **no pinta** la opción si es `false`.
- **`POST /checkout/guest/session` y `POST /checkout/session` (cuenta/bóveda)**: `paymentMethod: 'card' | 'spei'` (default `'card'`; `quote` no lo recibe). Con `spei` y no disponible ⇒ `409 SPEI_UNAVAILABLE`; más de 3 pendientes ⇒ `409 SPEI_PENDING_LIMIT`; total < MX$10.00 (1000 centavos) ⇒ `AMOUNT_TOO_LOW` antes de llamar a Stripe (máx. práctico MX$999,999.99). Respuesta con `spei`: `{ orderRef, payment: { kind: 'spei', clabe, bankName, reference, amountCents, amountRemainingCents, expiresAt, hostedInstructionsUrl } }` y **sin** `clientSecret`.
- **Lectura de pedido** (`GET /orders*`, seguimiento de invitado `/pedido`, admin): `paymentMethod`, `speiReceivedCents`, `paymentExpiresAt`, y `payment` = el mismo bloque `{kind:'spei',…}` **solo mientras `pending`** (con tarjeta ya pagada, `payment` es `{brand?,last4?}` **sin `kind`**: el cliente discrimina por `payment.kind === 'spei'`). Estado «esperando/parcial» = `status='pending'` + `paymentMethod='spei'` (+ `speiReceivedCents>0` ⇒ parcial), derivado en el cliente de estos campos.
- **Admin (pedidos)**: filtro `paymentMethod`; etiqueta «Esperando transferencia» (derivada de `pending` + `spei`, **sin** enum de estado nuevo); ficha del pedido con recibido/faltante y vencimiento.
- **Ajustes** (super_admin, `@MoneyOut`): `spei_mode` (`auto|off`, default `auto`), `spei_reservation_ttl_hours` (default 72).
- **Schema (aditivo)**: `enum PaymentMethodKind { card spei }`; `Order.paymentMethod @default(card)`, `Order.paymentExpiresAt DateTime?`, `Order.speiReceivedCents Int @default(0)`, `Order.stripeCustomerId String?`; tabla `SpeiBalanceReturn { id, stripeCustomerId, stripeTxnId @unique, amountCents, status(pending|returned|quarantine), attempts, nextAttemptAt, stripeRefundId?, createdAt }`. Índice parcial para el barrido por `paymentExpiresAt`.
- **Errores nuevos**: `PICKUP_DISABLED` 409, `SPEI_UNAVAILABLE` 409, `SPEI_PENDING_LIMIT` 409.

### B.4 Automático (regla AUTO)
- **Disparo**: webhooks, barrido de 15 min, `spei-reconcile` horario, `spei-capability-probe`, `spei-balance-return` (evento + 04:30 UTC). **Reintento**: Stripe + conciliación; devoluciones con backoff; cola de correo. **Dudoso**: se devuelve solo o `quarantine` (una línea en el informe diario). **Crecimiento**: ajustes, nada por set/carta.
- **Excepciones**: (1) eventos Stripe si la llave no puede escribir endpoints; (2) activar SPEI en Stripe es trámite del dueño (el sistema lo detecta solo).

### B.5 Criterios de aceptación SPEI
- SPEI-1 Con SPEI inactivo en la cuenta (sondeo falla) la sesión devuelve `speiAvailable=false`, el checkout no pinta la opción y `paymentMethod=spei` ⇒ `409 SPEI_UNAVAILABLE`.
- SPEI-2 Al activarlo Stripe, la opción aparece ≤ 15 min sin tocar el panel (prueba con doble de Stripe que cambia de respuesta).
- SPEI-3 `spei_mode=off` apaga la opción aunque Stripe lo tenga activo.
- SPEI-4 El PI SPEI lleva `customer`, `payment_method_types:['customer_balance']` y `mx_bank_transfer`; **no** lleva `automatic_payment_methods` ni `oxxo`; el PI de tarjeta es idéntico a hoy (prueba de snapshot de parámetros).
- SPEI-5 Reintentar el mismo checkout ⇒ mismo PI y mismo Customer (idempotencia); doble clic ⇒ 1 pedido.
- SPEI-6 El pedido `spei` reserva la pieza hasta `paymentExpiresAt` (72 h por defecto); un segundo cliente no puede comprarla; el pedido de tarjeta sigue venciendo a 60 min.
- SPEI-7 Vencido: PI cancelado, pieza `listed`, un solo correo; si el PI ya está `succeeded` no se libera (guarda B3).
- SPEI-8 Recordatorios a 24 h y 6 h: 1 correo cada uno; re-ejecutar el barrido no duplica.
- SPEI-9 `payment_intent.succeeded` paga el pedido con los mismos efectos que tarjeta (titularidad, correo, finanzas) y 1 sola vez ante evento duplicado.
- SPEI-10 `partially_funded` guarda `speiReceivedCents`, manda 1 correo por monto, no libera ni extiende la reserva.
- SPEI-11 Parcial vencido ⇒ PI cancelado y el recibido se devuelve solo (registro `SpeiBalanceReturn`, 1 devolución por `stripeTxnId`).
- SPEI-12 Excedente (saldo > 0 tras pagar, vía `cash_balance.funds_available`) ⇒ el pedido se paga por su monto y el sobrante se devuelve solo; nunca suma a ingresos.
- SPEI-13 Dinero llegado tras vencer ⇒ no se paga el pedido, se devuelve y el cliente recibe correo.
- SPEI-14 Fallo de devolución: 6 reintentos con backoff y luego `quarantine` visible en el informe diario.
- SPEI-15 `processing` y `requires_action` no pagan ni liberan.
- SPEI-16 Evento perdido: `spei-reconcile` paga el pedido igual que el webhook.
- SPEI-17 Pantalla y correo: CLABE, banco, referencia, monto exacto, plazo y enlace de Stripe; la página abre todo el plazo.
- SPEI-18 Reembolso SPEI: idempotente, `pending` hasta confirmar, correo claro; falla ⇒ visible y reintento.
- SPEI-19 Finanzas separa tarjeta y SPEI; comisión del `balance_transaction`, nunca fija.
- SPEI-20 Más de 3 pendientes por correo o IP ⇒ `409 SPEI_PENDING_LIMIT`.
- SPEI-21 `pickup_lak`+SPEI: sin botón de cita hasta pagar.
- SPEI-22 Nombres de Stripe cotejados con la documentación vigente y una transferencia de prueba; lo no verificado va a `docs/STATUS.md`.

---
## C. Preguntas al dueño (solo las que bloquean)
- **P-LAK-1** ¿Qué pasa con un pedido pagado que nadie recoge? **Recomendado**: avisos automáticos a 7 y 14 días y, a 30 días, etiqueta visible sin cancelar ni reembolsar solo (lo que queda en este anexo); la alternativa es reembolso automático a 30 días menos nada de envío.
- **P-SPEI-3** Stripe puede mandar por su cuenta correos de instrucciones SPEI (Dashboard) además de los nuestros: ¿los apagas para no duplicar, o los dejas? (sin decidir; no bloquea).
- **P-SPEI-2** Devolución que Stripe no pueda completar tras 6 intentos (`refund.failed` o saldo transferido a nuestra cuenta a los 90 días): **recomendado** `quarantine` y devolución fuera de Stripe; alternativa: saldo a su siguiente compra (no incluida).
