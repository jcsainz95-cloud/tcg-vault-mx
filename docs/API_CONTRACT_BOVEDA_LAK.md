# API_CONTRACT_BOVEDA_LAK — Recoger en persona (con cita) un retiro de bóveda (2026-12-14)

Anexo de `API_CONTRACT.md` §vault y `API_CONTRACT_LAK_SPEI.md` §A (que dejó «el retiro de bóveda fuera»). Dueño 2026-12-14: «se puede agendar cita para recoger» (HECHOS). Alcance: retiros de bóveda de cartas y accesorios (incl. paquete de energías) pueden recogerse en Lak Rincón Deli (dirección y WhatsApp: `orders/lak-pickup.ts:9`) además del envío. Módulos: `shipments`, `vault`, `payments` (retiro sin cobro) ⇒ gates `qa` + `seguridad-lead`. Dinero en centavos enteros MXN.

## 1. Qué se reutiliza (medido con Grep) y qué NO existe
- **No existe** un modelo `LakAppointment`: la «cita» es un acuerdo por WhatsApp. Se mantiene así (sin tabla ni agenda).
- Se reutilizan: enum `OrderFulfillment {ship, pickup_lak}` (`schema.prisma:5118`), `LAK_PICKUP`, `pickupWhatsappText/Url(folio)`, `PICKUP_REMINDER_DAYS=[7,14]`, `PICKUP_OVERDUE_DAYS=30` (`lak-pickup.ts:16-17`), clave `whatsappMsgLak`, botón «Entregado en persona» `POST /admin/shipments/:id/delivered-in-person` (ya acepta retiros: `withdrawn` en `enviado`, §RETIRO-SALIDA) y la etiqueta «Recoger en persona» de M4.

## 2. Pedir el retiro (cuenta)
2.1 `POST /shipments/quote` y `POST /shipments` (retiro) suman `fulfillment?: 'ship'|'pickup_lak'` (default `ship` ⇒ comportamiento de hoy). Con `pickup_lak`: `addressId` ⛔ no se pide ni se lee; `400 VALIDATION_ERROR {field:'fulfillment'}` si llega con `ship` y sin dirección, como hoy.
2.2 Sin cotización de paquetería ni caja: ⛔ no se llama Skydropx/FedEx ni §ENV3; no hay guía. `shippingCents = 0` (decidido, §6), `addressSnapshot = {pickup:'lak'}` (sin datos personales). Con total 0 el retiro nace directo en `picking` (no `solicitado`: BLK-11 y la entrega en persona §4.1 lo exigen) sin PaymentIntent, igual que el retiro gratis por código de descuento. Migración aditiva `20270111000000_boveda_lak_pickup` en `ShipmentRequest`: `fulfillment` (default `ship`), `pickupDeliveredAt`, `deliveredByUserId`, CHECK de que `pickup_lak` no lleva guía ni envío.
2.3 Se admiten cartas, accesorios y paquete de energías (reglas de `API_CONTRACT_BOVEDA_WA_ACC.md` §2.6 y §2.6b: CAS de custodia, asignaciones, VAC-1). Elegibilidad idéntica a la de envío.
2.4 `lak_pickup_enabled=off` ⇒ `422 PICKUP_DISABLED`; con `on` se ofrece. Es el mismo interruptor de emergencia del anexo LAK_SPEI.
2.5 **Schema (aditivo):** `ShipmentRequest.fulfillment OrderFulfillment @default(ship)` y `pickupDeliveredAt DateTime?`, `deliveredByUserId String?` (sesión; sin FK dura). Filas viejas = `ship`. CHECK: `pickup_lak ⇒ sin guía (trackingNumber NULL) ∧ shippingCents = 0`.

## 3. La cita
3.1 Al crearse el retiro `pickup_lak`: correo (idempotente por retiro) «Cómo recoger» con folio `ENV-…`, dirección y botón «Agendar cita por WhatsApp» (`pickupWhatsappUrl(folio)`; texto = `whatsappMsgLak`); la pantalla de retiros del cliente muestra lo mismo (`pickup:{address, whatsappUrl}`, solo si no entregado).
3.2 Sin cita no se entrega (misma nota que LAK). Quien atiende el WhatsApp es la cuenta de trabajo 55 6489 3921; ⛔ ningún número personal.
3.3 Armado: la cola de M4 trae `fulfillment:'pickup_lak'` y `pickupOverdue` (retiros incluidos; hoy `'ship'` para retiro). Etiqueta «Recoger en persona»; botón WhatsApp de staff con `isLak` (`customer.phone`, `API_CONTRACT_BOVEDA_WA_ACC.md` §1).
3.4 Al marcar «Preparado»: correo «listo para recoger» (idempotente por retiro) con el mismo botón.
3.5 **AUTO.** (a) Job `pickup-reminder` cada 6 h, ya existente, extendido a retiros: avisos a los 7 y 14 días y marca `vpickup_overdue` a los 30. Se guardan en `OrderNotice` con `kind` `vpickup_reminder|vpickup_overdue` y `orderId = ShipmentRequest.id` (uuid; sin migración; unicidad `[orderId, kind, ref]`). (b) Reintento por la cola de correo. (c) Vencido a los 30 días: queda marcado `pickupOverdue` en el panel; no se cancela solo (decidido, §6). (d) Sin tablas a mano: todo se deriva del retiro.

## 4. Entrega en persona y comprobante
4.1 `POST /admin/shipments/:id/delivered-in-person` (existente, staff; precondición: `picking` preparado y sin guía): para retiro `pickup_lak` ⇒ cartas `withdrawn`, accesorios en `entregado`, sin guía. Sin cambio de contrato; AG-25 nunca se dispara (flete 0). Idempotente: 2 pulsaciones ⇒ 1 entrega, 1 correo.
4.2 Faltantes de accesorios: igual que envío (`offered`, reembolso con `refund-missing`, `WA_ACC §2.6`); el retiro se entrega con lo que haya.
4.3 **Comprobante** (sin captura manual): al entregar, el servidor sella `pickupDeliveredAt` y `deliveredByUserId` y manda un correo automático «Entrega registrada» con folio, fecha y hora (CDMX), lista de lo entregado (cartas con nombre y folio de pieza; accesorios con cantidades entregadas). ⛔ No lista faltantes en curso ni su oferta (excepción al ESPEJO, HECHOS); solo si un reembolso ya está `succeeded` puede añadir «Reembolsada · MX$X», sin razón, igual que el espejo. El mismo detalle queda en el retiro visible en la cuenta del cliente. ⛔ No se pide ni guarda identificación en v1.
4.5 **Cancelar retiro** (no existe ruta previa en `shipments.controller.ts`/`admin-shipments.controller.ts`; se crean): cliente `POST /shipments/:id/cancel` (sesión; solo el dueño; sin body) y staff `POST /admin/shipments/:id/cancel-pickup` (operador+; botón «Cancelar retiro» en M4 para `pickup_lak` en `solicitado|picking`; decisión de arquitecto: el staff también cancela en `solicitado`, no hay pago que proteger). Ambas: solo `fulfillment='pickup_lak'` en `solicitado|picking`, mismo servicio, transacción con bloqueo de fila; devuelve `{id,status:'cancelado'}`. Piezas a `vaulted`, accesorios no reembolsados ni faltantes a stock/custodia; sin dinero (no hubo cobro). Idempotente: ya `cancelado` ⇒ `200` sin efectos. Errores: `404 SHIPMENT_NOT_FOUND` (inexistente o ajeno, sin revelar), `409 SHIPMENT_NOT_CANCELABLE` (no `pickup_lak` o estado fuera de `solicitado|picking`). Un correo «Retiro cancelado» 1 vez.
4.4 Un retiro `pickup_lak` ya entregado ⇒ `delivered-in-person` repetido responde `200` sin efectos.

## 5. Criterios de aceptación
- **BLK-1** Con `lak_pickup_enabled=on`, `POST /shipments/quote` y `/shipments` con `fulfillment='pickup_lak'` no exigen `addressId`; con `off` ⇒ `422 PICKUP_DISABLED`; sin el campo, todo igual que hoy (regresión).
- **BLK-2** Retiro `pickup_lak`: 0 llamadas a Skydropx/FedEx/§ENV3 (mock que falla si se invoca), sin guía, `shippingCents=0`, cero PaymentIntent.
- **BLK-3** Cartas, accesorios y paquete en un mismo retiro de Lak comprometen custodia con el CAS de `WA_ACC §2.6b`; carrera por la última unidad N≥30: un ganador.
- **BLK-4** Correo «Cómo recoger» con folio y botón de WhatsApp al crear; «listo para recoger» al preparar; cada uno exactamente 1 vez por retiro aunque se reintente.
- **BLK-5** M4 muestra «Recoger en persona» y `pickupOverdue=true` a los 30 días; avisos a los 7 y 14 días una vez cada uno.
- **BLK-6** «Entregado en persona» deja `entregado`, sella `pickupDeliveredAt`/`deliveredByUserId`, manda 1 correo-comprobante con la lista de lo entregado (cartas y accesorios entregados), 0 AG-25; 2 pulsaciones ⇒ 1 entrega.
- **BLK-7** Faltante en retiro de Lak sigue `WA_ACC §2.6` (oferta de reembolso, no automático) y no bloquea la entrega.
- **BLK-12** Correo «Entrega registrada» con un faltante abierto (`offered`): no contiene el nombre del faltante, su oferta ni el monto ofrecido; con reembolso `succeeded` contiene «Reembolsada · MX$X» sin razón; la cuenta del cliente igual (espejo).
- **BLK-8** Migración aditiva (2 columnas + enum reutilizado + CHECK), filas viejas intactas; ningún número personal del dueño en el árbol.
- **BLK-10** La pantalla de retiro (con `pickup_lak`), el correo «Cómo recoger», el «listo para recoger» y los recordatorios de 7, 14 y 30 días dicen explícitamente en es y en que la cita se agenda por WhatsApp y traen el botón «Agendar cita por WhatsApp»; sin cita no se entrega.
- **BLK-11** A los 30 días sin recoger: aviso + `pickupOverdue`, y el retiro sigue `picking` con sus unidades apartadas; ningún job lo cancela (prueba: 0 cancelaciones tras 31 días simulados).
- **BLK-9** Un retiro `pickup_lak` en `solicitado|picking` SÍ se cancela a mano (cliente o staff; no hay pago que reembolsar); los retiros pagados por paquetería siguen sin cancelación manual. Es la única vía: ningún job cancela (BLK-11). Cancelar devuelve a custodia solo lo no reembolsado ni faltante (VAC-1). Rutas en §4.5.
- **BLK-13** Cliente dueño cancela su `pickup_lak` en `solicitado`/`picking` ⇒ `200`, estado `cancelado`, piezas de vuelta en custodia (accesorios no reembolsados ni faltantes), 0 PaymentIntent/reembolso, 0 llamadas a paquetería.
- **BLK-13b** Staff cancela `pickup_lak` en `solicitado` y en `picking` ⇒ `200` en ambos (misma salida que BLK-13); en `guia|enviado|…` o no `pickup_lak` ⇒ `409 SHIPMENT_NOT_CANCELABLE`.
- **BLK-14** Doble cancelación (2 pulsaciones o carrera cliente+staff) ⇒ 1 efecto, ambas `200`; custodia no se duplica.
- **BLK-15** Errores: ajeno ⇒ `404 SHIPMENT_NOT_FOUND`; no `pickup_lak` (paquetería) ⇒ `409 SHIPMENT_NOT_CANCELABLE`; estado `guia|enviado|entregado` ⇒ `409 SHIPMENT_NOT_CANCELABLE`; sin sesión ⇒ `401`; staff sin rol ⇒ `403`.
- **BLK-16** Panel M4 muestra «Cancelar retiro» solo en `pickup_lak` en `solicitado|picking` (con confirmación); en otros estados/tipos no aparece; tras cancelar la fila pasa a `cancelado`.

## 6. Decisiones del dueño (2026-12-14, HECHOS)
«Si recogen no se cobra, solo dejar claro que se agenda a través de whatsapp. Si no recogen la opción A.» ⇒ recoger en Lak no cobra envío; la cita se agenda por WhatsApp (explícito en pantalla, correo y recordatorios); a los 30 días sin recoger se avisa y el retiro queda apartado hasta que se recoja o el cliente cancele; ⛔ no se cancela solo. Sin preguntas abiertas.
