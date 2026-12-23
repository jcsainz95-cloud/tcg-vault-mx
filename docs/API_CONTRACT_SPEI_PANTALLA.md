# API_CONTRACT_SPEI_PANTALLA — Ver la transferencia y no pisar un SPEI vigente 💰

Anexo de `API_CONTRACT_LAK_SPEI.md` §B. HECHOS 2026-12-22, -12-11, -12-13 (plazo: lote `SPEI-TTL-24`; «nada sale solo»). Sin `schema.prisma`, endpoints ni jobs nuevos. Gates: qa + seguridad-lead.
**Vigente** = `pending` + `spei` + `paymentExpiresAt > ahora`. **Vencido** = plazo cumplido.

## 1. Cliente
- SP-1 Tras «Obtener datos de transferencia»: CLABE, banco, referencia, monto, plazo, «Copiar CLABE», enlace de Stripe y «Ver mi pedido»; nunca «Tu carrito está vacío» (10/10). Foco: cuenta, en las instrucciones; invitado, SP-17.
- SP-2 Cuenta con carrito vacío: enlace a cada pedido vigente (no vencidos), aun con SPEI apagado.
- SP-3 Detalle del vigente: los mismos datos (parcial: recibido y faltante); si no se leen, aviso y «Reintentar».
- SP-4 Vencido aún `pending`: detalle y `/pedido` sin CLABE ni «Copiar»; «El plazo venció: no transfieras».
- SP-5 Lista y detalle de `spei` `pending`, sin «Reanudar pago». Vigente: «Esperando tu transferencia · antes del {fecha y hora}»; en la lista además «Ver datos para transferir». **Vencido: solo «El plazo venció: no transfieras», sin ese enlace.** Tarjeta: sin cambio.
- SP-11 `/pedido` cancelado por plazo (`track.speiExpiredNote`), literal. es: «El plazo venció y liberamos las piezas. No transfieras. Si ya transferiste, revisaremos tu pago y te devolveremos el dinero; para dudas, escríbenos a {contact} con tu número de pedido.» en: «The deadline passed and we released the items. Do not send the transfer. If you already did, we will review your payment and return your money; for questions, write to {contact} with your order number.»
- SP-13 `ownReservation` (cuenta e invitado) suma `paymentMethod`. Si es `spei` sin vencer, en vez de «al pagar recuperas…»: «Estas piezas están en tu pedido {folio}, que espera tu transferencia.» / «These items are in your order {folio}, which is waiting for your transfer.», con el enlace o la línea del correo de §2; «Pagar» sigue activo. Solo accesorios: `null` (**aceptado**: ve el 409).
- SP-16 Cada 409 de §2, también repetido, lleva foco y vista a su aviso (`role="alert"`), como los rechazos de §CONTACTO, en cuenta e invitado. A 390 px: foco en el aviso y aviso entero a la vista.

### Invitado
Vuelve a sus datos por el correo «Transferencia pendiente» (botón «Ver mi pedido» → `/pedido`; vive plazo + 7 días) o el botón de la pantalla. Al salir las instrucciones el navegador **borra token y carrito, como hoy**, y no guarda nada más (equipo compartido). Por eso en la tienda **no llega a SP-13 ni al 409**: es deliberado; §2 sigue rigiendo en el servidor. Sin token nada se sustituye ni cancela. Si vuelve a comprar es otro pedido: pieza única ⇒ sin existencias; accesorios ⇒ posible segunda transferencia (**aceptado**, tope regla 6).

- SP-17 Invitado, 390×844 y 1366, ES/EN, pagando con clic y con Enter (10/10): al cargar, título y número de pedido enteros bajo el encabezado, foco en el título; el primer Tab va a «Copiar» el número.
- SP-18 Bajo la nota del correo. es: «Para volver a estos datos, abre el correo "Transferencia pendiente" y toca "Ver mi pedido". No hagas otro pedido. Si un dato de entrega está mal, escríbenos a {contact} con tu número de pedido.» en: «To see these details again, open the "Pending transfer" email and tap "See my order". Do not place another order. If a delivery detail is wrong, write to {contact} with your order number.»
- SP-19 En un navegador sin datos, el enlace del correo muestra la misma CLABE, banco, referencia, monto y plazo (3/3 ES/EN). Tras las instrucciones no quedan token ni carrito guardados.
- SP-20 Con el aviso 409 visible no se pinta SP-13; al quitarse, vuelve.
- SP-21 Sin «..» tras la fecha en el aviso 409 ni en el correo.

### Falta, vencido y canal
- SP-29 💰 `amountRemainingCents` de todo bloque `payment` (copia, lectura fresca o `reused`) se fija al responder: el menor entre Stripe y `totalCents − speiReceivedCents` leído del pedido en esa petición. La copia sola nunca decide. Criterio: `/pedido` e instrucciones leídos < 30 s antes de abonar 50,000 de 149,300 ⇒ la primera lectura ya registrado el abono da 99,300 (cuenta 3/3, invitado 3/3), aun reponiendo la copia vieja tras el aviso.
- SP-30 `pending` vencido (`paymentExpiresAt ≤ ahora`): el servidor no entrega bloque `payment` (ni CLABE ni enlace), haya copia o no, ni llama a Stripe; `paymentExpiresAt` sigue viajando y la pantalla muestra SP-4. Criterio: copia caliente, 1 s tras vencer, detalle y `/pedido` ⇒ 200 sin la CLABE en el cuerpo. Reloj del navegador atrasado: ve «sin bloque» (aceptado, ≤ 15 min).
- SP-31 `{contact}` (SP-11, 18 y 24) es el buzón de soporte vigente, nunca escrito en el texto: backend `supportContact()`; tienda `useSupportContact()`; `/pedido` `support.evidenceContact`. La última frase de SP-18 va además en los correos de `instructionsBlocks` (pendiente, recordatorio, parcial; HTML y texto) y en `/pedido` de todo `spei` `pendiente_pago`. Sin buzón aún cargado se omite solo esa frase. Criterio: tres sitios, es/en, con `SUPPORT_EMAIL` de prueba.

## 2. Un SPEI vigente **no se sustituye**
Sustituirlo cancela una CLABE ya entregada: podría pagar dos veces.
1. Mismo carrito, `spei`, misma entrega y código (invitado: además mismos nombre, celular y dirección) ⇒ `200 reused`, mismo cobro. Una cotización más cara no cambia el importe congelado; vencida ⇒ antes `SHIPPING_QUOTE_STALE`, sin escribir.
2. **El invitado no corrige datos** (SPS-1: el token viaja en el correo). Si cambia alguno ⇒ el 409 del caso 3, mismo cuerpo (no dice qué difiere). La cuenta no corrige aquí.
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
- SP-14 💰 El envío sigue naciendo del `shippingAddressSnapshot` releído al liquidar (`payments.service.ts:693-745`). Con token y pedido ya liquidado ⇒ compra nueva (piezas vendidas ⇒ `ITEM_UNAVAILABLE`), pedido y envío intactos.
- SP-22 e2e, a domicilio y recoger, con el token del correo y con el de checkout: cambiar nombre, celular, calle, colonia, referencia o CP ⇒ 409; snapshot idéntico, PI vivo, plazo y reserva iguales, 0 escrituras. Datos iguales ⇒ `200 reused`, misma CLABE.
- SP-23 Con SPEI vigente, `session` no llama a Stripe **dentro** de la transacción (cuenta e invitado). e2e `connection_limit=5`, Stripe a 24 s y fallando, 5 peticiones a la vez: con datos cambiados ⇒ 5 × 409 sin leer Stripe; con datos iguales puede haber `503`; en ambos, un cliente ajeno nunca recibe `500`.
- SP-25 Pruebas que cacen: token vencido o revocado aceptado como reclamo; reuso/sustitución sin recalcular existencias (cuenta e invitado).

### `/pedido` sin pagar (SP-24)
Nunca dice que está pagado ni deja `track.supportNote`. Nota, es / en:
- Esperando (`spei`): «Tu pago aún no está registrado. Si ya transferiste el total, no pagues otra vez: te avisaremos por correo. Si no, usa los datos de abajo antes de que venza el plazo.» / «Your payment has not been recorded yet. If you already sent the full amount, do not pay again: we will email you. If not, use the details below before the deadline.» Sin bloque de datos, la última frase: «Si no, los datos están en el correo "Transferencia pendiente".» / «If not, the details are in the "Pending transfer" email.»
- Parcial: «Recibimos solo una parte: tu pedido aún no está pagado. Transfiere solo lo que falta antes de que venza el plazo.» / «We received only part of it: your order is not paid yet. Send only the remaining amount before the deadline.» Sin bloque, la última frase: «Abre de nuevo el enlace de tu correo en unos minutos para ver cuánto falta.» / «Open the link in your email again in a few minutes to see the remaining amount.»
- Vencido aún pendiente (además del aviso SP-4): «Si ya transferiste, revisaremos tu pago; para dudas, escríbenos a {contact} con tu número de pedido.» / «If you already sent it, we will review your payment; for questions, write to {contact} with your order number.»
- Cancelado por plazo: SP-11. Pendiente sin `spei`: «Tu pago aún no está registrado. Para dudas, escríbenos a {contact} con tu número de pedido.» / «Your payment has not been recorded yet. For questions, write to {contact} with your order number.»
- Cancelado sin `paidAt` y no por plazo (tarjeta o `spei`): «Este pedido se canceló y no está pagado. No pagues ni transfieras. Si ya lo hiciste, escríbenos a {contact} con tu número de pedido.» / «This order was cancelled and is not paid. Do not pay or send a transfer. If you already did, write to {contact} with your order number.»
- Total: sin `paidAt`, título «TOTAL DEL PEDIDO» / «ORDER TOTAL»; en vencido y en todo cancelado el renglón dice «Total», no «Total a pagar». Con `paidAt`, sin cambio.
- Criterio: esperando, parcial, vencido, cancelado y pagado, es/en, 390 y 1366.
- SP-26 La pantalla neutra de `/pedido` (igual para todo rechazo) añade: «Si tienes el correo de tu pedido, abre de nuevo su enlace.» / «If you have your order email, open its link again.»
- SP-27 Texto plano del correo «Transferencia pendiente»: cada enlace con rótulo, «Ver mi pedido: …» / «See my order: …» y «Instrucciones de Stripe: …» / «Stripe instructions: …».
- SP-28 `/pedido` (es, en y sin prefijo) responde `Referrer-Policy: no-referrer` y `Cache-Control: no-store`, como `/reintentar`.

## 5. Ataques (`seguridad-lead`)
SPEI y tarjeta en paralelo (N ≥ 10): no se cancela una CLABE entregada; carrito mixto: ningún PI cancelado. Sin token o con token ajeno no se leen ni cambian datos de otro. No se pasan los topes de pendientes.

## 6. Esta ronda
- **backend**: «Haz SP-29 y SP-30 (`spei.service.ts:224-240`) y la frase de SP-31 en `spei.templates.ts`, con pruebas que fallen sin el arreglo. Quita las aserciones de `order.contact_updated` (`contacto-recoger.e2e-spec.ts:351,364`).»
- **frontend**: «Haz SP-31 (`GuestSpeiScreen.tsx:92` y `/pedido`) y el cancelado no por plazo de SP-24 (`PublicOrderTracking.tsx:167,281`), es/en, con pruebas.»
- **qa**: SP-29…31 y los cancelados de SP-24; SP-4 sin regresión.
- **seguridad-lead**: SP-29, SP-30 y SP-31 en el HTML del correo.
- Deuda antes de encender SPEI (máx. 2027-01-05): resto de `PEDIDO-SIN-PAGAR`, el detalle con cuenta que dice «EN TU BÓVEDA» (frontend); `SPEI-CORREO-REINTENTO` (backend).

**AUTO**: `order-reservation-sweep` (15 min) vence y libera; lo demás ocurre en la petición; ante la duda no se cancela. Excepción: P-SP-2.

## Preguntas abiertas
- **P-SP-1** ¿Cancela su transferencia para pagar con tarjeta? **Por defecto: no**; espera a que venza. Alternativa: botón «Ya no voy a transferir»; si aun así transfiere, queda en «Saldos a favor SPEI» y lo devuelves tú.
- **P-SP-2** Invitado con un dato de entrega mal: **por defecto** te escribe. A domicilio corriges dirección y destinatario antes de la guía (excepción manual cubierta por `PROJECT.md:44` y `:68`). El celular, y nombre y celular de quien recoge, no se editan en el panel (`shipment-address.service.ts:52-63,213-215`): los atiendes al entregar. Alternativa: que corrija en `/pedido` (lote aparte).
- **P-SP-3** Beneficiario, **NO MEDIDO**: no se muestra. `backend` comprueba antes de encender SPEI (máx. 2027-01-05) si Stripe lo da; si sí: «Beneficiario: {name}» / «Beneficiary: {name}», nunca a mano.
