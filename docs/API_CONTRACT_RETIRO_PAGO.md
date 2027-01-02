# §RETIRO-PAGO · Pagar, cancelar y reintentar un retiro pendiente

Dueño 2027-01-01, «Sí, arréglalo» a «El cliente podrá pagar o cancelar su retiro pendiente y reintentar si falla su tarjeta».
Módulos `shipments`/`payments` ⇒ gates qa + seguridad-lead. **Sin cambio de `schema.prisma`, sin migración, sin job nuevo.**

«Retiro pagable» = `kind=outbound` ∧ `orderId` nulo ∧ `fulfillment='ship'` ∧ `status='solicitado'`, del usuario en sesión.

## 1. `POST /shipments/:id/payment` (nuevo) · cuenta · 200 · sin body
Reanuda el cobro del **mismo** PaymentIntent, con el monto congelado (`totalCents`); ⛔ no recotiza. No exige correo, celular ni nombre (ya se exigieron al crear).
```
{ shipmentId, totalCents, state: 'payable'|'processing'|'awaiting_voucher',
  stripe: { paymentIntentId, clientSecret } | null,   // solo con 'payable'
  voucherExpiresAt?: ISO }                            // solo con 'awaiting_voucher'
```
Orden de evaluación:
1. Inexistente, ajeno, de invitado o fila de entrada (`userId` nulo) ⇒ `404 SHIPMENT_NOT_FOUND`.
2. No pagable (pickup, envío de pedido u otro estado) ⇒ `409 SHIPMENT_NOT_PAYABLE { status }` (código nuevo).
3. `stripePaymentIntentId` nulo ⇒ crea el PI por `totalCents` con la llave `pi-shipment-<id>` y la misma `metadata` que `create`, y lo guarda con CAS (`status='solicitado'` ∧ PI nulo). Si el CAS pierde: cancela ese PI (salvo que sea el ya guardado) y reevalúa desde 2.
4. Según Stripe (`retrievePaymentIntent`):

| Estado del PI | Respuesta |
|---|---|
| `requires_payment_method`, `requires_confirmation` | `payable` |
| `requires_action` con voucher vivo (`getPendingVoucherExpiry` ≠ null) | `awaiting_voucher` (⛔ sin secret: evita pagar dos veces) |
| `requires_action` sin voucher (3DS abandonado) | `payable` |
| `processing`, `succeeded`, `requires_capture` | `processing` (no ofrece pagar; liquida el webhook, que Stripe reintenta solo) |
| `canceled` | cancela el retiro (mismo cuerpo que §2, paso 4) y `409 SHIPMENT_NOT_PAYABLE { status:'cancelado' }` |

Fallo de Stripe ⇒ `PAYMENT_PROVIDER_UNAVAILABLE` (reintentable); no escribe nada.

## 2. `POST /shipments/:id/cancel` (se amplía) · cuenta · 200 `{ id, status:'cancelado' }`
`pickup_lak`: **sin cambios**. El panel (`cancelPickup` con `staff`) tampoco cambia. Envío del dueño:
1. Ajeno o inexistente ⇒ `404 SHIPMENT_NOT_FOUND`.
2. Envío de pedido ⇒ `409 SHIPMENT_NOT_CANCELABLE { status }`. Ya `cancelado` ⇒ 200 sin efectos. Otro estado distinto de `solicitado` ⇒ `409 SHIPMENT_NOT_CANCELABLE { status }`.
3. Con PI: **primero** `cancelPaymentIntentOrThrow` (fuera de la tx). Cobrado, en proceso o desconocido ⇒ `409 PAID_SHIPMENT_NOT_CANCELLABLE`, cero escrituras.
4. Tx: `lockShipmentWithBundles`; CAS `status='solicitado'` ∧ `stripePaymentIntentId` = el leído ⇒ `cancelado`; solo el ganador corre `returnWithdrawnToCustody`.
5. CAS perdido: releer. `cancelado` ⇒ 200 (normal: el webhook `payment_intent.canceled` de nuestra propia cancelación puede ganar y ya devolvió). Sigue `solicitado` con otro PI ⇒ repetir desde 3 una vez. Resto ⇒ `409 SHIPMENT_NOT_CANCELABLE`.

- **Sin correo** y sin reembolso: no hubo cobro y lo hace el propio cliente en pantalla. `cancelReason` queda nulo.
- Red de seguridad existente (BWA-34): un `succeeded` sobre un retiro `cancelado` sin `pickingAt` se reembolsa completo y nunca pasa a `picking`.

## 3. Webhooks (solo retiros; pedidos y Card Show no cambian)
- `payment_intent.payment_failed` sobre un envío: **no escribe nada** (queda `solicitado`, pagable, piezas y accesorios siguen reservados).
- `payment_intent.canceled`: igual que hoy (`cancelado` + accesorios a custodia). Cubre el voucher que Stripe cancele; un voucher vencido llega como `payment_failed` y el retiro queda pagable.
- Sin caducidad por tiempo: lo paga o cancela el cliente (o el panel). Si la compra de sus cartas se deshace, el sistema lo cierra (§7).
- A ajustar: `backend/test/integration/boveda-acc.e2e-spec.ts` (~375) espera `cancelado` tras `payment_failed`; censo `bsd.reader-census.spec.ts` si nacen lectores/escritores.
- Revisado, sin cambio: cola y contadores del admin, espejo de pedido («Retiro solicitado»), bóveda y `ACCESSORY_UNITS_IN_OPEN_WITHDRAWAL` ya tratan `solicitado` como abierto; ahora los rechazados permanecen ahí.

## 4. Pantallas
Botones solo si `status='solicitado'` ∧ `fulfillment≠'pickup_lak'`:
- **Lista de retiros** (`/vault?tab=retiros`) y **detalle** (`/shipments/[id]`): «Pagar envío» (principal, con monto) y «Cancelar retiro» (con confirmación).
- **Cartas no elegibles** (`ShipmentsView`): si la carta está en retiro `solicitado`, liga «Pagar o cancelar» al detalle.
- «Pagar envío» llama a §1: `payable` abre `StripePaymentModal`; `processing` y `awaiting_voucher` muestran su texto; 409 refresca la lista.
- **Cerrar la ventana sin pagar** (al crear): ir a la lista de retiros con el aviso «saved»; se invalidan retiros, bóveda y accesorios.
- **Recién pagado, sin webhook** (`onConfirmed`): marca `shipmentId` en `sessionStorage`; lista y detalle muestran «confirming» sin botones y se refrescan cada pocos segundos (tope 1 min; después vuelven los botones y §1 sigue respondiendo `processing`).
- **Retorno con redirección:** `return_url` = URL absoluta con idioma de `/shipments/<id>` (al crear y al reanudar). `redirect_status=succeeded|pending` ⇒ «confirming»; `failed` ⇒ «declined». Después se quitan de la URL todos los parámetros de Stripe (incluyen el `client_secret`).
- **Botón apagado con motivo** (pantalla de solicitar): junto a «Pagar envío y solicitar» / «Confirmar retiro en Lak» se lee qué falta, enlazado con `aria-describedby`. Nada marcado: solo hay cartas marcables ⇒ «Marca al menos una carta para continuar.»; solo accesorios ⇒ «Elige al menos un accesorio para continuar.»; ambos ⇒ «Marca al menos una carta o accesorio para continuar.»; si no hay nada que marcar (ni accesorios) y al menos una carta está en un retiro sin pagar: «Tienes cartas en un retiro sin pagar. Págalo o cancélalo para pedirlas otra vez.» con liga a la lista de retiros; si no hay nada que marcar por otra causa: «No tienes cartas disponibles para retirar.»; falta dirección: «Elige una dirección de envío.» Los avisos existentes (destinatario, dirección incompleta) se conservan.
- **390 px y 320 px:** en «no elegibles», folio y nombre en un renglón y estado/liga debajo (`flex-wrap`, `min-w-0`); sin corte ni scroll horizontal.

| Clave | ES | EN |
|---|---|---|
| botón pagar | Pagar envío · {monto} | Pay shipping · {amount} |
| botón cancelar | Cancelar retiro | Cancel withdrawal |
| confirmar | ¿Cancelar este retiro? No se te cobra nada y tus cosas siguen en tu bóveda. | Cancel this withdrawal? You won't be charged and your items stay in your vault. |
| saved | Tu retiro quedó guardado sin pagar. Págalo o cancélalo aquí. | Your withdrawal is saved but unpaid. Pay or cancel it here. |
| confirming | Estamos confirmando tu pago. No vuelvas a pagar. | We're confirming your payment. Don't pay again. |
| declined | Tu pago no pasó. Puedes intentar otra vez. | Your payment didn't go through. You can try again. |
| voucher | Tienes una ficha de pago pendiente. Vence el {fecha}. | You have a payment voucher pending. It expires on {date}. |
| cancelado | Retiro cancelado. No se te cobró nada. | Withdrawal cancelled. You weren't charged. |
| PAID_SHIPMENT_NOT_CANCELLABLE (cliente) | Tu pago ya entró o está en proceso; ya no se puede cancelar. | Your payment went through or is processing; it can't be cancelled now. |
| SHIPMENT_NOT_PAYABLE | Este retiro ya no está pendiente de pago. | This withdrawal is no longer awaiting payment. |
| no elegible `solicitado` | Retiro sin pagar | Unpaid withdrawal |
| `onlySettledNotice` | Solo puedes pedir cartas cuyo pago ya está confirmado. | You can only request cards whose payment is confirmed. |
| `ITEM_NOT_SETTLED` | Solo puedes retirar cartas cuyo pago ya está confirmado. | You can only withdraw cards whose payment is confirmed. |

## 5. Criterios de aceptación
- **RP-1** §1 sobre un retiro pagable devuelve el mismo `paymentIntentId` y `totalCents` del alta; no crea otro PI ni otro retiro, aunque se llame N veces.
- **RP-2** Ajeno, inexistente, invitado o entrada ⇒ 404 en §1 y §2, sin llamar a Stripe.
- **RP-3** Cada fila de la tabla de §1 responde lo indicado; solo `payable` trae `clientSecret`.
- **RP-4** Sin PI guardado, §1 crea uno solo aun con dos llamadas simultáneas.
- **RP-5** §2 cancela primero el PI; cobrado o en proceso ⇒ 409 y nada cambia.
- **RP-6** §2 devuelve los accesorios a custodia exactamente una vez (doble clic, o webhook `canceled` antes o después) y las cartas vuelven a ser retirables; repetir ⇒ 200.
- **RP-7** `succeeded` tardío sobre un cancelado ⇒ un solo reembolso completo, nunca `picking`.
- **RP-8** `payment_failed` deja `solicitado`; el segundo intento exitoso pasa a `picking` y no hay reembolso.
- **RP-9** `payment_failed`/`canceled` de pedidos y `pickup_lak` se comportan igual que antes.
- **RP-10** Lista, detalle y «no elegibles» ofrecen las acciones solo en retiros pagables.
- **RP-11** Tras cerrar la ventana se ve «saved»; tras pagar, o volver por redirección, «confirming» sin botón de pago y la URL sin parámetros de Stripe.
- **RP-12** A 390 y 320 px no hay texto cortado; ninguna clave de §4 en ES contiene «settled».

- **RP-13** El botón de solicitar nunca está apagado sin un motivo visible; el motivo cambia o desaparece al marcar cartas o elegir dirección. Sin desborde horizontal de la página a 390 ni 320 px con dos direcciones guardadas.

- **RP-14** Reembolso total o contracargo con una carta en retiro sin pagar ⇒ retiro `cancelado` en la misma tx, PI anulado, accesorios en su sitio una sola vez; las demás cartas se pueden volver a pedir.
- **RP-15** Retiro ya atorado (compra deshecha antes): §1 responde 409 y lo cancela; sin clic, lo cierra el barrido en su siguiente corrida.
- **RP-16** `succeeded` sobre un retiro con una carta que ya no es del cliente ⇒ un solo reembolso completo, nunca `picking`.
- **RP-17** El alta de un retiro que dejó de estar `solicitado` no entrega `clientSecret`; más de 10 llamadas/min a §1 ⇒ 429.
- **RP-18** `PATCH …/status {to:'picking'}` sobre `solicitado` ⇒ `409 CONFLICT`.
- **RP-19** El detalle dice la misma tasa y leyenda de IVA que la pantalla de solicitar, también en retiros viejos.

## 6. Reparto
- **backend:** §1, §2, §3, §7, `SHIPMENT_NOT_PAYABLE` en `error-codes.ts`, `priceConvention` en `ShipmentDTO`, pruebas RP-1..9 y 14..18.
- **frontend:** §4 (`ShipmentsView`, `WithdrawalsList`, `ShipmentDetailView`, mensajes ES/EN, cliente API y fixtures), §8, RP-10..13 y 19.

## 7. El retiro sin pagar sigue a la compra
«Carta retirable» = la regla del alta (`classifyItems`: del cliente, liquidada, en custodia, origen sin reembolsar).
- **Al deshacer la compra** (pasada de reembolso total, también `unprepared`/`reclaim`; contracargo de bóveda): todo retiro `solicitado` con una carta que esa tx le quita al cliente se cancela **entero** con `cancelShipment(…, emptied=true)` / `closeEmptiedByChargeback` (`cancelReason` `emptied_by_refund|chargeback`, accesorios no devueltos a custodia). En el total, después de `restockVaultCustody`. El PI se anula post-commit por `afterAutoCloseVia` (ya existe; si falla, cubre la red de abajo). Orden de candados §2.6i: esos retiros entran en el candado inicial (paquetes → retiros → piezas → `Order`). Un vaciado solo de accesorios sigue como hoy (§2.6d). Si el reembolso falla después de marcado, el retiro sigue cancelado: no hubo cobro. Reposiciones: cuenta la pieza vigente de la cadena. Reembolso por carta: no quita piezas de un retiro sin pagar (backend lo confirma; si alguna vía lo hace, misma regla).
- **§1, antes de Stripe:** si alguna carta no es retirable ⇒ anula el PI, cancela (§2 paso 4) y `409 SHIPMENT_NOT_PAYABLE { status:'cancelado' }`; `cancelReason='emptied_by_refund'` si la causa es compra deshecha, nulo si no. PI ya cobrado o en proceso ⇒ `processing`, sin escribir.
- **Retiros ya existentes y vías no previstas:** el barrido `order-reservation-sweep` (cada 15 min) aplica ese mismo cuerpo a los `solicitado` de envío con cartas no retirables; si Stripe falla, reintenta en la siguiente corrida.
- **Red de cobro** (extiende BWA-34, `settleLatePaymentOfDeadShipment`): `succeeded` sobre un `solicitado` con una carta que **ya no es del cliente o cuyo origen se deshizo** ⇒ `cancelado`, `returnWithdrawnToCustody` (con `lockShipmentWithBundles`) y reembolso completo `ship-empty-fee:<id>`; nunca `picking`. Una carta perdida o dañada que sigue siendo del cliente **no** reembolsa: sigue el flujo de preparación y reposición.
- SPEI: los retiros no se cobran por SPEI.
- **Alta (`create`):** guarda el PI con CAS (`solicitado` ∧ PI nulo o el mismo). Si pierde, anula el suyo y responde `409 SHIPMENT_NOT_PAYABLE { status }`, sin `clientSecret`.
- **Tope:** §1 lleva `@Throttle({ default: { limit: 10, ttl: 60_000 } })`.
- **Panel:** desde `solicitado`, `PATCH …/status` solo admite `cancelado`; `picking` lo escribe únicamente el cobro (o el alta sin costo). `POST …/tracking` ya responde 409 en `solicitado`. Ajustar `backend/test/avisos.shipments.spec.ts` (~175) si parte de `solicitado`.

## 8. IVA en el detalle
`ShipmentDTO` gana `priceConvention: 'IVA_INCLUSIVE'|'IVA_EXCLUSIVE'` (columna de la fila). El detalle: `ivaIncluded = priceConvention==='IVA_INCLUSIVE'`; base = `ivaIncluded ? shippingFeeCents − ivaCents : shippingFeeCents`; `ivaRatePct = base>0 ? round(ivaCents×100/base) : 16`. Los importes no cambian.
