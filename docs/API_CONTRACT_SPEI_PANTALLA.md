# API_CONTRACT_SPEI_PANTALLA — Ver la transferencia y no pisar un SPEI vigente 💰

Anexo de `API_CONTRACT_LAK_SPEI.md` §B. HECHOS 2026-12-22, -12-11, -12-13 (plazo: lote `SPEI-TTL-24`; «nada sale solo»). Sin `schema.prisma`, endpoints ni jobs nuevos. Gates: qa + seguridad-lead.
**Vigente** = `pending` + `spei` + `paymentExpiresAt > ahora`. **Vencido** = plazo cumplido.

## 1. Cliente
- SP-1 Tras «Obtener datos de transferencia»: CLABE, banco, referencia, monto, plazo, «Copiar CLABE», enlace de Stripe y «Ver mi pedido»; nunca «Tu carrito está vacío» (10/10). Foco: cuenta, en las instrucciones; invitado, SP-17.
- SP-2 Cuenta con carrito vacío: enlace a cada pedido vigente (no vencidos), aun con SPEI apagado.
- SP-3 Detalle del vigente: los mismos datos (parcial: recibido y faltante); si no se leen, aviso y «Reintentar».
- SP-4 Vencido aún `pending`: detalle y `/pedido` sin CLABE ni «Copiar»; «El plazo venció: no transfieras».
- SP-5 Lista y detalle de `spei` `pending`, sin «Reanudar pago». Vigente: «Esperando tu transferencia · antes del {fecha y hora}»; en la lista además «Ver datos para transferir». **Vencido: solo «El plazo venció: no transfieras», sin ese enlace.** Tarjeta: sin cambio.
- SP-11 `/pedido` cancelado por plazo (`track.speiExpiredNote`), literal. es: «El plazo venció y liberamos las piezas. No transfieras. Si ya transferiste, revisaremos tu pago y te devolveremos el dinero; para dudas, escríbenos con tu número de pedido.» en: «The deadline passed and we released the items. Do not send the transfer. If you already did, we will review your payment and return your money; for questions, contact us with your order number.»
- SP-13 `ownReservation` (cuenta e invitado) suma `paymentMethod`. Si es `spei` sin vencer, en vez de «al pagar recuperas…»: «Estas piezas están en tu pedido {folio}, que espera tu transferencia.» / «These items are in your order {folio}, which is waiting for your transfer.», con el enlace o la línea del correo de §2; «Pagar» sigue activo. Solo accesorios: `null` (**aceptado**: ve el 409).
- SP-16 Cada 409 de §2, también repetido, lleva foco y vista a su aviso (`role="alert"`), como los rechazos de §CONTACTO, en cuenta e invitado. A 390 px: foco en el aviso y aviso entero a la vista.

### Invitado
Vuelve a sus datos por el correo «Transferencia pendiente» (botón «Ver mi pedido» → `/pedido`; vive plazo + 7 días) o el botón de la pantalla. Al salir las instrucciones el navegador **borra token y carrito, como hoy**, y no guarda nada más (equipo compartido). Por eso en la tienda **no llega a SP-13, al 409 ni a «corregir datos»**: es deliberado; §2 sigue rigiendo en el servidor. Sin token nada se sustituye ni cancela. Si vuelve a comprar es otro pedido: pieza única ⇒ sin existencias; accesorios ⇒ posible segunda transferencia (**aceptado**, tope regla 6).

- SP-17 Invitado, 390×844 y 1366, ES/EN, pagando con clic y con Enter (10/10): al cargar, título y número de pedido enteros bajo el encabezado, foco en el título; el primer Tab va a «Copiar» el número.
- SP-18 Bajo la nota del correo. es: «Para volver a estos datos, abre el correo "Transferencia pendiente" y toca "Ver mi pedido". No hagas otro pedido. Si un dato de entrega está mal, escríbenos con tu número de pedido.» en: «To see these details again, open the "Pending transfer" email and tap "See my order". Do not place another order. If a delivery detail is wrong, contact us with your order number.»
- SP-19 En un navegador sin datos, el enlace del correo muestra la misma CLABE, banco, referencia, monto y plazo (3/3 ES/EN). Tras las instrucciones no quedan token ni carrito guardados.
- SP-20 Con el aviso 409 visible no se pinta SP-13; al quitarse, vuelve.
- SP-21 Sin «..» tras la fecha en el aviso 409 ni en el correo.

Beneficiario: no se muestra (P-SP-3). «Datos guardados»: descartado, el invitado no llega.

## 2. Un SPEI vigente **no se sustituye**
Sustituirlo cancela una CLABE ya entregada: podría pagar dos veces.
1. Mismo carrito, `spei`, misma entrega y código ⇒ `200 reused`, mismo cobro.
2. **Corregir datos (invitado):** en el caso 1, si cambian nombre, celular o dirección, se actualizan en el pedido sin tocar cobro, importe ni plazo (`200 reused`; escritura condicionada a `pending`; auditada `order.contact_updated` sin valores). A domicilio exige mismo CP y costo de envío (sin cotización por CP, solo el CP; envío gratis congelado = mismo costo); si no, caso 3. Ya no `pending` al escribir ⇒ ese 409, sin cambios. Sin cambiar datos, una cotización más cara da `200 reused` al importe congelado. Cotización vencida ⇒ antes `SHIPPING_QUOTE_STALE`, sin escribir. El correo no se actualiza.
3. Si no, y el carrito comparte alguna pieza con el vigente, o (pedido sin piezas) lleva **exactamente sus mismos accesorios sueltos (artículo y cantidad) y paquetes de energías, lleve o no cartas** ⇒ `409 PAYMENT_IN_PROGRESS`, `details {orderId, orderNumber, paymentMethod:'spei', paymentExpiresAt}`. Cero escrituras y cancelaciones, tampoco de otros pedidos propios: se evalúa antes de sustituir.
4. Otro carrito ⇒ pedido nuevo; SPEI intacto y sus accesorios no cuentan como disponibles en `session`. La cotización aún puede contarlos (**aceptado**: `session` manda y responde sin existencias).
5. Rige en cuenta e invitado y como guarda en `supersedeOwnOrder`. Sin PI y creado hace ≥ 2 min (nunca hubo CLABE), o vencido ⇒ sustituible.

**Aviso del 409**, uno solo y cierto aunque el dinero ya haya llegado. es: «Tu pedido {orderNumber} se paga por transferencia y no se cambió nada. Si ya transferiste el total, no pagues otra vez: te avisaremos por correo. Si no, hazlo antes del {date}.» en: «Order {orderNumber} is paid by bank transfer and nothing was changed. If you already sent the full amount, do not pay again: we will email you. If not, send it before {date}.» Sin fecha: «antes de que venza el plazo» / «before the deadline». Cuenta: «Ver datos para transferir»; invitado: «Los datos están en el correo "Transferencia pendiente"». Sin «Reintentar en un momento». Se quita y reactiva «Pagar» cuando el cliente cambia cualquier dato que viaja al pagar (carrito, método, código, entrega, envío, nombre, celular, correo o dirección); un refresco de la cotización no lo quita.
Con los **mismos** datos sin instrucciones legibles sigue el `503` previo al lote (`orders.service.ts:1684`): PENDIENTES `SPEI-REUSO-503`.
Para SPEI vigente este §2 manda sobre §CONTACTO §3.1. **Regla 6** (máx. 3): el vigente cuenta.

## 3. Dinero tras vencer o sustituir
El pedido no revive (regla 10). El dinero queda en el saldo del Customer y se **marca** (`late`, `partial_expired`, `excess`; `API_CONTRACT_SPEI_EXCEDENTE.md` §2). **Nada se devuelve solo**: el dueño pulsa «Devolver» (avisos 30/60/75 días); el cliente recibe «Te devolvemos» solo al confirmar Stripe (ídem, SPEI-33).

## 4. `qa` (SPEI local), además de §1
- SP-6 Vigente + mismas piezas con tarjeta (cuenta; invitado con token), o una pieza más o menos ⇒ 409; el pedido sigue `pending`, PI vivo, piezas `reserved`, 0 PI nuevos.
- SP-7 Mismo carrito con SPEI ⇒ `200 reused`, misma CLABE, 1 pedido.
- SP-8 Sin piezas en común ⇒ pedido nuevo, SPEI intacto; última unidad de accesorio apartada ⇒ sin existencias.
- SP-9 Tarjeta ⇒ sustitución y «Reanudar pago» como hoy.
- SP-10 Vencido: el barrido libera; transferencia posterior ⇒ 1 marca `late`, 0 devoluciones.
- SP-12 (`contacto-recoger.e2e-spec.ts`) Otro celular, nombre, calle o referencia ⇒ `200`, mismo PI no cancelado, datos nuevos; otro CP con otro costo, entrega o código ⇒ 409, datos intactos.
- SP-14 💰 Al liquidar un `spei` a domicilio o recoger, dentro de la transacción y ya ganado el paso a `settled`, se **relee** `shippingAddressSnapshot` y con eso nace el envío (`payments.service.ts:693-745`). Corrección confirmada antes ⇒ datos nuevos en el envío. Llegada tras ganar el pago ⇒ 409, nada cambia. Enviada ya liquidado ⇒ compra nueva (piezas vendidas ⇒ `ITEM_UNAVAILABLE`), pedido y envío intactos. N ≥ 10 en paralelo: envío = pedido siempre.
- SP-15 💰 Corregir datos lee las instrucciones **antes** de escribir (`guest-checkout.service.ts:910-919`). Ilegibles (dinero ya en Stripe sin liquidar, o Stripe no contesta) ⇒ 409 de §2, 0 escrituras. Con la copia de ≤ 30 s (`spei.service.ts:227-235`) puede dar `200`: vale SP-14.

## 5. Ataques (`seguridad-lead`)
SPEI y tarjeta en paralelo (N ≥ 10): no se cancela una CLABE entregada; carrito mixto: ningún PI cancelado. Sin token o con token ajeno no se leen ni cambian datos de otro. Corrección contra webhook en paralelo (SP-14). No se pasan los topes de pendientes. SP-15 lee Stripe **dentro** de la transacción (juzgarlo): con Stripe lento y repeticiones no debe agotar el pool; su límite de espera < el de la transacción.

## 6. Esta ronda
- **frontend**: SP-17 (`GuestSpeiScreen.tsx:67`), 18, 20 y 21 (`es.json:696`), con pruebas; sin conservar token ni carrito.
- **backend**: SP-21 (`spei.templates.ts:75` y demás frases que acaban en fecha y hora).
- **qa**: SP-17…21; SP-1 y 16 sin regresión.
- **seguridad-lead**: nada guardado tras las instrucciones; «atrás»/historial (`/pedido?token=`).
- Antes de encender SPEI: `PEDIDO-SIN-PAGAR` (frontend) y `SPEI-CORREO-REINTENTO` (backend; el envío fallido no se repite).

**AUTO**: `order-reservation-sweep` (15 min) vence y libera; lo demás ocurre en la petición; ante la duda no se cancela. Excepción: P-SP-2.

## Preguntas abiertas
- **P-SP-1** ¿Cancela su transferencia para pagar con tarjeta? **Por defecto: no**; espera a que venza. Alternativa: botón «Ya no voy a transferir»; si aun así transfiere, queda en «Saldos a favor SPEI» y lo devuelves tú.
- **P-SP-2** Invitado con un dato de entrega mal: **por defecto** te escribe y lo corriges al generar la guía (manual). Alternativa: corregir en `/pedido`.
- **P-SP-3** Beneficiario, **NO MEDIDO**: no se muestra. `backend` comprueba antes de encender SPEI (máx. 2027-01-05) si Stripe lo da; si sí: «Beneficiario: {name}» / «Beneficiary: {name}», nunca a mano.
