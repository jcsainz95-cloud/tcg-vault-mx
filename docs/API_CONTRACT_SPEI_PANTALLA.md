# API_CONTRACT_SPEI_PANTALLA — Ver los datos de transferencia y no pisar un SPEI vigente 💰

Anexo de `API_CONTRACT_LAK_SPEI.md` §B. HECHOS: 2026-12-22, 2026-12-11, 2026-12-13 (plazo: lote `SPEI-TTL-24`; «nada sale solo»). Sin `schema.prisma`, endpoints ni jobs nuevos. Gates: qa + seguridad-lead. Código leído, no ejecutado.
**Vigente** = `pending` + `spei` + `paymentExpiresAt > ahora`. **Vencido** = plazo cumplido.

## 1. Lo que ve el cliente
- SP-1 Tras «Obtener datos de transferencia»: CLABE, banco, referencia, monto, plazo, «Copiar CLABE», enlace de Stripe y «Ver mi pedido»; foco en las instrucciones; nunca «Tu carrito está vacío» (10/10).
- SP-2 Cuenta con carrito vacío: enlace a cada pedido vigente (no a vencidos), aunque SPEI esté apagado.
- SP-3 Detalle del vigente: los mismos datos (con parcial: recibido y faltante); si no se leen, aviso y «Reintentar».
- SP-4 Vencido aún `pending`: en detalle y `/pedido`, sin CLABE ni «Copiar»; «El plazo venció: no transfieras».
- SP-5 Lista y detalle de un `spei` `pending`, sin «Reanudar pago». Vigente: «Esperando tu transferencia · antes del {fecha y hora}»; en la lista además «Ver datos para transferir». **Vencido: solo «El plazo venció: no transfieras», sin ese enlace.** Tarjeta: sin cambio.
- SP-11 `/pedido` cancelado por plazo (`track.speiExpiredNote`), literal. es: «El plazo venció y liberamos las piezas. No transfieras. Si ya transferiste, revisaremos tu pago y te devolveremos el dinero; para dudas, escríbenos con tu número de pedido.» en: «The deadline passed and we released the items. Do not send the transfer. If you already did, we will review your payment and return your money; for questions, contact us with your order number.»
- SP-13 `ownReservation` (cotización de cuenta e invitado) suma `paymentMethod`. Si es `spei` sin vencer, en vez de «al pagar recuperas…»: «Estas piezas están en tu pedido {folio}, que espera tu transferencia.» / «These items are in your order {folio}, which is waiting for your transfer.», con el enlace o la línea del correo de §2; «Pagar» sigue activo. En pedidos de solo accesorios llega `null` (**aceptado**: ve el 409 al pagar).
- SP-16 Cada 409 de §2, también el repetido, lleva foco y vista a su aviso (`role="alert"`), como los rechazos de §CONTACTO, en cuenta e invitado. A 390 px: foco en el aviso y aviso entero a la vista.

## 2. Un SPEI vigente **no se sustituye**
Sustituirlo cancela una CLABE ya entregada: podría pagar dos veces.
1. Mismo carrito, `spei`, misma entrega y código ⇒ `200 reused`, mismo cobro.
2. **Corregir datos (invitado):** en el caso 1, si cambian nombre, celular o dirección, se actualizan en el pedido sin tocar cobro, importe ni plazo (`200 reused`; escritura condicionada a `pending`, auditada `order.contact_updated` sin valores). A domicilio exige además mismo CP y mismo costo de envío (sin cotización por CP, solo el CP; envío gratis congelado = mismo costo); si no, es el caso 3. Si al escribir ya no está `pending` ⇒ ese 409, sin cambios. Sin cambiar datos, una cotización más cara da `200 reused` con el importe congelado. Con la cotización vencida sale antes `SHIPPING_QUOTE_STALE`, sin escribir. El correo no se actualiza.
3. Si no, y el carrito comparte alguna pieza con el vigente, o (pedido sin piezas) lleva **exactamente sus mismos accesorios sueltos (artículo y cantidad) y paquetes de energías, lleve o no cartas** ⇒ `409 PAYMENT_IN_PROGRESS`, `details {orderId, orderNumber, paymentMethod:'spei', paymentExpiresAt}`. Cero escrituras y cancelaciones, tampoco de otros pedidos propios: se evalúa antes de sustituir.
4. Otro carrito ⇒ pedido nuevo; el SPEI queda intacto y sus accesorios no cuentan como disponibles en `session`. La cotización aún puede contarlos (**aceptado**: `session` manda y responde sin existencias).
5. Rige en cuenta e invitado y como guarda en `supersedeOwnOrder`. Sin PI y creado hace ≥ 2 min (nunca hubo CLABE), o vencido ⇒ sustituible.

**Aviso del 409**, uno solo y cierto aunque el dinero ya haya llegado. es: «Tu pedido {orderNumber} se paga por transferencia y no se cambió nada. Si ya transferiste el total, no pagues otra vez: te avisaremos por correo. Si no, hazlo antes del {date}.» en: «Order {orderNumber} is paid by bank transfer and nothing was changed. If you already sent the full amount, do not pay again: we will email you. If not, send it before {date}.» Sin fecha, acaba en «antes de que venza el plazo» / «before the deadline». Cuenta: «Ver datos para transferir»; invitado: «Los datos están en el correo "Transferencia pendiente"». Sin «Reintentar en un momento». Se quita y reactiva «Pagar» cuando el cliente cambia cualquier dato que viaja al pagar (carrito, método, código, entrega, envío, nombre, celular, correo o dirección); un refresco de la cotización no lo quita.
Con los **mismos** datos sin instrucciones legibles sigue el `503` previo al lote (`orders.service.ts:1684`): PENDIENTES `SPEI-REUSO-503`.

Para SPEI vigente este §2 manda sobre §CONTACTO §3.1. **Regla 6** (máx. 3): el vigente sigue contando.

## 3. Dinero tras vencer o sustituir
El pedido no revive (regla 10). El dinero queda en el saldo del Customer y se **marca** (`late`, `partial_expired` o `excess`; `API_CONTRACT_SPEI_EXCEDENTE.md` §2). **Nada se devuelve solo**: el dueño pulsa «Devolver» (avisos 30/60/75 días); el cliente recibe «Te devolvemos» al confirmar Stripe.
## 4. `qa` (SPEI local): SP-1…5, 11, 13…16 y
- SP-6 Vigente + mismas piezas con tarjeta (cuenta; invitado con token), o una pieza más o menos ⇒ 409; `pending`, PI vivo, piezas `reserved`, 0 PI nuevos.
- SP-7 Mismo carrito con SPEI ⇒ `200 reused`, misma CLABE, 1 pedido.
- SP-8 Sin piezas en común ⇒ pedido nuevo, SPEI intacto; última unidad de accesorio apartada ⇒ mensaje de sin existencias.
- SP-9 Tarjeta ⇒ sustitución y «Reanudar pago» como hoy.
- SP-10 Vencido: el barrido libera; transferencia posterior ⇒ 1 marca `late`, 0 devoluciones.
- SP-12 En `contacto-recoger.e2e-spec.ts`: otro celular, nombre, calle o referencia ⇒ `200`, mismo PI no cancelado, datos nuevos; otro CP con otro costo, entrega o código ⇒ 409, datos intactos.
- SP-14 💰 Al liquidar un `spei` a domicilio o recoger, dentro de la transacción y ya ganado el paso a `settled`, se **relee** `shippingAddressSnapshot` y con eso nace el envío (`payments.service.ts:693-745`). Corrección confirmada antes ⇒ datos nuevos en el envío. Llegada tras ganar el pago ⇒ 409, nada cambia. Enviada ya liquidado ⇒ compra nueva (piezas vendidas ⇒ `ITEM_UNAVAILABLE`), pedido y envío intactos. N ≥ 10 en paralelo: envío = pedido siempre.
- SP-15 💰 Corregir datos lee las instrucciones **antes** de escribir (`guest-checkout.service.ts:910-919`). Ilegibles (dinero ya en Stripe sin liquidar, o Stripe no contesta) ⇒ 409 de §2, 0 escrituras. Con la copia de ≤ 30 s (`spei.service.ts:227-235`) puede dar `200`: vale SP-14.

## 5. Ataques (`seguridad-lead`)
SPEI y tarjeta en paralelo (N ≥ 10): nunca se cancela una CLABE entregada. Carrito mixto: ningún PI cancelado. Sin token o con token ajeno no se leen ni cambian datos de otro. Corrección contra webhook en paralelo (SP-14). No se pasan los topes de pendientes. SP-15 lee Stripe **dentro** de la transacción (juzgarlo): con Stripe lento y repeticiones no debe agotar el pool; su límite de espera < el de la transacción.

## 6. Tareas
- **backend** y **devops**: sin tareas (`86994a9c` cumple SP-15).
- **frontend**: SP-16 y cuándo se quita el aviso (`GuestCheckoutView.tsx:261`, `:890`; `CheckoutView.tsx`); pruebas.

**AUTO**: `order-reservation-sweep` (15 min) vence y libera; lo demás ocurre en la petición; ante la duda no se cancela; sin paso nuevo del dueño.

## Preguntas abiertas
- **P-SP-1** Si pidió transferencia y prefiere tarjeta, ¿puede cancelarla él? **Por defecto: no**; espera a que venza. Alternativa: botón «Ya no voy a transferir»; si aun así transfiere, queda en «Saldos a favor SPEI» y lo devuelves tú.
